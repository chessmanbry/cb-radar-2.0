"""Daily Taiwan open datasets for the stock screener, no user credentials."""
import csv
import io
import math
import re
from datetime import date

import requests

CSV = {
    "上市": "https://www.twse.com.tw/exchangeReport/STOCK_DAY_ALL?response=open_data",
    "上櫃": "https://www.tpex.org.tw/web/stock/aftertrading/DAILY_CLOSE_quotes/stk_quote_result.php?l=zh-tw&o=data",
    "activity": "https://www.twse.com.tw/exchangeReport/MI_5MINS?response=open_data",
}
LEADERS = {"up": ("advanced", "UpRatio"), "down": ("declined", "DownRatio"),
           "amount": ("dollar_volume", "TradeAmount")}


def trading_date(raw, today):
    raw = raw.strip()
    if re.fullmatch(r"\d{7}", raw):
        raw = str(int(raw[:3])+1911) + raw[3:]
    if not re.fullmatch(r"\d{8}", raw):
        raise ValueError("invalid date")
    day = date.fromisoformat(f"{raw[:4]}-{raw[4:6]}-{raw[6:]}")
    if day.weekday() >= 5 or day.isoformat() > today:
        raise ValueError("unexpected trading date")
    return day.isoformat()


def leaders(rows, kind, today):
    if not isinstance(rows, list) or not 1 <= len(rows) <= 30:
        raise ValueError("invalid ranking size")
    day = trading_date(rows[0]["Date"], today)
    values = {}
    for row in rows:
        code = row["SecuritiesCompanyCode"].strip()
        if not re.fullmatch(r"[A-Z0-9]{4,8}", code) or code in values or trading_date(row["Date"], today) != day:
            raise ValueError("duplicate code or mixed dates")
        raw = row[LEADERS[kind][1]].strip().replace(",", "")
        if kind == "amount":
            value = int(raw)
            if not 0 < value < 10**12:
                raise ValueError("invalid trading value")
        else:
            if not raw.endswith("%"):
                raise ValueError("ratio must be a percent")
            value = float(raw[:-1])
            if not math.isfinite(value) or not -100 <= value <= 10000 or (value <= 0 if kind == "up" else value >= 0):
                raise ValueError("invalid price direction")
        values[code] = value
    return {"day": day, "rows": sorted(values.items(), key=lambda pair: pair[1], reverse=kind != "down")}


def activity(rows, filename, today):
    # Dataset 11671 has only times. Its publication date must come from the exchange filename.
    match = re.search(r"MI_5MINS_(\d{8})\.csv", filename)
    if not match:
        raise ValueError("missing market date")
    day = trading_date(match[1], today)
    intervals = []
    previous = boundary = 0
    for i, row in enumerate(rows):
        seconds = 9*3600 + i*5
        expected = f"{seconds//3600:02}{seconds//60%60:02}{seconds%60:02}"
        if row["時間"] != expected or seconds > 13*3600+1800:
            raise ValueError("gap in 5-second series")
        amount = int(row["累積成交金額"].replace(",", "") or ("0" if not i else ""))
        if not previous <= amount < 10**9:
            raise ValueError("invalid cumulative amount")
        previous = amount
        if i and i % 360 == 0:
            intervals.append(amount-boundary)
            boundary = amount
    if len(intervals) != 9 or not previous:
        raise ValueError("missing market close")
    return {"day": day, "millions": intervals}


def closes(rows, market, today):
    listed = market == "上市"
    fields = ("開盤價", "最高價", "最低價", "收盤價") if listed else ("開盤", "最高", "最低", "收盤")
    bars, moves = {}, {}
    day = None
    for row in rows:
        code = row["證券代號" if listed else "代號"].strip()
        if not re.fullmatch(r"[1-9]\d{3}", code):
            continue
        stamp = trading_date(row["日期" if listed else "資料日期"], today)
        if day and day != stamp or code in bars:
            raise ValueError("mixed or duplicate closes")
        day = stamp
        try:
            o, h, low, close = [float(row[k].replace(",", "")) for k in fields]
            volume = int(row["成交股數"].replace(",", ""))
        except ValueError:
            continue  # A security without a trade can have placeholders.
        if not (0 < low <= min(o, close) <= max(o, close) <= h < 10**7 and 0 < volume < 10**13
                and math.isfinite(o) and math.isfinite(close)):
            continue
        bars[code] = [o, h, low, close, volume]
        try:
            change = float(row["漲跌價差" if listed else "漲跌"].replace(",", ""))
        except ValueError:
            continue  # Corporate actions may have no comparable reference price.
        if math.isfinite(change) and close > change:
            moves[code] = round(change/(close-change), 8)
    if len(bars) < 600 or len(moves) < 500:
        raise ValueError("incomplete daily report")
    return {"day": day, "bars": bars, "moves": moves}


def attach_moves(market, report):
    """Keep the original OHLCV series. Only join the change on date, code and close."""
    if not market or report["day"] != market["day"]:
        return False
    moves = {code: ratio for code, ratio in report["moves"].items()
             if code in market["bars"] and report["bars"][code][3] == market["bars"][code][3]}
    if len(moves) < 500:
        raise ValueError("too few matching close prices")
    market["moves"] = moves
    return True


def collect(session, data, today):
    urls = {**CSV, **{k: "https://www.tpex.org.tw/openapi/v1/tpex_active_"+v[0] for k,v in LEADERS.items()}}
    focus = data.setdefault("focus", {})
    for kind,url in urls.items():
        try:
            response = session.get(url, timeout=20)
            response.raise_for_status()
            if kind in LEADERS:
                result = leaders(response.json(), kind, today)
            else:
                try:
                    body = response.content.decode("utf-8-sig")
                except UnicodeDecodeError:
                    body = response.content.decode("cp950")
                rows = csv.DictReader(io.StringIO(body))
                result = (activity(rows, response.headers.get("Content-Disposition", ""), today)
                          if kind == "activity" else closes(rows, kind, today))
            if kind in ("上市", "上櫃"):
                if not attach_moves(data["markets"].get(kind), result):
                    print("::warning::", kind, "no matching close report", result["day"])
                    continue
            elif result["day"] >= focus.get(kind, {}).get("day", ""):
                focus[kind] = result
            print("Open data",kind,result["day"])
        except (requests.RequestException, ValueError, KeyError, IndexError, AttributeError, TypeError, csv.Error) as exc:
            print("::warning::", kind, "retaining last valid report", type(exc).__name__)
