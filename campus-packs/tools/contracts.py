"""校园包作者工具共用的文件、版本和目录契约。"""
import json
import math
import os
import re
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
LIMIT = 1_048_576
ID = re.compile(r"[a-z0-9][a-z0-9_-]{0,63}")
VERSION = re.compile(r"(?:0|[1-9][0-9]{0,8})(?:\.(?:0|[1-9][0-9]{0,8})){2}")
COMMON = {"id", "kind", "title", "action", "request", "check", "message", "error", "rows"}
CAP_KEYS = {
    "timetable": COMMON | {"once", "probe", "mergeAdjacent", "totalWeeks", "weekNumber",
                           "term", "maxSections", "startDate", "timeSlots", "days", "row", "fallback"},
    "records": COMMON | {"columns", "pagination", "rowTitle", "prepare"},
}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def object_pairs(pairs):
    obj = {}
    for key, value in pairs:
        require(key not in obj, f"FILE_DUPLICATE_KEY 重复键 {key}")
        obj[key] = value
    return obj


def invalid_number(_):
    raise ValueError("禁止非有限数值")


def finite_number(raw):
    value = float(raw)
    require(math.isfinite(value), "禁止非有限数值")
    return value


def decode(raw):
    return json.loads(raw, object_pairs_hook=object_pairs, parse_constant=invalid_number, parse_float=finite_number)


def load(path):
    require(not path.is_symlink(), f"{path.name} 不允许符号链接")
    raw = path.read_bytes()
    require(len(raw) <= LIMIT, f"{path.name} 超过 1 MiB")
    require(b"__TODO__" not in raw, f"{path.name} 含未完成标记 __TODO__")
    return decode(raw.decode("utf-8"))


def encode(value):
    return (json.dumps(value, ensure_ascii=False, indent=2, allow_nan=False) + "\n").encode()


def replace(path, raw, expected):
    require(len(raw) <= LIMIT, "生成文件超过 1 MiB")
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as tmp:
        stage = Path(tmp.name)
        tmp.write(raw)
    try:
        require((path.read_bytes() if path.exists() else None) == expected, "文件已变化，请重新检查")
        stage.chmod(0o644)
        os.replace(stage, path)
    finally:
        stage.unlink(missing_ok=True)


def display(value):
    if isinstance(value, dict):
        return bool(value) and all(k.strip() and isinstance(v, str) and v.strip() for k, v in value.items())
    return isinstance(value, str) and bool(value.strip())


def summary(pack, overrides):
    keys = ("id", "name", "description", "version", "maintainer", "category")
    item = {k: pack[k] for k in keys}
    require(isinstance(overrides, dict) and overrides.keys() <= {"name", "description"}
            and all(map(display, overrides.values())), "覆盖仅允许非空名称、简介")
    item.update(overrides)
    require(display(item["name"]) and display(item["description"]), "INDEX_TEXT 展示文案无效")
    require(item["category"] in ("school", "tool") and VERSION.fullmatch(item["version"]), "分类或版本号非法")
    item["capabilities"] = [
        {"id": c["id"], "title": c.get("title", c.get("action", c["id"]))}
        for c in pack["capabilities"]
    ]
    require(all(display(c["title"]) for c in item["capabilities"]), "能力标题无效")
    item["path"] = "packs/" + item["id"] + ".json"
    return item


def generate(root=ROOT):
    config = load(root / "catalog.json")
    require(isinstance(config, dict) and set(config) == {"order", "overrides"}, "catalog.json 结构错误")
    order, overrides = config["order"], config["overrides"]
    require(isinstance(order, list) and isinstance(overrides, dict), "catalog.json 类型错误")
    items = {}
    for file in sorted((root / "packs").glob("*.json")):
        try:
            pack = load(file)
            pid = file.stem
            require(ID.fullmatch(pid) and pid == pack["id"], "包 id 与文件名不符")
            require(type(pack["protocol_version"]) is int and pack["protocol_version"] == 2, "协议必须为 2")
            items[pid] = summary(pack, overrides.get(pid, {}))
        except (KeyError, TypeError, ValueError, OSError) as exc:
            raise ValueError(f"{file.name} 无法生成摘要：{exc}") from exc
    require(items and len(set(order)) == len(order) and set(order) | set(overrides) <= items.keys(),
            "目录为空或 catalog.json 中有重复、已删除的包")
    positions = {pid: i for i, pid in enumerate(order)}
    ids = sorted(items, key=lambda k: (items[k]["category"] != "tool", positions.get(k, len(order)), k))
    result = encode({"protocol_version": 2, "packs": [items[k] for k in ids]})
    require(len(result) <= LIMIT, "索引超过 1 MiB")
    return result
