import unittest
from public_quotes import ranking


class BrokerRankingTest(unittest.TestCase):
    row = {"Date": "20261221", "StockRanking": "1", "SecuritiesCompanyCodeAndCompanyName": "測試(1234)",
           "SecuritiesFirmsRanking": "1", "SecuritiesFirmsCode": "甲證券",
           "TotalPurchaseShares": "1,000", "TotalSellShares": "500"}

    def test_firm_totals_keep_original_unit(self):
        data = ranking([self.row], "2026-12-21")
        self.assertEqual(data["stocks"]["1234"]["firms"], [[1, "甲證券", 1000, 500]])
        self.assertEqual(data["day"], "2026-12-21")

    def test_no_mixed_or_unreliable_results(self):
        for invalid in [[], [self.row, self.row], [dict(self.row, Date="20261222")],
                        [self.row, dict(self.row, Date="20261220", SecuritiesFirmsRanking="2")],
                        [dict(self.row, TotalSellShares="-1")]]:
            with self.assertRaises(ValueError):
                ranking(invalid, "2026-12-21")


class OpenMarketsTest(unittest.TestCase):
    def test_join_only_matching_closes_and_never_replace_volume(self):
        from open_market import attach_moves
        rows = {str(k): [100, 104, 99, 103, 1000000] for k in range(1000, 1502)}
        original = {"day": "2026-12-24", "bars": rows}
        incoming = {"day": "2026-12-23", "bars": {k: v[:4]+[1050000] for k,v in rows.items()},
                    "moves": {k: 0.03 for k in rows}}
        self.assertFalse(attach_moves(original, incoming))
        self.assertNotIn("moves", original)
        incoming["day"] = original["day"]
        incoming["bars"]["1001"][3] = 102
        self.assertTrue(attach_moves(original, incoming))
        self.assertNotIn("1001", original["moves"])
        self.assertEqual(original["moves"]["1000"], 0.03)
        self.assertEqual(original["bars"]["1000"][4], 1000000)

    def test_rankings_and_dates(self):
        from open_market import leaders, trading_date
        today = "2026-12-24"
        self.assertEqual(trading_date("1151224", today), today)
        row = {"SecuritiesCompanyCode": "1234", "Date": "20261224", "DownRatio": "-2.2%"}
        other = dict(row, SecuritiesCompanyCode="2345", DownRatio="-7.2%")
        self.assertEqual(leaders([row,other],"down",today)["rows"][0], ("2345",-7.2))
        for invalid in [row,dict(other,Date="20261223"),dict(other,Date="20261225"),
                        dict(other,DownRatio="NaN%"),dict(other,DownRatio="5%")]:
            with self.assertRaises(ValueError):
                leaders([row,invalid],"down",today)

    def test_every_interval_required_for_market_totals(self):
        from open_market import activity
        rows=[]
        for i in range(3241):
            seconds = 9*3600+i*5
            rows.append({"時間": f"{seconds//3600:02}{seconds//60%60:02}{seconds%60:02}",
                         "累積成交金額": str(i) if i else ""})
        filename="MI_5MINS_20261224.csv"
        self.assertEqual(activity(rows,filename,"2026-12-24")["millions"],[360]*9)
        for bad in [rows[:-1],rows[1:],rows[:500]+rows[501:]]:
            with self.assertRaises(ValueError):
                activity(bad,filename,"2026-12-24")
        with self.assertRaises(ValueError):
            activity(rows,"","2026-12-24")
