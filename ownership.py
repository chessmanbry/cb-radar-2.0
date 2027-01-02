"""Import the open TDCC weekly ownership distribution and official day-trade lists."""
import argparse
import csv
import io
import json
from datetime import date, datetime
from pathlib import Path

import requests
from config import DATA_DIR

ROOT = DATA_DIR / "ownership-cache"
ARCHIVE = "wirelessr/tdcc-opendata-archive"
REV = "4fa24b1d75e40a856b47d2e51b1af837e0266258"
LATEST = "https://openapi.tdcc.com.tw/v1/opendata/1-5"
MARKETS = {
    "上市": ("https://openapi.twse.com.tw/v1/exchangeReport/TWTB4U", "Date", "Code", "Suspension"),
    "上櫃": ("https://www.tpex.org.tw/openapi/v1/tpex_securities", "資料日期", "證券代號", "暫停現股賣出後現款買進當沖註記"),
}


def distribution(content):
    if isinstance(content, list):
        rows = ((r.get("資料日期") or r.get("\ufeff資料日期"), r["證券代號"], r["持股分級"],
                 r["人數"], r["股數"], None) for r in content)
    else:
        rows = csv.reader(io.StringIO(content.lstrip("\ufeff")))
        if next(rows)[:3] != ["資料日期", "證券代號", "持股分級"]:
            raise ValueError("集保欄位異動")
    levels = {}
    stamp = None
    for raw, code, group, people, shares, _ in rows:
        code = code.strip()
        if len(code) != 4 or not code.isdigit():
            continue
        if stamp and raw != stamp:
            raise ValueError("集保週報日期混用")
        stamp = raw
        stock = levels.setdefault(code, {})
        rank = int(group)
        if rank in stock:
            raise ValueError("重複級距")
        stock[rank] = int(shares)
    result = {}
    for code, groups in levels.items():
        if not all(k in groups for k in (*range(12, 16), 17)) or groups[17] <= 0:
            continue
        big = sum(groups[k] for k in range(12, 16))
        if 0 <= groups[15] <= big <= groups[17]:
            result[code] = [big, groups[15], groups[17]]
    if not result:
        raise ValueError("集保資料空白")
    return datetime.strptime(stamp, "%Y%m%d").date().isoformat(), result


def save(name, data):
    dest = ROOT / (name + ".json")
    tmp = dest.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    tmp.replace(dest)


def refresh(start=None, latest=None):
    ROOT.mkdir(exist_ok=True, parents=True)
    with requests.Session() as client:
        def get(url):
            response = client.get(url, timeout=45)
            response.raise_for_status()
            return response

        day, counts = distribution(latest.read_text(encoding="utf-8-sig") if latest else get(LATEST).json())
        save(day, counts)
        print(day, len(counts), "TDCC", flush=True)
        for market, (url, stamp, key, flag) in MARKETS.items():
            records = get(url).json()
            dates = {str(r[stamp]) for r in records}
            if len(dates) != 1:
                raise ValueError("當沖標的日期不一致")
            raw = dates.pop()
            effective = date(int(raw[:-4]) + 1911, int(raw[-4:-2]), int(raw[-2:]))
            names = {r[key].strip(): bool(r[flag].strip()) for r in records if len(r[key].strip()) == 4}
            if not names:
                raise ValueError("當沖名單為空")
            save(market, {"date": effective.isoformat(), "codes": names})
            print(market, effective, len(names), flush=True)

        if start:
            year = date.fromisoformat(start).year
            for yr in range(year, int(day[:4]) + 1):
                files = get(f"https://api.github.com/repos/{ARCHIVE}/contents/snapshots/{yr}?ref={REV}").json()
                for item in files:
                    stamp = item["name"][:10]
                    if not start <= stamp < day or (ROOT / f"{stamp}.json").exists():
                        continue
                    if item["name"] != date.fromisoformat(stamp).isoformat() + ".csv":
                        continue
                    url = f"https://raw.githubusercontent.com/{ARCHIVE}/{REV}/snapshots/{yr}/{stamp}.csv"
                    actual, values = distribution(get(url).content.decode("utf-8-sig"))
                    if stamp != actual:
                        raise ValueError("封存檔日期不符")
                    save(stamp, values)
                    print(stamp, len(values), flush=True)


def enrich(stocks, through):
    for path in sorted(ROOT.glob("????-??-??.json")):
        if path.stem > through:
            continue
        for code, counts in json.loads(path.read_text(encoding="utf-8")).items():
            if code in stocks:
                stocks[code].setdefault("owners", []).append([path.stem, *counts])
    for market in MARKETS:
        path = ROOT / (market + ".json")
        if not path.exists():
            continue
        roster = json.loads(path.read_text(encoding="utf-8"))
        for code, stock in stocks.items():
            if stock["market"] == market:
                stock["eligibility"] = [roster["date"], roster["codes"].get(code)]


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--from-week", type=date.fromisoformat)
    parser.add_argument("--latest", type=Path, help="已下載的集保開放資料 CSV")
    args = parser.parse_args()
    refresh(args.from_week.isoformat() if args.from_week else None, args.latest)
