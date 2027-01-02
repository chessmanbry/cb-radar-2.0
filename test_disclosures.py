from datetime import date
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase, mock

import disclosures as ds


class DisclosureTests(TestCase):
    def test_decisions_exclude_followups(self):
        self.assertEqual(ds.kinds("公告本公司董事會通過買回公司股份"), ["buyback"])
        self.assertEqual(ds.kinds("董事會決議發行國內第三次無擔保轉換\n公司債暨買回庫藏股"), ["cb", "buyback"])
        for title in ("董事會決議修正發行轉換公司債辦法", "公告買回庫藏股期間屆滿",
                      "代子公司公告董事會決議買回庫藏股", "更正董事會決議發行可轉債",
                      "董事會決議庫藏股轉讓員工", "公告轉換公司債發行價格"):
            self.assertEqual(ds.kinds(title), [], title)

    def test_previous_evening_uses_speech_date_and_deduplicates(self):
        html = """<table><tr><th>發言日期</th><th>發言時間</th><th>公司代號</th>
        <th>公司名稱</th><th>主旨</th></tr><tr><td>115/11/06</td><td>19:00:01</td>
        <td>1234</td><td>測試</td><td>董事會決議實施庫藏股買回</td></tr></table>"""
        rows = ds.parse_report(html, date(2026, 11, 7))
        self.assertEqual(rows[0]["date"], "2026-11-06")
        with TemporaryDirectory() as folder, mock.patch.object(ds, "CACHE", Path(folder)):
            for day in ("2026-11-06", "2026-11-07"):
                (Path(folder) / f"{day}.json").write_text(json.dumps(rows))
            self.assertEqual(ds.events("2026-11-06", {"1234"}), rows)
            self.assertFalse(ds.events("2026-11-05", {"1234"}))
            self.assertFalse(ds.events("2026-11-06", {"1235"}))

    def test_invalid_responses_fail(self):
        with self.assertRaises(ValueError):
            ds.parse_report("<html>查詢失敗</html>", date(2026, 12, 1))
