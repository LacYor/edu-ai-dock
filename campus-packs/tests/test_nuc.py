"""用合成输入核对校历、学期回退和网页登录约束，不访问学校。"""
import unittest

from campus_expr import eval_expr
from tools.contracts import ROOT, load
from validate_pack import Checker


class NucTest(unittest.TestCase):
    def setUp(self):
        self.path = ROOT / "packs/nuc/standard.json"
        self.pack = load(self.path)
        self.home, self.calendar = self.pack["prepare"]
        self.timetable, self.grades, self.exams = self.pack["capabilities"]

    def evaluate(self, expr, **env):
        return eval_expr(expr, env, self.pack["defs"])

    def test_calendar(self):
        self.assertTrue(self.calendar["request"]["acceptHttpError"])
        check = self.calendar["check"]
        for bad in (None, [], {}, False, 1, "[]", "<html>登录</html>", {"0": {"rq": "2026-09-07"}},
                    [None], [{"zs": "1"}], [{"rq": "暂未发布"}]):
            with self.subTest(body=bad):
                self.assertIs(self.evaluate(check, httpStatus=200, body=bad), False)
        for field in ("rq", "zcrq"):
            body = [{"zs": "1", field: "2026-09-07 至 2026-09-13"}, {"zs": "2"}]
            self.assertIs(self.evaluate(check, httpStatus=503, body=body), False)
            self.assertIs(self.evaluate(check, httpStatus=200, body=body), True)
            values = {k: self.evaluate(expr, body=body) for k, expr in self.calendar["outputs"]}
            self.assertEqual(values, {"semesterStartDate": "2026-09-07", "weekCount": 2})

    def test_candidates_use_available_terms_newest_first(self):
        page = """<select id='xnm'><option value='2024'><option value='2026'><option value='2025'></select>
                  <select id='xqm'><option value='3'><option value='12'><option value='3'></select>"""
        self.assertTrue(self.evaluate(self.home["check"], body=page, httpStatus=200))
        self.assertFalse(self.evaluate(self.home["check"], body="登录", httpStatus=200))
        options = {k: self.evaluate(expr, body=page) for k, expr in self.home["outputs"]}
        fallback = self.timetable["fallback"]
        self.assertEqual(fallback["maxTries"], 4)

        def terms(current):
            candidates = self.evaluate(fallback["candidates"], xnmValue="2026", xqmValue=current, **options)
            result = []
            for candidate in candidates[:fallback["maxTries"]]:
                for step in (self.calendar, self.timetable):
                    params = dict(step["request"]["body"])
                    self.assertEqual(self.evaluate(params["xnm"], **candidate), candidate["xnmValue"])
                    self.assertEqual(self.evaluate(params["xqm"], **candidate), candidate["xqmValue"])
                result.append(self.evaluate(self.timetable["term"], **candidate))
            return result

        self.assertEqual(terms("3"), ["2025-12", "2025-3", "2024-12", "2024-3"])
        self.assertEqual(terms("12"), ["2026-3", "2025-12", "2025-3", "2024-12"])
        options.update(xnmOptions=["2026", "2024"], xqmOptions=["3"])
        self.assertEqual(terms("3"), ["2024-3"])

    def test_data_response_shapes(self):
        for cap, key in ((self.timetable, "kbList"), (self.grades, "items"), (self.exams, "items")):
            for bad in ("<html>登录</html>", {}, {key: None}, {key: "[]"}, {key: {}}, {key: 1}):
                self.assertIs(self.evaluate(cap["check"], body=bad, httpStatus=200), False)
            for rows in ([], [{"kcmc": "示例课"}]):
                self.assertIs(self.evaluate(cap["check"], body={key: rows}, httpStatus=200), True)
                self.assertIs(self.evaluate(cap["check"], body={key: rows}, httpStatus=500), False)

    def test_web_login_contract(self):
        def validate(pack):
            errors, warnings = [], []
            Checker(self.path, pack, errors, warnings).check()
            return errors, warnings

        self.assertEqual(validate(self.pack), ([], []))
        for change in (
            lambda p: p.update(login={"steps": [], "success": "true"}),
            lambda p: p["webLogin"].update(guide=" "),
            lambda p: p["webLogin"].update(entry="https://portal.other.edu.cn/"),
            lambda p: p["webLogin"].update(entry="https://xmh.nuc.edu.cn/../"),
            lambda p: p["webLogin"].update(extra=True),
            lambda p: p["fields"][0].update(required=False),
            lambda p: p["fields"][1].update(default="http://jw.nuc.edu.cn/"),
            lambda p: p["prepare"][0].pop("check"),
            lambda p: p["prepare"][0]["request"].update(headers={"Cookie": "cookie"}),
            lambda p: p["capabilities"][0]["request"].update(headers=[["cookie", "cookie"]]),
        ):
            pack = load(self.path)
            change(pack)
            self.assertIn("webLogin", "\n".join(validate(pack)[0]))
        base = "https://gateway.nuc.edu.cn/proxy/jwglxt/"
        self.pack["fields"][1]["default"] = base
        self.assertEqual(validate(self.pack), ([], []))
        for step in self.pack["prepare"] + self.pack["capabilities"]:
            self.assertTrue(self.evaluate(step["request"]["url"], baseUrl=base).startswith(base))
