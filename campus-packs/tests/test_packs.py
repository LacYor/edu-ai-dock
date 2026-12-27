import copy
import json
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
        self.original = load(ROOT / "packs/zfsoft.json")
        self.file = self.packs / "zfsoft.json"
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

    def test_new_and_finish_only_touch_requested_pack(self):
        def run(command):
            return pack.run(Namespace(command=command, ids=["sample"], base=None,
                                      write=False, mode="once", auth="cookie"), self.root)
        run("new")
        with self.assertRaises(FileExistsError):
            run("new")
        self.assertTrue(run("check")[0])
        new = self.packs / "sample.json"
        new.write_bytes(encode(dict(self.original, id="sample")))
        self.assertEqual(run("check")[2]["indexChanges"], ["sample"])
        self.assertFalse(run("finish")[0])
        self.assertEqual(self.index.read_bytes(), generate(self.root))
        self.file.write_bytes(encode(dict(self.original, version="9.9.9")))
        with self.assertRaises(ValueError):
            run("finish")
        with self.assertRaises(ValueError):
            replace(self.index, b"changed", b"stale")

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
