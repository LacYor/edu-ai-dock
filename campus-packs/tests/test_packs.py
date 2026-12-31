import copy
import json
import shutil
import tempfile
import unittest
from argparse import Namespace
from pathlib import Path

import pack
from tools.cases import run_cases, same
from tools.contracts import ROOT, decode, encode, generate, load, replace
from validate_pack import check_files


class PackToolsTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.packs = self.root / "packs"
        self.packs.mkdir()
        self.original = load(ROOT / "packs/zfsoft/standard.json")
        self.file = self.packs / "zfsoft/standard.json"
        self.file.parent.mkdir()
        self.file.write_bytes(encode(self.original))
        (self.root / "catalog.json").write_bytes(encode(dict(order=[], overrides={})))
        self.index = self.root / "index.json"
        self.index.write_bytes(generate(self.root))

    def errors(self, change):
        data = copy.deepcopy(self.original)
        change(data)
        self.file.write_bytes(encode(data))
        return "\n".join(check_files([self.file])[0])

    def test_required_and_bad_types(self):
        for key in ("protocol_version", "fields", "name", "category"):
            self.assertIn(key, self.errors(lambda p: p.pop(key)))
        self.assertIn("fields", self.errors(lambda p: p["fields"][0].update(key=[])))
        self.assertIn("rowTitle", self.errors(lambda p: p["capabilities"][1].pop("rowTitle")))
        self.assertIn("version", self.errors(lambda p: p.update(version="2.2")))
        self.assertFalse(self.errors(lambda p: p.update(name={"zh-CN": "示例", "en": "Sample"})))

    def test_timetable_contract(self):
        def duplicate(data):
            data["capabilities"].append(dict(data["capabilities"][0], id="other"))
        self.assertIn("CAP_TIMETABLE_COUNT", self.errors(duplicate))
        self.assertIn("timetable", self.errors(lambda p: p["capabilities"][0].update(id="wrong")))
        self.assertIn("check", self.errors(lambda p: p["capabilities"][0].update(check="(")))
        self.assertIn("CAP_UNKNOWN", self.errors(lambda p: p["capabilities"][0].update(chek="true")))

    def test_secret_value_never_printed(self):
        message = self.errors(lambda p: p["fields"][1].update(kind="secret", default="synthetic-value"))
        self.assertIn("SECRET_DEFAULT", message)
        self.assertNotIn("synthetic-value", message)

    def test_indirect_scope(self):
        def bad(data):
            data["defs"].update(first="second", second="row")
            data["prepare"][0]["request"]["url"] = "first"
        self.assertIn("first → second → row", self.errors(bad))
        self.assertIn("未定义", self.errors(lambda p: p["prepare"][0].update(message="xqmOptions")))

    def test_strict_read_and_index(self):
        for bad in ('{"x":1,"x":2}', '{"x":NaN}', '{"x":Infinity}', '{"x":1e999}'):
            with self.assertRaises(ValueError):
                decode(bad)
        catalog = self.root / "catalog.json"
        catalog.write_bytes(encode(dict(order=[], overrides={"zfsoft": {"name": "短名"}})))
        self.assertEqual(decode(generate(self.root))["packs"][0]["name"], "短名")
        self.assertEqual(generate(self.root), generate(self.root))
        for invalid in (dict(order=["missing"], overrides={}), dict(order=[], overrides={"zfsoft": {"version": "2"}})):
            catalog.write_bytes(encode(invalid))
            with self.assertRaises(ValueError):
                generate(self.root)

    def test_web_login_approvals_are_independent_of_the_pack(self):
        catalog = self.root / "catalog.json"
        pair = dict(entry="https://portal.example.cn/", target="https://jw.example.cn/jsxsd/")
        config = dict(order=[], overrides={}, webLoginApprovals={"demo": pair})
        catalog.write_bytes(encode(config))
        index = decode(generate(self.root))
        self.assertEqual(pack.affected(load(self.index), index), ["demo"])
        self.assertEqual(index["webLoginApprovals"], {"demo": pair})
        self.assertEqual([item["id"] for item in index["packs"]], ["zfsoft"])

        # 复用完整的网页登录声明，目录审批可先于标准包发布。
        data = load(ROOT / "packs/nuc/standard.json")
        data["id"] = "demo"
        data["webLogin"]["entry"] = pair["entry"]
        data["fields"][1]["default"] = pair["target"]
        path = self.packs / "demo/standard.json"
        path.parent.mkdir()
        path.write_bytes(encode(data))
        self.assertEqual(check_files([path], self.root), ([], []))
        for field, wrong in (("entry", "https://other.example.cn/"), ("target", "https://jw.example.cn/")):
            config["webLoginApprovals"] = {"demo": dict(pair, **{field: wrong})}
            catalog.write_bytes(encode(config))
            self.assertIn("webLogin", "\n".join(check_files([path], self.root)[0]))
        data["webLoginApprovals"] = {"demo": pair}
        path.write_bytes(encode(data))
        for approvals in ({}, {"other": pair}):
            catalog.write_bytes(encode(dict(config, webLoginApprovals=approvals)))
            self.assertIn("webLogin", "\n".join(check_files([path], self.root)[0]))

        for invalid in (
            dict(pair, target="https://jw.other.cn/"), dict(pair, entry="http://portal.example.cn/"),
            dict(pair, entry="https://portal.example.cn:443/"), dict(pair, target=pair["target"] + "../"),
            dict(pair, entry=pair["entry"] + "?x"), dict(pair, extra=True),
            dict(entry="https://a.com.cn/", target="https://b.com.cn/"),
        ):
            catalog.write_bytes(encode(dict(config, webLoginApprovals={"demo": invalid})))
            with self.assertRaisesRegex(ValueError, "webLoginApprovals"):
                generate(self.root)

    def test_new_and_finish_only_touch_requested_pack(self):
        def run(command):
            return pack.run(Namespace(command=command, ids=["sample"], base=None,
                                      write=False, mode="once", auth="cookie"), self.root)
        run("new")
        with self.assertRaises(FileExistsError):
            run("new")
        self.assertTrue(run("check")[0])
        new = self.packs / "sample/standard.json"
        new.write_bytes(encode(dict(self.original, id="sample")))
        self.assertEqual(run("check")[2]["indexChanges"], ["sample"])
        self.assertFalse(run("finish")[0])
        self.assertEqual(self.index.read_bytes(), generate(self.root))
        self.file.write_bytes(encode(dict(self.original, version="9.9.9")))
        with self.assertRaises(ValueError):
            run("finish")
        with self.assertRaises(ValueError):
            replace(self.index, b"changed", b"stale")

    def test_school_contribution_example(self):
        example = ROOT / "examples/demo_school"
        args = Namespace(command="new", ids=[example.name], mode="once", auth="custom",
                         base=None, write=False)
        pack.run(args, self.root)
        shutil.copyfile(example / "standard.json", self.packs / example.name / "standard.json")
        shutil.copytree(example / "cases", self.root / "cases" / example.name)

        args.command = "check"
        errors, _, info = pack.run(args, self.root)
        self.assertEqual(errors, [])
        self.assertEqual(info["cases"], 3)
        self.assertEqual(info["indexChanges"], [example.name])

        args.command = "finish"
        self.assertEqual(pack.run(args, self.root)[0], [])
        self.assertEqual(self.index.read_bytes(), generate(self.root))

    def test_explicit_rebuild_recovers_conflict(self):
        args = Namespace(command="finish", ids=["zfsoft"], base=None, write=False)
        for bad in (b"<<<<<<< HEAD", encode(dict(decode(generate(self.root)), protocol_version=3))):
            self.index.write_bytes(bad)
            with self.assertRaises(ValueError):
                pack.run(args, self.root)
            self.assertEqual(self.index.read_bytes(), bad)
            rebuild = Namespace(command="index", ids=[], base=None, write=True)
            self.assertFalse(pack.run(rebuild, self.root)[0])
            self.assertEqual(self.index.read_bytes(), generate(self.root))

    def test_cases_and_types(self):
        self.assertFalse(same(True, 1))
        case_dir = self.root / "cases/zfsoft"
        case_dir.mkdir(parents=True)
        case = json.loads((ROOT / "cases/_shared/zf-course-weeks.json").read_text())
        case.pop("packs")
        path = case_dir / "zf-course-weeks.json"
        path.write_bytes(encode(case))
        self.assertEqual(run_cases(self.root), ([], {"zfsoft": 1}))
        case["expect"]["items"][0]["day"] = "2"
        path.write_bytes(encode(case))
        self.assertIn("CASE_MISMATCH", run_cases(self.root)[0][0])

    def test_all_skeletons(self):
        for mode in ("once", "weekly", "days"):
            for auth in ("login", "cookie", "custom"):
                data = pack.skeleton("sample", mode, auth)
                self.assertIn("__TODO__", json.dumps(data))
                cap = data["capabilities"][0]
                self.assertEqual("days" in cap, mode == "days")
                self.assertEqual("weeks" in cap["row"], mode == "once")
                self.assertEqual("login" in data, auth == "login")

    def test_extension_contract(self):
        from tools.contracts import extension_specs
        base = dict(load(ROOT / "packs/swu/standard.json"), id="example_u")
        ext = load(ROOT / "examples/example_u/extension.json")
        spec = extension_specs(base, ext)["living"]
        self.assertEqual(["access"], [f["key"] for f in spec["fields"]])
        self.assertNotIn("login", spec)
        target = self.root / "packs/example_u"
        target.mkdir()
        (target / "standard.json").write_bytes(encode(base))
        extra = target / "extension.json"
        extra.write_bytes(encode(ext))
        self.assertEqual([], check_files([extra])[0])
        index = decode(generate(self.root))["packs"]
        item = next(p for p in index if p["id"] == "example_u")
        self.assertEqual("packs/example_u/extension.json", item["extension"]["path"])
        self.assertEqual(["classrooms", "electricity"], item["extension"]["capabilities"])
        with self.assertRaises(ValueError):
            extension_specs(base, dict(ext, capabilities=[dict(ext["capabilities"][0], kind="submit")]))

    def test_web_and_billing_variants(self):
        from tools.contracts import extension_specs
        def build(*ids):
            return dict(id="zfsoft", protocol_version=2, version="1.0.0",
                        capabilities=[dict(id=k, title=k, kind="web", url="https://service.example.invalid") for k in ids])
        for ids in (["water"], ["electricity"], ["utilities"], ["water", "electricity"]):
            extension_specs(self.original, build(*ids))
        extension_specs(self.original, build("classrooms"))
        invalid = build("water")
        invalid["capabilities"][0]["features"] = ["photo"]
        with self.assertRaises(ValueError):
            extension_specs(self.original, invalid)
        for ids in (["utilities", "water"], ["water", "water"], ["grades"], []):
            with self.assertRaises(ValueError):
                extension_specs(self.original, build(*ids))

    def test_extension_file_lifecycle(self):
        args = Namespace(command="extend", ids=["zfsoft"], service="water", base=None, write=False)
        pack.run(args, self.root)
        with self.assertRaises(FileExistsError):
            pack.run(args, self.root)
        self.assertTrue(check_files([self.file])[0])
        extra = self.file.with_name("extension.json")
        extra.write_text(extra.read_text().replace('"url": "__TODO__"', '"url": "https://example.invalid/"').replace('__TODO__', '水费'))
        args.command = "finish"
        self.assertFalse(pack.run(args, self.root)[0])
        self.assertEqual(decode(self.index.read_bytes())["packs"][0]["extension"]["capabilities"], ["water"])

    def test_school_app_launch_has_no_credentials_or_arbitrary_intent(self):
        from tools.contracts import extension_specs
        standard = self.original
        ext = dict(id=standard["id"], protocol_version=2, version="1.0.0",
                   capabilities=[dict(id="classrooms", kind="app", title="教室",
                                      appName="示例校园", packageName="org.example.campus", guide="选择教室")])
        self.assertEqual({}, extension_specs(standard, ext))
        for change in ({"packageName":"intent://example"}, {"extras":{"key":"test"}},
                       {"webTitle": "帮助"}, {"webAlternative": "https://example.invalid/"},
                       {"webTitle": "帮助", "webAlternative":"https://example.invalid/?ticket=sample"}):
            with self.assertRaises(ValueError):
                extension_specs(standard, dict(ext, capabilities=[dict(ext["capabilities"][0], **change)]))
