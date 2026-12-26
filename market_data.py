"""Download dated end-of-day market reports for charts and reproducible experiments."""
import argparse
from datetime import date, timedelta
import json
import math
import os
from pathlib import Path
import re
import time

import requests

import config
from fetch import HEADERS, parse_cb_csv

CACHE = config.DATA_DIR / "market-cache"


def number(value):
    try:
        result = float(str(value).replace(",", "").strip())
    except ValueError:
        return None
    return result if math.isfinite(result) else None


def stock_rows(report, day, market):
    if report.get("stat", "").upper() != "OK":
        raise ValueError(f"{market} 未回報成功")
    if report.get("date") != day.replace("-", ""):
        raise ValueError(f"{market} 報價日與 {day} 不符")
    if market == "上市":
        columns = ["證券代號", "證券名稱", "開盤價", "最高價", "最低價", "收盤價", "成交股數"]
    else:
        columns = ["代號", "名稱", "開盤", "最高", "最低", "收盤", "成交股數"]
    for table in report["tables"]:
        fields = [name.strip() for name in table.get("fields", [])]
        if not set(columns).issubset(fields):
            continue
        indices = [fields.index(name) for name in columns]
        stocks = {}
        for row in table["data"]:
            code, name, *values = [row[i] for i in indices]
            code = str(code).strip()
            if not re.fullmatch(r"[1-9]\d{3}", code):
                continue
            o, h, low, close, volume = map(number, values)
            if None in (o, h, low, close, volume) or volume <= 0:
                continue
            if 0 < low <= min(o, close) <= max(o, close) <= h:
                stocks[code] = [name.strip(), market, o, h, low, close, int(volume)]
        if stocks:
            return stocks
    raise ValueError(f"{market} 缺少有效 OHLCV")


def download(day, session):
    ymd = day.replace("-", "")
    response = session.get(config.TWSE_DAILY_URL.format(ymd=ymd), timeout=20)
    response.raise_for_status()
    listed = response.json()
    if "沒有符合條件" in listed.get("stat", ""):
        return None
    stocks = stock_rows(listed, day, "上市")
    otc = session.get(config.TPEX_STOCK_URL, params={
        "date": day.replace("-", "/"), "type": "EW", "response": "json",
    }, timeout=20)
    otc.raise_for_status()
    stocks.update(stock_rows(otc.json(), day, "上櫃"))
    time.sleep(1.5)
    url = config.CB_QUOTES_URL.format(y=ymd[:4], ym=ymd[:6], ymd=ymd)
    report = session.get(url, timeout=20)
    report.raise_for_status()
    bonds = parse_cb_csv(report.content.decode("cp950", errors="replace"))
    if not bonds:
        raise ValueError("缺少可轉債日報")
    return {"date": day, "stocks": stocks, "bonds": bonds}


def read_cache(through):
    for path in sorted(CACHE.glob("????-??-??.json")):
        if path.stem <= through:
            report = json.loads(path.read_text(encoding="utf-8"))
            if report["date"] != path.stem:
                raise ValueError(f"{path.name} 快取日期不符")
            yield report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--end", type=date.fromisoformat, default=config.tw_today())
    parser.add_argument("--days", type=int, default=180, help="涵蓋的日曆天數，含結束日")
    args = parser.parse_args()
    CACHE.mkdir(parents=True, exist_ok=True)
    failed = []
    with requests.Session() as session:
        session.headers.update(HEADERS)
        for offset in range(args.days):
            d = args.end - timedelta(days=offset)
            target = CACHE / f"{d}.json"
            if d.weekday() >= 5 or target.exists():
                continue
            try:
                report = download(d.isoformat(), session)
                if report:
                    tmp = target.with_suffix(f".{os.getpid()}.tmp")
                    tmp.write_text(json.dumps(report, ensure_ascii=False), encoding="utf-8")
                    tmp.replace(target)
                    print(d, len(report["stocks"]), len(report["bonds"]), flush=True)
            except (requests.RequestException, ValueError, KeyError, IndexError) as exc:
                print(d, str(exc)[:140], flush=True)
                failed.append(d.isoformat())
            time.sleep(2)
    if failed:
        raise SystemExit(f"請重新執行補齊缺漏日或核對休市日：{', '.join(failed)}")


if __name__ == "__main__":
    main()
