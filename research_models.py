"""Compare stock-only and stock + CB features on the same future observations."""
from pathlib import Path
import pandas as pd

from stock_analysis import stock_closes, verified_quotes

STOCK = ["return_1", "return_5"]
BOND = ["cb_mean_close", "cb_volume"]
MIN_TRAIN_DATES = 60
TEST_DATES = 20


def samples(history):
    quotes = verified_quotes(history)
    closes = stock_closes(quotes).unstack("stock_id").sort_index()
    # Shift on the shared snapshot calendar. An absent quote stays missing.
    returns = closes.pct_change(fill_method=None)
    forward = returns.shift(-1)
    panel = pd.concat([returns.stack().rename("return_1"),
                       closes.pct_change(5, fill_method=None).stack().rename("return_5"),
                       forward.stack().rename("target")], axis=1)
    excluded = quotes["cb_name"].str.contains("E", na=False)
    valid = quotes.loc[~excluded & quotes["cb_close"].notna() & quotes["volume"].gt(0)]
    cb = valid.groupby(["date", "stock_id"]).agg(
        cb_mean_close=("cb_close", "mean"), cb_volume=("volume", "sum"))
    panel = panel.join(cb)
    label_dates = pd.Series(closes.index, index=closes.index).shift(-1)
    panel["target_date"] = panel.index.get_level_values("date").map(label_dates)
    return panel.dropna().reset_index()


def split(frame):
    dates = sorted(frame["date"].unique())
    if len(dates) <= TEST_DATES:
        return None
    cutoff = dates[-TEST_DATES]
    train = frame.loc[frame["target_date"] < cutoff]
    if train["date"].nunique() < MIN_TRAIN_DATES:
        return None
    return train, frame.loc[frame["date"] >= cutoff]


def evaluate(train, test):
    from sklearn.linear_model import Ridge
    from sklearn.metrics import mean_absolute_error
    from sklearn.pipeline import make_pipeline
    from sklearn.preprocessing import StandardScaler
    try:
        from xgboost import XGBRegressor
    except (ImportError, OSError, ValueError) as exc:
        raise ImportError("XGBoost 載入失敗，請確認套件與 OpenMP 執行環境。") from exc

    results = []
    for name, factory in [
        ("Ridge", lambda: make_pipeline(StandardScaler(), Ridge())),
        ("XGBoost", lambda: XGBRegressor(n_estimators=50, max_depth=2, n_jobs=1,
                                          random_state=42, objective="reg:squarederror")),
    ]:
        for model, features in [("A", STOCK), ("B", STOCK + BOND)]:
            fit = factory().fit(train[features], train["target"])
            pred = fit.predict(test[features])
            results.append({"演算法": name, "特徵組": model,
                            "平均絕對誤差（百分點）": mean_absolute_error(test["target"], pred) * 100})
    return pd.DataFrame(results)


def main():
    paths = sorted(Path(__file__).with_name("data").glob("daily_*.csv"))
    if not paths:
        print("尚無 daily_*.csv 行情快照。")
        return
    history = pd.concat([pd.read_csv(p, dtype={"cb_id": str, "stock_id": str}).assign(
        date=p.stem.removeprefix("daily_")) for p in paths], ignore_index=True)
    frame = samples(history)
    folds = split(frame)
    print(f"可比較樣本：{len(frame)} 筆，{frame['date'].nunique()} 個特徵日期。")
    if folds is None:
        print("資料不足。需要至少 60 個訓練日期與 20 個測試日期，且訓練標籤早於測試期。")
        return
    train, test = folds
    for name, part in [("訓練", train), ("測試", test)]:
        print(name, part["date"].min(), part["date"].max(), len(part), "筆")
    print(evaluate(train, test).to_string(index=False))


if __name__ == "__main__":
    main()
