import unittest

import numpy as np
import pandas as pd

from research_models import samples, split, evaluate
from stock_analysis import indicators, stock_closes, verified_quotes


def fixture():
    dates = pd.bdate_range("2024-01-01", periods=120).strftime("%Y-%m-%d")
    frames = []
    for bond, price in [("12341", 101), ("12342", 102)]:
        frames.append(pd.DataFrame({
            "stock_id": "1234", "cb_id": bond, "cb_name": "測試", "date": dates,
            "stock_date": dates, "cb_price_date": dates, "stock_close": np.arange(120) + 50,
            "cb_close": price, "volume": 2, "premium": 0.1,
        }))
    return pd.concat(frames, ignore_index=True)


class StockResearchTest(unittest.TestCase):
    def test_indicator_history(self):
        quotes = verified_quotes(fixture())
        close = stock_closes(quotes).droplevel("stock_id")
        values = indicators(close)
        self.assertEqual(len(values), 120)
        self.assertTrue(values["SMA 5"].iloc[:4].isna().all())
        self.assertEqual(values["SMA 5"].iloc[4], 52)
        pd.testing.assert_frame_equal(values.iloc[:40], indicators(close.iloc[:40]))

    def test_unknown_dates_and_conflicting_closes(self):
        history = fixture().iloc[[0, 120]].copy()
        history.iloc[0, history.columns.get_loc("stock_close")] = 900
        self.assertTrue(stock_closes(verified_quotes(history)).isna().all())
        old = verified_quotes(history.drop(columns=["stock_date", "cb_price_date"]))
        self.assertTrue(old[["cb_close", "stock_close", "premium", "volume"]].isna().all().all())

    def test_same_samples_and_purged_labels(self):
        history = fixture()
        frame = samples(history)
        self.assertTrue((frame["cb_volume"] == 4).all())
        self.assertTrue((frame["cb_mean_close"] == 101.5).all())
        self.assertFalse(frame.duplicated(["date", "stock_id"]).any())
        self.assertAlmostEqual(frame["target"].iloc[0], 56 / 55 - 1)
        train, test = split(frame)
        self.assertLess(train["target_date"].max(), test["date"].min())
        self.assertEqual(test["date"].nunique(), 20)
        self.assertIsNone(split(frame.head(25)))
        scores = evaluate(train, test)
        self.assertEqual(len(scores), 10)
        self.assertTrue(np.isfinite(scores.iloc[:, -1]).all())

    def test_stale_quote_never_becomes_return_label(self):
        history = fixture()
        dates = sorted(history["date"].unique())
        history.loc[history["date"] == dates[50], "stock_date"] = dates[49]
        result = samples(history)
        self.assertNotIn(dates[49], result["date"].values)
        self.assertNotIn(dates[50], result["date"].values)
