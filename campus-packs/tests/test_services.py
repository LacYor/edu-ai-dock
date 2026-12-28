"""只用合成数据验证拓展契约，不发送网络请求。"""
import tempfile
import unittest
from argparse import Namespace
from datetime import date
from pathlib import Path

import campus_expr
import pack
from tools.cases import query_values, replay, run_cases
from tools.contracts import ROOT, SERVICES, decode, encode, extension_specs, generate, load, standards
from validate_pack import check_files


class ServiceTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.folder = self.root / "packs/example_u"
        self.folder.mkdir(parents=True)
        self.standard = self.folder / "standard.json"
        self.extra = self.folder / "extension.json"
        self.base = dict(load(ROOT / "packs/swu/standard.json"), id="example_u")
        self.standard.write_bytes(encode(self.base))
        (self.root / "catalog.json").write_bytes(encode(dict(order=[], overrides={})))
        self.ext = load(ROOT / "examples/example_u/extension.json")
        self.rooms, self.cap = self.ext["capabilities"]
        self.living = self.ext["authProfiles"]["living"]

    def errors(self):
        self.extra.write_bytes(encode(self.ext))
        return "\n".join(check_files([self.standard])[0])

    def test_electricity_records(self):
        self.assertFalse(self.errors())
        _, _, info = pack.run(Namespace(command="inspect", ids=["example_u"]), self.root)
        self.assertEqual({"academic": dict(mode="standard", capabilities=["classrooms"]),
                          "living": dict(mode="independent", capabilities=["electricity"])},
                         info["authProfiles"])
        item, = decode(generate(self.root))["packs"]
        self.assertEqual({"version", "path", "capabilities"}, item["extension"].keys())
        self.assertEqual(["classrooms", "electricity"], item["extension"]["capabilities"])
        self.assertNotIn("electricity", {c["id"] for c in item["capabilities"]})
        spec = extension_specs(self.base, self.ext)["living"]
        self.assertEqual(["access"], [f["key"] for f in spec["fields"]])
        self.assertNotIn("defs", spec)
        context = {"query": {"room": "  A101  "}}
        self.assertEqual("A101", campus_expr.eval_expr(self.cap["request"]["body"][0][1], context))

        cases = self.root / "cases/example_u"
        cases.mkdir(parents=True)

        def add(name, stage, body, expect):
            case = dict(format=1, id=name, package="extension", capability="electricity",
                        stage=stage, context=context, input=dict(body=body), expect=expect)
            (cases / (name + ".json")).write_bytes(encode(case))

        for name, value, text in (("zero", 0, "0"), ("credit", "8.20", "8.20"), ("debt", "-0.50", "-0.50")):
            add(name, "rows", dict(ok=True, items=[dict(balance=value, usage="2.00")]),
                dict(count=1, items=[dict(title="A101", fields=dict(balance=text, usage="2.00"))]))
        add("empty", "rows", dict(ok=True, items=[]), dict(count=0, items=[]))
        add("expired", "check", dict(ok=False, items=[]), False)
        add("missing", "check", dict(ok=True, items=[{}]), False)
        self.assertEqual(([], {"example_u": 6}), run_cases(self.root))
        add("false-empty", "rows", dict(ok=False, items=[]), dict(count=0, items=[]))
        self.assertIn("check", run_cases(self.root)[0][0])

    def test_query_form_contract(self):
        param, = self.cap["parameters"]
        for params in ([param] * 2, [dict(param, key=f"k{i}") for i in range(13)],
                       [dict(param, required="false")], [dict(param, default=42)],
                       [dict(param, widget="range", min=1, max=8, default="7-2")],
                       [dict(param, widget="date", default="2027-02-29")],
                       [dict(param, kind="secret")], [None]):
            with self.subTest(params=params), self.assertRaises(ValueError):
                extension_specs(self.base, dict(self.ext, capabilities=[self.rooms, dict(self.cap, parameters=params)]))
        spec = extension_specs(self.base, self.ext)["living"]
        case = dict(capability="electricity", stage="check", input=dict(body=dict(ok=False)), expect=False)
        for query in ({}, {"room": " "}, {"room": 1}, {"room": "A101", "typo": "B"}):
            with self.subTest(query=query), self.assertRaisesRegex(ValueError, "context.query"):
                replay(spec, dict(case, context=dict(query=query)))
        param["default"] = "A101"
        replay(extension_specs(self.base, self.ext)["living"], case)

    def test_query_scope_and_definitions(self):
        self.living["defs"] = {"lookup": "query['room']", "alias": "lookup"}
        self.cap["rowTitle"] = "alias"
        self.assertFalse(self.errors())
        self.ext["capabilities"].append(dict(self.cap, id="water", parameters=[],
                                             request=dict(url="'https://example.invalid/rooms'")))
        self.assertIn("QUERY_UNKNOWN", self.errors())
        self.ext["capabilities"].pop()
        self.living["prepare"][0]["request"]["url"] = "alias"
        self.assertIn("EXPR_SCOPE", self.errors())

    def test_query_validation(self):
        self.cap["rowTitle"] = "let query = row; query['name']"
        self.assertFalse(self.errors())
        self.cap["rowTitle"] = "query['room'] + map([], fn(query) { query['name'] })"
        self.assertFalse(self.errors())
        self.cap["request"]["body"][0][1] = "query['rom']"
        self.assertIn("QUERY_UNKNOWN", self.errors())
        self.cap["request"]["body"][0][1] = "query['room']"
        self.cap["prepare"] = [dict(request=dict(url="'https://example.invalid/'"), outputs={"query": "body"})]
        self.assertIn("保留名", self.errors())
        self.cap.pop("prepare")
        self.cap["request"]["method"] = "DELETE"
        self.assertIn("method", self.errors())

    def test_independent_auth_and_fields(self):
        self.cap["rowTitle"] = "cookie"
        self.assertIn("未定义", self.errors())
        self.cap["rowTitle"] = "query['room']"
        self.living.pop("prepare")
        self.living["login"] = None
        self.assertIn("login.success", self.errors())

    def test_auth_references_and_modes(self):
        profiles = self.ext["authProfiles"]
        for value in (None, [], "missing", ""):
            with self.subTest(auth=value):
                self.cap["auth"] = value
                self.assertIn("electricity.auth", self.errors())
        self.cap.pop("auth")
        self.assertIn("electricity.auth", self.errors())
        self.cap["auth"] = "living"
        for profile in (None, {}, {"mode": "invalid"}, {"mode": "standard", "login": {}},
                        {"mode": "standard", "fields": [{"key": "cookie", "label": "重复"}]}):
            with self.subTest(profile=profile):
                profiles["academic"] = profile
                self.assertIn("authProfiles.academic", self.errors())
        profiles["academic"] = {"mode": "standard"}
        profiles["unused"] = {"mode": "independent"}
        self.assertIn("authProfiles.unused", self.errors())
        profiles.pop("unused")
        self.ext["auth"] = "standard"
        self.assertIn("顶层", self.errors())
        self.ext.pop("auth")
        self.ext["capabilities"].append(dict(id="water", kind="web", auth="living", title="水费",
                                             url="https://example.invalid/"))
        self.assertIn("网页入口", self.errors())

    def test_mixed_profiles_reject_cross_references(self):
        self.living["prepare"][0]["outputs"] = {"livingId": "body['id']"}
        self.living["defs"] = {"livingName": "livingId"}
        self.rooms["rowTitle"] = "access + livingId + livingName"
        self.cap["rowTitle"] = "semesterCode + selectedSemesterCode + cookie"
        errors = self.errors().splitlines()
        for group, names in (("academic", ("access", "livingId", "livingName")),
                             ("living", ("semesterCode", "selectedSemesterCode", "cookie"))):
            for name in names:
                self.assertTrue(any(f"authProfiles.{group}" in line and line.endswith("：" + name)
                                    for line in errors), errors)
        spec = extension_specs(self.base, self.ext)["living"]
        with self.assertRaisesRegex(ValueError, "当前认证组"):
            replay(spec, dict(capability="electricity", stage="check", input=dict(body=dict(ok=False)),
                              context=dict(query=dict(room="A101"), semesterCode="other"), expect=False))

    def test_two_independent_logins_and_shared_billing(self):
        for group in ("academic", "living"):
            self.ext["authProfiles"][group] = dict(
                mode="independent", fields=[dict(key="access", label="凭证", kind="secret")],
                login=dict(steps=[dict(request=dict(url=f"'https://{group}.example.invalid/profile'",
                                                     headers=dict(Authorization="access")),
                                       outputs=[["account", "body['account']"]])], success="body['ok'] == true"),
                defs=dict(caption=f"'{group}-' + account"))
        self.rooms["rowTitle"] = self.cap["rowTitle"] = "caption"
        self.ext["capabilities"].append(dict(self.cap, id="water", title="水费"))
        self.assertFalse(self.errors())
        specs = extension_specs(self.base, self.ext)
        self.assertEqual(["classrooms"], [c["id"] for c in specs["academic"]["capabilities"]])
        self.assertEqual(["electricity", "water"], [c["id"] for c in specs["living"]["capabilities"]])
        cases = self.root / "cases/example_u"
        cases.mkdir(parents=True)
        for service in ("classrooms", "electricity", "water"):
            rooms = service == "classrooms"
            query = {"date": "2026-05-01"} if rooms else {"room": "A101"}
            body = dict(ok=True, rooms=[dict(capacity=60)], items=[dict(balance="1.00")])
            title = "academic-demo" if rooms else "living-demo"
            case = dict(format=1, id=service, package="extension", capability=service,
                        stage="rows", context=dict(query=query, account="demo"), input=dict(body=body),
                        expect=dict(count=1, items=[dict(title=title)]))
            (cases / (service + ".json")).write_bytes(encode(case))
        self.assertEqual(([], {"example_u": 3}), run_cases(self.root))
        self.ext["authProfiles"]["academic"]["login"]["success"] = "missing"
        errors = self.errors()
        self.assertIn("authProfiles.academic", errors)
        self.assertNotIn("authProfiles.living", errors)

    def test_service_ids_are_reserved(self):
        for service in SERVICES:
            with self.subTest(service=service):
                cap = dict(self.cap, id=service, request=dict(url="'https://example.invalid/'"), rowTitle="row")
                cap.pop("parameters")
                cap.pop("auth")
                data = dict(self.base, capabilities=[self.base["capabilities"][0], cap])
                self.standard.write_bytes(encode(data))
                self.assertIn("extension.json", check_files([self.standard])[0][0])
                with self.assertRaisesRegex(ValueError, "extension.json"):
                    generate(self.root)

    def test_classrooms_inputs_and_responses(self):
        spec = extension_specs(load(ROOT / "packs/qiangzhi/standard.json"),
                              load(ROOT / "packs/qiangzhi/extension.json"))["academic"]
        for body in (None, "<html>login</html>", {"other": [{"msg": "error"}]}, [{"jsmc": ""}]):
            replay(spec, dict(capability="classrooms", stage="check", input=dict(body=body), expect=False))
        when = dict(spec["capabilities"][0]["request"]["body"])["time"]
        params = spec["capabilities"][0]["parameters"]
        today = date(2026, 5, 2)
        for inputs, expected in [({}, "2026-05-02"), ({"date": " 2026-05-01 "}, "2026-05-01")]:
            query = query_values(params, inputs, today)
            self.assertEqual(expected, campus_expr.eval_expr(when, {"query": query}))
        cap = load(ROOT / "packs/swu/extension.json")["capabilities"][0]
        campus = next(p for p in cap["parameters"] if p["key"] == "campus")
        code = next(o["value"] for o in campus["options"] if o["label"] == "荣昌校区")
        inputs = dict(campus=code, building="08, 03", floor="3楼", period="1-2")
        env = dict(query=query_values(cap["parameters"], inputs, today), page=2, pageSize=cap["pagination"]["size"])
        self.assertEqual(dict(date="2026-05-02", campusCode="3", buildingCodes=["08", "03"], floorNo="3",
                              periodNos=[1, 2], pageNum=2, pageSize=200),
                         campus_expr.eval_expr(cap["request"]["bodyJson"], env))

    def test_dynamic_options_use_declared_dependencies_and_scope(self):
        source = dict(url="'https://example.invalid/'", dependsOn=["room"], body={"room": "query['room']"},
                      rows="body['items']", value="row['id']")
        self.cap["parameters"].append(dict(key="floor", label="楼层", widget="dialog", optionsSource=source))
        self.assertFalse(self.errors())
        for field, value, reason in (
            ("method", "POST", "GET"), ("rows", "(", "语法"), ("rows", "row", "未定义"),
            ("check", "page", "未定义"), ("dependsOn", [], "QUERY_UNKNOWN"),
            ("dependsOn", ["floor"], "循环"), ("url", "cookie", "未定义"),
        ):
            with self.subTest(field=field):
                self.cap["parameters"][-1]["optionsSource"] = {**source, field: value}
                self.assertIn(reason, self.errors())
        self.cap["parameters"][0].update(widget="dialog", options=[
            {"value": "101", "label": "101", "when": {"floor": "1"}}])
        self.cap["parameters"][-1]["optionsSource"] = source
        self.assertIn("循环", self.errors())

    def test_time_requires_standard_slots(self):
        self.cap["parameters"].append(dict(key="period", label="时段", widget="time"))
        self.assertIn("timeSlots", self.errors())

    def test_shared_and_independent_specs_across_standard_packs(self):
        # 在临时目录套用合成声明，仅测试认证环境和校验器，无学校接口可用性含义。
        for path in standards(ROOT):
            base = load(path)
            folder = self.root / "packs" / base["id"]
            folder.mkdir(exist_ok=True)
            (folder / "standard.json").write_bytes(path.read_bytes())
            extra = folder / "extension.json"
            for auth in ("standard", "independent", "mixed"):
                with self.subTest(pack=base["id"], auth=auth):
                    ext = dict(self.ext, id=base["id"])
                    if auth != "mixed":
                        name = "academic" if auth == "standard" else "living"
                        ext["authProfiles"] = {name: self.ext["authProfiles"][name]}
                        req = dict(self.cap["request"])
                        if auth == "standard":
                            req.pop("headers")
                        ext["capabilities"] = [dict(self.rooms, auth=name), dict(self.cap, auth=name, request=req)]
                    extra.write_bytes(encode(ext))
                    self.assertEqual([], check_files([extra])[0])
