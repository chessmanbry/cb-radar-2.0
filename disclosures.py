"""Collect candidate board resolutions from MOPS daily material disclosures."""
import argparse
from datetime import date, timedelta
import json
import re
import time

from lxml import html
import requests

import config

URL = "https://mopsov.twse.com.tw/mops/web/ajax_t05st02"
CACHE = config.DATA_DIR / "disclosures"


def kinds(title):
    title = re.sub(r"\s+", "", title)
    if re.search(r"代(?:重要)?子公司|代本公司|代孫公司|更正|補充|撤銷|取消|終止|修訂|修正|展延|轉讓|執行完|期間屆滿|變更|調整|訂定|到期|進度", title):
        return []
    if not re.search(r"董事會.{0,8}(?:決議|通過)|決議", title):
        return []
    matches = []
    if re.search(r"發行.{0,30}(?:轉換公司債|可轉債|轉換債券)", title):
        matches.append("cb")
    if re.search(r"買回.{0,10}(?:庫藏股|股份|股票)|庫藏股.{0,6}買回", title):
        matches.append("buyback")
    return matches


def parse_report(content, day):
    tree = html.fromstring(content)
    found = False
    items = []
    for row in tree.xpath("//tr"):
        fields = ["".join(c.text_content().split()) for c in row.xpath("./td|./th")]
        if fields[:5] == ["發言日期", "發言時間", "公司代號", "公司名稱", "主旨"]:
            found = True
            continue
        if not found or len(fields) < 5 or not re.fullmatch(r"[1-9]\d{3}", fields[2]):
            continue
        roc, clock, code, name, title = fields[:5]
        y, m, d = map(int, roc.split("/"))
        announced = date(y + 1911, m, d)
        if not day - timedelta(days=1) <= announced <= day:
            raise ValueError("發言日期與查詢日不符")
        for kind in kinds(title):
            items.append(dict(date=announced.isoformat(), time=clock, code=code,
                              name=name, title=title, kind=kind))
    if not found and not any(msg in tree.text_content() for msg in ("查無資料", "查無所需資料", "無重大訊息")):
        raise ValueError("重大訊息表無法辨識")
    return items


def collect(day, session):
    response = session.post(URL, data={
        "step": "1", "step00": "0", "firstin": "ture", "off": "1", "TYPEK": "all",
        "year": str(day.year - 1911), "month": f"{day.month:02}", "day": f"{day.day:02}",
    }, timeout=30)
    response.raise_for_status()
    items = parse_report(response.content.decode("utf-8"), day)
    path = CACHE / f"{day}.json"
    temp = path.with_suffix(".tmp")
    temp.write_text(json.dumps(items, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    temp.replace(path)
    return len(items)


def events(through, stocks):
    unique = {}
    for path in sorted(CACHE.glob("????-??-??.json")):
        for item in json.loads(path.read_text(encoding="utf-8")):
            if item["code"] in stocks and item["date"] <= through:
                unique[tuple(item[k] for k in ("code", "date", "time", "kind", "title"))] = item
    return sorted(unique.values(), key=lambda item: (item["date"], item["time"]), reverse=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--end", type=date.fromisoformat, default=config.tw_today())
    parser.add_argument("--days", type=int, default=3)
    args = parser.parse_args()
    CACHE.mkdir(parents=True, exist_ok=True)
    failed = []
    today = date.fromisoformat(config.tw_today())
    with requests.Session() as session:
        for offset in range(args.days):
            day = args.end - timedelta(days=offset)
            if day < today - timedelta(days=1) and (CACHE / f"{day}.json").exists():
                continue
            try:
                print(day, collect(day, session), flush=True)
            except (requests.RequestException, ValueError) as exc:
                failed.append(day.isoformat())
                print(day, str(exc)[:100], flush=True)
                if len(failed) >= 3:
                    break
            time.sleep(3)
    if failed:
        raise SystemExit("未取得公告，請稍後重試：" + ", ".join(failed))


if __name__ == "__main__":
    main()
