"""Compare stock and CB features on identical, strictly later dates."""
from pathlib import Path
import re

import pandas as pd

from market_data import number, read_cache
from stock_analysis import stock_closes, verified_quotes

STOCK = ["return_1", "return_5"]
BOND = ["cb_mean_close", "cb_volume"]
MIN_TRAIN_DATES = 60
TEST_DATES = 20
MAE = "平均絕對誤差（百分點）"


def align_samples(closes, cb):
    # Shift on the whole snapshot calendar. Never fill a suspended stock's price.
    returns = closes.pct_change(fill_method=None)
    forward = returns.shift(-1)
    panel = pd.concat([returns.stack().rename("return_1"),
                       closes.pct_change(5, fill_method=None).stack().rename("return_5"),
                       forward.stack().rename("target")], axis=1)
    panel = panel.join(cb)
    label_dates = pd.Series(closes.index, index=closes.index).shift(-1)
    panel["target_date"] = panel.index.get_level_values("date").map(label_dates)
    return panel.dropna().reset_index()


def samples(history):
    quotes = verified_quotes(history)
    closes = stock_closes(quotes).unstack("stock_id").sort_index()
    excluded = quotes["cb_name"].str.contains("E", na=False)
    valid = quotes.loc[~excluded & quotes["cb_close"].notna() & quotes["volume"].gt(0)]
    cb = valid.groupby(["date", "stock_id"]).agg(
        cb_mean_close=("cb_close", "mean"), cb_volume=("volume", "sum"))
    return align_samples(closes, cb)


def market_samples(reports):
    """Use only contemporaneous stock and bond reports, including historical exits."""
    prices = {}
    rows = []
    for report in reports:
        day = report["date"]
        prices[day] = {code: values[5] for code, values in report["stocks"].items()}
        for bond in report["bonds"]:
            code = bond["cb_id"]
            close = number(bond["close"])
            volume = number(bond["volume"])
            if not re.fullmatch(r"[1-9]\d{4,5}", code) or "E" in bond["cb_name"]:
                continue
            if code[:4] in prices[day] and close and close > 0 and volume and volume > 0:
                rows.append((day, code[:4], code, close, volume))
    closes = pd.DataFrame.from_dict(prices, orient="index").sort_index()
    closes.index.name = "date"
    closes.columns.name = "stock_id"
    quotes = pd.DataFrame(rows, columns=["date", "stock_id", "cb_id", "close", "volume"])
    cb = quotes.drop_duplicates(["date", "cb_id"]).groupby(["date", "stock_id"]).agg(
        cb_mean_close=("close", "mean"), cb_volume=("volume", "sum"))
    return align_samples(closes, cb)


def split(frame):
    dates = sorted(frame["date"].unique())
    if len(dates) <= TEST_DATES:
        return None
    cutoff = dates[-TEST_DATES]
    train = frame.loc[frame["target_date"] < cutoff]
    if train["date"].nunique() < MIN_TRAIN_DATES:
        return None
    return train, frame.loc[frame["date"] >= cutoff]


def estimators():
    from sklearn.linear_model import Ridge
    from sklearn.pipeline import make_pipeline
    from sklearn.preprocessing import StandardScaler
    from sklearn.ensemble import RandomForestRegressor

    yield "Ridge", make_pipeline(StandardScaler(), Ridge())
    yield "Random Forest", RandomForestRegressor(n_estimators=60, max_depth=5,
                                                 n_jobs=1, random_state=42)
    try:
        from xgboost import XGBRegressor
        yield "XGBoost", XGBRegressor(n_estimators=50, max_depth=2, n_jobs=1,
                                     random_state=42, objective="reg:squarederror")
    except (ImportError, OSError, ValueError):
        yield "XGBoost", None
    try:
        from lightgbm import LGBMRegressor
        yield "LightGBM", LGBMRegressor(n_estimators=50, num_leaves=7, n_jobs=1,
                                       random_state=42, verbosity=-1)
    except (ImportError, OSError):
        yield "LightGBM", None
    try:
        from catboost import CatBoostRegressor
        yield "CatBoost", CatBoostRegressor(iterations=50, depth=4, thread_count=1,
                                           random_seed=42, allow_writing_files=False, verbose=False)
    except (ImportError, OSError):
        yield "CatBoost", None


def evaluate(train, test):
    from sklearn.base import clone
    from sklearn.metrics import mean_absolute_error

    results = []
    missing = []
    for name, estimator in estimators():
        if estimator is None:
            missing.append(name)
            continue
        for model, features in [("A", STOCK), ("B", STOCK + BOND)]:
            fit = clone(estimator).fit(train[features], train["target"])
            pred = fit.predict(test[features])
            results.append({"演算法": name, "特徵組": model,
                            MAE: mean_absolute_error(test["target"], pred) * 100})
    scores = pd.DataFrame(results)
    scores.attrs["missing"] = missing
    return scores


def research_frame(through, history):
    reports = list(read_cache(through))
    if len(reports) > history["date"].nunique():
        return market_samples(reports), "證交所與櫃買中心歷史日報"
    return samples(history), "每日 CB 快照"


def main():
    paths = sorted(Path(__file__).with_name("data").glob("daily_*.csv"))
    if not paths:
        print("尚無 daily_*.csv 行情快照。")
        return
    history = pd.concat([pd.read_csv(p, dtype={"cb_id": str, "stock_id": str}).assign(
        date=p.stem.removeprefix("daily_")) for p in paths], ignore_index=True)
    frame, source = research_frame(history["date"].max(), history)
    folds = split(frame)
    print(f"{source}：{len(frame)} 筆共同樣本，{frame['date'].nunique()} 個特徵日期。")
    if folds is None:
        print("資料不足。需要至少 60 個訓練日期與 20 個測試日期，且訓練標籤早於測試期。")
        return
    train, test = folds
    for name, part in [("訓練", train), ("測試", test)]:
        print(name, part["date"].min(), part["date"].max(), len(part), "筆")
    scores = evaluate(train, test)
    print(scores.to_string(index=False))
    if scores.attrs["missing"]:
        print("未載入套件", scores.attrs["missing"])


if __name__ == "__main__":
    main()
