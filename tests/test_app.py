"""python -m unittest discover tests   (no network needed; YL_NETWORK=1 also hits the live notice board)"""
import json
import os
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path

os.environ["YL_HOME"] = tempfile.mkdtemp(prefix="yl-test-")  # never touch the real ~/.yonsei-life
from yl import actions, extract, server, store, tools  # noqa: E402

EXTRA = {"prepare_certificate_issue": ["--platform", "windows"], "build_daily_briefing": ["--now", "2026-12-05T09:00:00+09:00"]}


class Tools(unittest.TestCase):
    def test_every_sample_runs_clean(self):
        for t in tools.catalog():
            with self.subTest(tool=t["name"]):
                r = tools.run(t["name"], t["sample"], EXTRA.get(t["name"], []))
                self.assertNotIn("error", r, r.get("error"))

    def test_learnus_fixtures(self):
        base = tools.SKILL
        for name, (wf, _, _) in tools.HTML_TOOLS.items():
            fx = next((base / wf / "fixtures").glob("*.html"))
            with self.subTest(tool=name):
                r = tools.run_html(name, fx.read_text(encoding="utf-8"), "https://ys.learnus.org/course/view.php?id=1")
                self.assertEqual(r["status"], "authenticated")

    def test_unknown_tool(self):
        with self.assertRaises(tools.ToolError):
            tools.run("rm_rf", {})


class Notices(unittest.TestCase):
    def test_range_with_dotted_days_and_times(self):
        text = "신청 2026.12.22.( 화 ) 09:00 ~ 12.28.( 월 ) 17:00 학사포탈 합격자 발표 2027.2.3.( 수 )"
        got = [(m["date"], m["time"], m["range_role"]) for m in server.notices.extract_dates(text, "2026-12-04", False)]
        self.assertEqual(got[:2], [("2026-12-22", "09:00", "start"), ("2026-12-28", "17:00", "end")])

    def test_yearless_january_rolls_over_from_december(self):
        got = server.notices.extract_dates("접수 마감 1월 5일(월) 오후 5시", "2026-12-20", False)
        self.assertEqual((got[0]["date"], got[0]["time"]), ("2027-01-05", "17:00"))

    def test_bare_decimal_is_not_a_date(self):
        self.assertEqual(server.notices.extract_dates("평점 3.5 이상 신청", "2026-12-01", True), [])

    def test_rss_parse_strips_stray_brace(self):
        xml = "<item><title><![CDATA[장학 안내}]]></title><link>/bbs/sc/58/1/artclView.do?layout=x</link><pubDate>2026-12-04 17:30:52.0</pubDate><author>학생지원팀</author><description><![CDATA[본문]]></description></item>"
        n = server.notices.parse_rss(xml, "university")[0]
        self.assertEqual((n["title"], n["url"], n["published"]), ("장학 안내", "https://www.yonsei.ac.kr/bbs/sc/58/1/artclView.do", "2026-12-04"))

    @unittest.skipUnless(os.environ.get("YL_NETWORK"), "set YL_NETWORK=1 for live board checks")
    def test_live_board(self):
        a = server.notice_args({"limit": "3"})
        self.assertGreater(server.notices.cmd_search(a)["window_count"], 0)


class Extract(unittest.TestCase):
    def test_schema_is_strict_and_nullable(self):
        s = extract.schema_from(tools.sample("summarize_grades"))
        self.assertFalse(s["additionalProperties"])
        self.assertIn("null", s["properties"]["displayed_gpa"]["type"])
        row = s["properties"]["grades"]["items"]
        self.assertIn("grade_points", row["properties"])  # union of keys across sample rows
        self.assertEqual(sorted(row["required"]), sorted(row["properties"]))

    def test_strip_nulls(self):
        self.assertEqual(extract.strip_nulls({"a": None, "b": [1, None, {"c": None}]}), {"b": [1, {}]})


class Actions(unittest.TestCase):
    def test_cert_request_is_built_from_choices_only(self):
        r = actions.cert_request({"certificate_type": "transcript", "language": "en", "include_conversion": True, "copies": 9})
        self.assertEqual(r, {"certificate_type": "transcript", "language": "en", "copies": 1, "output": "pdf", "login_state": "connected",
                             "include_rank": False, "include_conversion": True, "conversion_scale": "4.5"})
        self.assertNotIn("include_rank", actions.cert_request({"certificate_type": "enrollment"}))
        with self.assertRaises(actions.ActionError):
            actions.cert_request({"certificate_type": "forged"})

    def test_cert_request_passes_the_skill_validator(self):
        r = tools.run("prepare_certificate_issue", actions.cert_request({"certificate_type": "enrollment"}), ["--platform", "windows"])
        self.assertNotIn("error", r)

    def test_open_pdf_only_inside_output_folder(self):
        for bad in (__file__, str(actions.OUT_DIR / ".." / "x.pdf"), "C:/Windows/notepad.exe"):
            with self.assertRaises(actions.ActionError):
                actions.open_pdf(bad)


class Today(unittest.TestCase):
    def test_korean_learnus_dates_do_not_break_briefing(self):
        server.upcoming_deadlines = lambda limit=15: {"upcoming": [], "errors": []}
        store.put("learnus_deadlines", {}, {"deadlines": [
            {"assignment": "과제 A", "deadline": "2099년 8월 10일 오후 11:00", "url": "https://ys.learnus.org/x"},
            {"assignment": "과제 B", "deadline": "언젠가"}]})
        d = server.build_today()
        titles = [i["title"] for i in d["later"]] + [b["title"] for sec in d["briefing"]["sections"].values() for b in sec]
        self.assertIn("과제 A", titles)
        self.assertIn("과제 B", [b["title"] for b in d["briefing"]["sections"].get("확인 필요", [])])

    def test_to_iso(self):
        now = server.now_seoul()
        self.assertEqual(server.to_iso("2026-08-03 23:59", now), "2026-08-03T23:59:00+09:00")
        self.assertIsNone(server.to_iso("내일", now))


class Http(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.srv = ThreadingHTTPServer(("127.0.0.1", 0), server.Handler)
        threading.Thread(target=cls.srv.serve_forever, daemon=True).start()
        cls.base = f"http://127.0.0.1:{cls.srv.server_port}/api/"

    @classmethod
    def tearDownClass(cls):
        cls.srv.shutdown()

    def call(self, path, body=None, headers=None):
        req = urllib.request.Request(self.base + path, data=json.dumps(body).encode() if body is not None else None,
                                     headers={"Content-Type": "application/json", **(headers or {})})
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                return r.status, json.loads(r.read())
        except urllib.error.HTTPError as e:
            return e.code, json.loads(e.read())

    def tearDown(self):
        server.PUBLIC = False

    def test_local_run_and_save(self):
        code, d = self.call("run/check_schedule", {"input": tools.sample("check_schedule"), "save": True})
        self.assertEqual(code, 200)
        self.assertTrue(d["result"]["conflict_free"])
        self.assertEqual(self.call("data/check_schedule")[1]["data"], tools.sample("check_schedule"))

    def test_foreign_host_refused(self):
        self.assertEqual(self.call("meta", headers={"Host": "evil.example"})[0], 403)

    def test_cross_site_origin_refused_for_local_features(self):
        self.assertEqual(self.call("browser/open", {}, {"Origin": "https://evil.example"})[0], 403)

    def test_public_mode_limits(self):
        server.PUBLIC = True
        self.assertEqual(self.call("data")[0], 403)
        self.assertEqual(self.call("extract", {"tool": "summarize_grades", "text": "x"})[0], 403)
        self.assertEqual(self.call("run/summarize_grades", {"input": tools.sample("summarize_grades")})[0], 403)
        code, d = self.call("run/check_space_rules", {"input": tools.sample("check_space_rules"), "save": True})
        self.assertEqual(code, 200)
        self.assertIsNone(store.get("check_space_rules"))  # public mode never stores
        self.assertEqual(self.call("act/cert-prepare", {})[0], 403)
        self.assertEqual(self.call("act/open", {"name": "space"})[0], 403)
        meta = self.call("meta")[1]
        self.assertTrue(all(t["public"] for t in meta["tools"]))
        self.assertFalse(meta["ai"])


if __name__ == "__main__":
    unittest.main()
