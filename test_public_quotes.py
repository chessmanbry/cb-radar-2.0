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
