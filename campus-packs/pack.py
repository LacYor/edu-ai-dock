#!/usr/bin/env python3
"""校园功能包日常入口，所有操作均离线执行。"""
import argparse
import json
import subprocess
import sys

from tools.contracts import (SERVICES, standards, ID, ROOT, VERSION, decode, encode, extension_specs,
                             generate, load, replace, require)
from validate_pack import check_files
from tools.cases import run_cases


def skeleton(pid, mode, auth):
    todo = "__TODO__"
    fields = []
    if auth == "login":
        fields.extend([dict(key="username", label="学号"), dict(key="password", label="密码", kind="secret")])
    if auth == "cookie":
        fields.append(dict(key="cookie", label="Cookie", kind="secret"))
    fields.append(dict(key="baseUrl", label="教务地址", kind="url", default=todo))
    pack = dict(protocol_version=2, id=pid, name=todo, description=todo, version="1.0.0",
                maintainer=todo, category="school", fields=fields)
    request = {"url": todo}
    if auth == "cookie":
        request["headers"] = {"Cookie": "cookie"}
        pack["prepare"] = [{"request": dict(request, acceptHttpError=True), "check": todo,
                            "error": "请重新登录并导入 Cookie"}]
    elif auth == "login":
        pack["login"] = {"attempts": 1, "steps": [{"request": {"url": todo}}], "success": todo, "stop": todo}
    cap = dict(id="timetable", kind="timetable", title="学期课表", action="同步课表", request=request,
               once=mode == "once", probe=False, check=todo, term=todo, maxSections=todo)
    row = dict(name=todo, code="''", sections=todo)
    if mode != "once":
        cap["totalWeeks"] = todo
    if mode == "days":
        cap["days"] = [todo]
    else:
        cap["rows"] = todo
        row["day"] = todo
    if mode == "once":
        row["weeks"] = todo
    cap["row"] = row
    pack["capabilities"] = [cap]
    return pack


def affected(old, new):
    def entries(doc):
        data = {item["id"]: item for item in doc["packs"]}
        require(len(data) == len(doc["packs"]), "旧索引有重复项，请复核")
        return data
    a, b = entries(old), entries(new)
    changed = {k for k in a.keys() | b.keys() if a.get(k) != b.get(k)}
    before, after = old.get("webLoginApprovals", {}), new.get("webLoginApprovals", {})
    require(isinstance(before, dict), "旧索引 webLoginApprovals 结构错误")
    changed.update(k for k in before.keys() | after.keys() if before.get(k) != after.get(k))
    return sorted(changed)


def check_versions(root, base, files):
    require(not base.startswith("-"), "无效基线")
    def git(*args):
        return subprocess.check_output(["git", *args], cwd=root, stderr=subprocess.DEVNULL)
    ref = git("rev-parse", "--verify", base + "^{commit}").decode().strip()
    previous = git("ls-tree", "-r", "--name-only", ref + ":campus-packs/packs").decode().splitlines()
    by_name = {p.relative_to(root / "packs").as_posix(): p for p in files}
    errors = []
    for name in previous:
        if not name.endswith(".json"):
            continue
        current = name if "/" in name else name[:-5] + "/standard.json"
        if current not in by_name:
            errors.append(f"REMOVED {name} 下架需单独审核")
            continue
        path = by_name[current]
        old = git("show", ref + ":campus-packs/packs/" + name)
        if old != path.read_bytes():
            version = decode(old)["version"]
            now = load(path)["version"]
            if not VERSION.fullmatch(now) or tuple(map(int, now.split("."))) <= tuple(map(int, version.split("."))):
                errors.append(f"VERSION {name} 包内容变化请递增版本")
    return errors


def run(args, root=ROOT):
    errors, warnings, info = [], [], {}
    target = root / "index.json"
    ids = set(args.ids)
    require(all(ID.fullmatch(i) for i in ids), "无效包 id")
    if args.command == "extend":
        pid, = ids
        folder = root / "packs" / pid
        require((folder / "standard.json").is_file(), "请先创建标准包")
        path = folder / "extension.json"
        with path.open("xb") as out:
            out.write(encode(dict(protocol_version=2, id=pid, version="1.0.0",
                                  capabilities=[dict(id=args.service, kind="web", title="__TODO__", url="__TODO__")])))
        return [], [], {"created": str(path)}
    if args.command == "new":
        pid, = ids
        path = root / "packs" / pid / "standard.json"
        path.parent.mkdir(exist_ok=True)
        with path.open("xb") as out:
            out.write(encode(skeleton(pid, args.mode, args.auth)))
        return [], [], {"created": str(path), "next": "按实测填写所有 __TODO__，再执行 check"}
    if args.command == "inspect":
        pid, = ids
        path = root / "packs" / pid / "standard.json"
        pack = load(path)
        extra = path.with_name("extension.json")
        ext = {}
        profiles = {}
        if extra.is_file():
            ext = load(extra)
            for name, spec in extension_specs(pack, ext).items():
                profiles[name] = dict(mode=ext["authProfiles"][name]["mode"],
                                      capabilities=[c["id"] for c in spec["capabilities"]])
        return [], [], dict(id=pid, version=pack["version"], bytes=path.stat().st_size,
                            fields=[f["key"] for f in pack["fields"]], defs=list(pack.get("defs", {})),
                            capabilities=[c["id"] for c in pack["capabilities"]],
                            models=list(pack.get("captcha_models", {})),
                            extension=[c["id"] for c in ext.get("capabilities", [])],
                            authProfiles=profiles)
    full = args.command != "check" or not ids
    files = standards(root)
    paths = files if full else [root / "packs" / pid / "standard.json" for pid in sorted(ids)]
    require(ids <= {p.parent.name for p in files} and paths, "包不存在")
    old = target.read_bytes() if target.exists() else None
    sources = files + sorted((root / "packs").glob("*/extension.json"))
    snapshot = {p: p.read_bytes() for p in [*sources, root / "catalog.json"]} if full else {}
    errors, warnings = check_files(paths, root)
    case_errors, counts = run_cases(root, None if full else ids)
    errors.extend(case_errors)
    info.update(packCount=len(paths), cases=sum(counts.values()), covered=len(counts))
    if errors:
        return errors, warnings, info
    if args.base:
        require(full, "--base 需要 --all")
        errors.extend(check_versions(root, args.base, sources))
    raw = generate(root)
    new_doc = decode(raw)
    try:
        old_doc = decode(old) if old is not None else {"protocol_version": 2, "packs": []}
        changes = affected(old_doc, new_doc)
    except (ValueError, TypeError, KeyError):
        require(args.command == "index" and args.write, "旧索引有误，请复核源文件后执行 index --write")
        changes = [p.parent.name for p in files]
        warnings.append("旧索引无法比较，已使用包和 catalog.json 完整重建")
    info["indexChanges"] = changes
    if old != raw:
        if args.command == "finish" or args.write:
            if args.command == "finish":
                require(set(changes) <= ids, "索引有其他包的变化，请先复核")
                def unrelated(doc):
                    return dict(doc, packs=[item for item in doc["packs"] if item["id"] not in ids])
                require(unrelated(old_doc) == unrelated(new_doc), "索引顺序或元数据变化，请复核后执行 index --write")
            require(all(p.read_bytes() == data for p, data in snapshot.items()) and
                    sources == standards(root) + sorted((root / "packs").glob("*/extension.json")), "检查期间文件发生变化")
            if not errors:
                replace(target, raw, old)
                info["written"] = "index.json"
        elif full:
            errors.append("INDEX_DRIFT 请执行 finish <id> 或 index --write")
    return errors, warnings, info


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.set_defaults(base=None, write=False, ids=[])
    sub = parser.add_subparsers(dest="command", required=True)
    for cmd in ("new", "extend", "check", "finish", "inspect", "index"):
        p = sub.add_parser(cmd)
        p.add_argument("--json", action="store_true")
        if cmd == "index":
            mode = p.add_mutually_exclusive_group(required=True)
            mode.add_argument("--check", action="store_true")
            mode.add_argument("--write", action="store_true")
        elif cmd == "check":
            p.add_argument("ids", nargs="*")
            p.add_argument("--all", action="store_true")
            p.add_argument("--base")
        else:
            p.add_argument("ids", nargs="+" if cmd == "finish" else 1)
        if cmd == "extend":
            p.add_argument("--service", required=True, choices=sorted(SERVICES))
        if cmd == "new":
            p.add_argument("--mode", choices=("once", "weekly", "days"), required=True)
            p.add_argument("--auth", choices=("login", "cookie", "custom"), required=True)
    args = parser.parse_args()
    if args.command == "check" and bool(args.ids) == args.all:
        parser.error("请指定包 id 或 --all")
    try:
        errors, warnings, info = run(args)
        status = int(bool(errors))
    except (OSError, subprocess.CalledProcessError, ValueError, KeyError, TypeError, AttributeError, RecursionError) as exc:
        errors, warnings, info = [str(exc)], [], {}
        status = 2 if isinstance(exc, (OSError, subprocess.CalledProcessError)) else 1
    if args.json:
        print(json.dumps(dict(errors=errors, warnings=warnings, **info), ensure_ascii=False))
    else:
        for level, messages in (("WARN", warnings), ("ERROR", errors)):
            for msg in messages:
                print(level, msg)
        print("通过" if not status else "失败", json.dumps(info, ensure_ascii=False))
    return status


if __name__ == "__main__":
    sys.exit(main())
