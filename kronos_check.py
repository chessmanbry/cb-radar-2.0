"""Optional single-stock rolling historical test. Run separately from tree models."""
import argparse
import os
from pathlib import Path
import sys

import pandas as pd

from market_data import read_cache

MODEL_REV = "f4e68697d9d5aed55cef5c96aabc3376bcad9f81"
TOKENIZER_REV = "26966d0035065a0cae0ebad7af8ece35bc1fb51c"
LOOKBACK = 60
HOLDOUT = 20


def load_predictor():
    folder = Path(os.environ.get("KRONOS_DIR", ".kronos"))
    if not (folder / "model" / "kronos.py").is_file():
        raise RuntimeError("請依 README 準備 Kronos 原始碼並設定 KRONOS_DIR")
    sys.path.insert(0, str(folder.resolve()))
    import torch
    from model import Kronos, KronosPredictor, KronosTokenizer

    torch.manual_seed(42)
    torch.set_num_threads(2)
    tokenizer = KronosTokenizer.from_pretrained(
        "NeoQuasar/Kronos-Tokenizer-2k", revision=TOKENIZER_REV)
    model = Kronos.from_pretrained("NeoQuasar/Kronos-mini", revision=MODEL_REV)
    return KronosPredictor(model.eval(), tokenizer.eval(), device="cpu", max_context=512)


def check(stock, through):
    rows = [[report["date"], *report["stocks"][stock][2:]]
            for report in read_cache(through) if stock in report["stocks"]]
    if len(rows) < LOOKBACK + HOLDOUT:
        raise ValueError(f"{stock} 需要 {LOOKBACK + HOLDOUT} 筆有效日 K，目前 {len(rows)} 筆")
    prices = pd.DataFrame(rows, columns=["date", "open", "high", "low", "close", "volume"])
    times = pd.to_datetime(prices.pop("date"))
    predictor = load_predictor()
    result = []
    for i in range(len(prices) - HOLDOUT, len(prices)):
        window = slice(i - LOOKBACK, i)
        prediction = predictor.predict(
            df=prices.iloc[window], x_timestamp=times.iloc[window],
            y_timestamp=times.iloc[i:i + 1], pred_len=1, sample_count=8, verbose=False)
        previous = prices.close.iloc[i - 1]
        result.append({"日期": times.iloc[i].date().isoformat(),
                       "實際報酬 (%)": (prices.close.iloc[i] / previous - 1) * 100,
                       "Kronos-mini (%)": (prediction.close.iloc[0] / previous - 1) * 100})
    return pd.DataFrame(result)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("stock")
    parser.add_argument("--through", default="9999-12-31")
    args = parser.parse_args()
    scores = check(args.stock, args.through)
    print(scores.to_string(index=False))
    print("Kronos-mini MAE（百分點）", (scores.iloc[:, 1] - scores.iloc[:, 2]).abs().mean())
    print("零報酬 MAE（百分點）", scores.iloc[:, 1].abs().mean())
