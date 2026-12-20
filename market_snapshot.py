"""Generate a local, offline dataset shared by the browser and both native builds."""
import argparse
import csv
import gzip
import json
from pathlib import Path

from config import DATA_DIR
from disclosures import events
from ownership import enrich
from market_data import number, read_cache

OUTPUT = Path(__file__).parent / "market" / "public" / "snapshot.json"


def terms_history(through):
    """Key by bond and issue date. No future terms in a historical view."""
    records = {}
    for path in sorted((DATA_DIR / "archive").glob("*.json.gz")):
        day = path.name[:10]
        if day > through:
            continue
        with gzip.open(path, "rt", encoding="utf-8") as file:
            terms = json.load(file)["cb_terms"]
        for term in terms:
            code = term["BondCode"].strip()
            issued = term["IssueDate"]
            if not code.isdigit() or len(code) not in (5, 6) or term["Currency"] != "1":
                continue
            if len(issued) != 8 or issued > day.replace("-", "") or "E" in term["ShortName"]:
                continue
            if term.get("Date", "") > day.replace("-", ""):
                continue
            issuer = term["IssuerCode"].strip().lstrip("0")
            if code[:4] != issuer:
                continue
            key = (issuer, code, issued)
            records[key] = {
                "id": code, "name": term["ShortName"].strip(), "issuer": term["IssuerName"].strip(),
                "issued": f"{issued[:4]}-{issued[4:6]}-{issued[6:]}",
                "amount": number(term["IssueAmount"]), "asOf": day,
            }
    return records


def snapshot(through, include_research=False):
    files = [p for p in sorted(DATA_DIR.glob("daily_*.csv")) if p.stem[6:] <= through]
    if not files:
        raise ValueError("沒有指定日期以前的每日快照")
    day = files[-1].stem[6:]
    stocks = {}
    reports = list(read_cache(through))
    for report in reports:
        for code, (name, market, *bar) in report["stocks"].items():
            if code not in stocks:
                stocks[code] = {"bars": [], "bonds": []}
            stocks[code].update(name=name, market=market)
            stocks[code]["bars"].append([report["date"], *bar])
    records = terms_history(day)
    for (code, _, _), term in records.items():
        stocks.setdefault(code, {"name": term["issuer"], "market": "", "bars": [], "bonds": []})
        stocks[code]["bonds"].append(term)
    with files[-1].open(encoding="utf-8-sig") as f:
        for row in csv.DictReader(f):
            code, bond = row["stock_id"], row["cb_id"]
            if not code or "E" in row["cb_name"] or row.get("code_mismatch") == "True":
                continue
            stock = stocks.setdefault(code, {"name": code, "market": "", "bars": [], "bonds": []})
            current = records.get((code, bond, row.get("issue_date")))
            if current is None:
                current = {"id": bond, "name": row["cb_name"], "issued": None, "amount": None}
                stock["bonds"].append(current)
            dated = row.get("cb_price_date") == day
            current.update(active=True, conversion=number(row["conv_price_now"]),
                           close=number(row["cb_close"]) if dated else None,
                           volume=number(row["volume"]) if dated else None,
                           premium=number(row["premium"]) if dated and row.get("stock_date") == day else None)
    result = {"day": day, "stocks": stocks, "research": None,
              "calendar": [r["date"] for r in reports], "events": events(through, stocks)}
    enrich(stocks, through)
    if include_research and reports:
        from session_risk import fit_risk
        result["riskModel"] = fit_risk(stocks, result["calendar"])
        from research_models import evaluate, market_samples, split, MAE
        frame = market_samples(reports)
        folds = split(frame)
        if folds:
            train, test = folds
            scores = evaluate(train, test)
            result["research"] = {
                "train": [train.date.min(), train.date.max()], "test": [test.date.min(), test.date.max()],
                "n": len(test), "through": test.target_date.max(),
                "scores": scores.pivot(index="演算法", columns="特徵組", values=MAE).to_dict("index"),
            }
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--through", default="9999-12-31")
    parser.add_argument("--research", action="store_true")
    args = parser.parse_args()
    data = snapshot(args.through, args.research)
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    temp = OUTPUT.with_suffix(".tmp")
    temp.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":"), allow_nan=False),
                    encoding="utf-8")
    temp.replace(OUTPUT)
    print("股票", len(data["stocks"]), "CB 快照", data["day"], "模型", data["research"])


if __name__ == "__main__":
    main()
