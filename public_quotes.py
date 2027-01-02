"""Publish exchange closes independently of CB reports and model training."""
from datetime import date
import json
from pathlib import Path
import re

import requests

from config import TWSE_DAILY_URL, TPEX_STOCK_URL, tw_now
from market_data import stock_rows
from fetch import HEADERS
from open_market import collect

TARGET = Path(__file__).parent / "market" / "public" / "quotes.json"
RANKING = "https://www.tpex.org.tw/openapi/v1/tpex_active_broker_volume"


def ranking(rows, today):
    """TPEx dataset 11628 covers securities firms, not individual branches."""
    if not isinstance(rows, list) or not 1 <= len(rows) <= 300:
        raise ValueError("unexpected broker ranking size")
    groups = {}
    day = None
    for item in rows:
        stamp = date.fromisoformat(item["Date"]).isoformat()
        if stamp > today or day and day != stamp:
            raise ValueError("inconsistent broker dates")
        day = stamp
        name = item["SecuritiesCompanyCodeAndCompanyName"].strip()
        match = re.fullmatch(r"(.+?)\(([A-Za-z0-9]{4,8})\)", name)
        if not match:
            raise ValueError("unknown company format")
        company, symbol = match.groups()
        rank = int(item["StockRanking"])
        order = int(item["SecuritiesFirmsRanking"])
        firm = item["SecuritiesFirmsCode"].strip()
        buy, sell = (int(item[key].replace(",", "")) for key in ("TotalPurchaseShares", "TotalSellShares"))
        if not (1 <= rank <= 30 and 1 <= order <= 10 and 0 < len(firm) <= 40 and
                0 <= min(buy, sell) <= max(buy, sell) < 10**12):
            raise ValueError("invalid broker rank or volume")
        group = groups.setdefault(symbol, {"name": company, "rank": rank, "firms": []})
        if group["rank"] != rank or any(row[0] == order for row in group["firms"]):
            raise ValueError("inconsistent ranking")
        group["firms"].append([order, firm, buy, sell])
    return {"day": day, "stocks": groups}


def latest():
    return json.loads(TARGET.read_text()) if TARGET.exists() else {"markets": {}}


def main():
    now = tw_now()
    day = now.date().isoformat()
    data = latest()
    with requests.Session() as session:
        session.headers.update(HEADERS)
        sources = {
            "上市": (TWSE_DAILY_URL.format(ymd=day.replace("-", "")), {}),
            "上櫃": (TPEX_STOCK_URL, {"date": day.replace("-", "/"), "type": "EW", "response": "json"}),
        }
        if now.weekday() < 5 and now.hour >= 14:
            for market, (url, params) in sources.items():
                try:
                    response = session.get(url, params=params, timeout=20)
                    response.raise_for_status()
                    stocks = stock_rows(response.json(), day, market)
                    if len(stocks) < 600:
                        raise ValueError("incomplete market report")
                    bars = {k: v[2:] for k, v in stocks.items()}
                    current = data["markets"].get(market, {})
                    if current.get("day") != day or current.get("bars") != bars:
                        data["markets"][market] = {"day": day, "bars": bars}
                except (requests.RequestException, ValueError, IndexError, TypeError, KeyError, AttributeError) as exc:
                    print("::warning::", market, day, "no new close", type(exc).__name__)
        # Never treat an intraday partial list as a completed trading day.
        if now.hour >= 14 or now.hour < 9:
            collect(session, data, day)
        try:
            response = session.get(RANKING, timeout=20)
            response.raise_for_status()
            result = ranking(response.json(), day)
            if result["day"] >= data.get("brokers", {}).get("day", ""):
                data["brokers"] = result
        except (requests.RequestException, ValueError, TypeError, KeyError, AttributeError) as exc:
            print("::warning::No new broker rankings", type(exc).__name__)
    if not data["markets"] and "brokers" not in data:
        raise RuntimeError("No valid public market data")
    for key, market in data["markets"].items():
        print(key, market["day"], len(market["bars"]))
    print("Broker ranking", data.get("brokers", {}).get("day", "unavailable"))
    temp = TARGET.with_suffix(".tmp")
    temp.write_text(json.dumps(data, ensure_ascii=False, allow_nan=False, separators=(",", ":")))
    temp.replace(TARGET)


if __name__ == "__main__":
    main()
