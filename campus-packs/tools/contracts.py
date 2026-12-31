"""校园包作者工具共用的文件、版本和目录契约。"""
import json
import math
import os
import re
import tempfile
from datetime import date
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
SERVICES = {"classrooms", "water", "electricity", "utilities"}
DNS_LABEL = r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?"
CN_DIRECTORY = re.compile(rf"https://{DNS_LABEL}\.({DNS_LABEL}\.cn)/(?:[a-zA-Z0-9_-]+/)*")
# 离线工具只需 PSL 的二级 .cn 规则，客户端另用构建 JDK 的完整 PSL 复核。
CN_SUFFIXES = set("""
ac ah bj canva-apps com cq edu fj gd gov gs gx gz ha hb he hi hk hl hn jl js jx ln mil mo
myqnapcloud net nm nx org qh sc sd sh sn sx tj tw xj xn--55qx5d xn--io0a7i xn--od0alg xz yn zj
""".split())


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
    require(not SERVICES.intersection(c["id"] for c in item["capabilities"]),
            "拓展服务只能在 extension.json 声明")
    require(all(display(c["title"]) for c in item["capabilities"]), "能力标题无效")
    item["path"] = "packs/" + item["id"] + "/standard.json"
    return item


def web_login_approvals(config):
    approvals = config.get("webLoginApprovals", {})
    require(isinstance(approvals, dict), "webLoginApprovals 应按包 id 登记")
    for pid, pair in approvals.items():
        require(ID.fullmatch(pid) and isinstance(pair, dict) and set(pair) == {"entry", "target"}
                and all(isinstance(v, str) for v in pair.values()), "webLoginApprovals 需要包 id、entry 和 target")
        entry = CN_DIRECTORY.fullmatch(pair["entry"])
        target = CN_DIRECTORY.fullmatch(pair["target"])
        require(entry and target and entry[1] == target[1] and entry[1].split(".")[0] not in CN_SUFFIXES,
                f"webLoginApprovals.{pid} 必须为同校独立 .cn 域下的 HTTPS 目录")
    return approvals


def generate(root=ROOT):
    config = load(root / "catalog.json")
    require(isinstance(config, dict) and set(config) - {"webLoginApprovals"} == {"order", "overrides"},
            "catalog.json 结构错误")
    approvals = web_login_approvals(config)
    order, overrides = config["order"], config["overrides"]
    require(isinstance(order, list) and isinstance(overrides, dict), "catalog.json 类型错误")
    items = {}
    for file in standards(root):
        try:
            pack = load(file)
            pid = file.parent.name
            require(ID.fullmatch(pid) and pid == pack["id"], "包 id 与文件名不符")
            require(type(pack["protocol_version"]) is int and pack["protocol_version"] == 2, "协议必须为 2")
            items[pid] = summary(pack, overrides.get(pid, {}))
            extra = file.with_name("extension.json")
            if extra.exists():
                ext = load(extra)
                extension_specs(pack, ext)
                items[pid]["extension"] = dict(version=ext["version"], path=f"packs/{pid}/extension.json",
                    capabilities=[c["id"] for c in ext["capabilities"]])
        except (KeyError, TypeError, ValueError, OSError, AttributeError) as exc:
            raise ValueError(f"{file.name} 无法生成摘要：{exc}") from exc
    require(items and len(set(order)) == len(order) and set(order) | set(overrides) <= items.keys(),
            "目录为空或 catalog.json 中有重复、已删除的包")
    positions = {pid: i for i, pid in enumerate(order)}
    ids = sorted(items, key=lambda k: (items[k]["category"] != "tool", positions.get(k, len(order)), k))
    index = {"protocol_version": 2, "packs": [items[k] for k in ids]}
    if approvals:
        index["webLoginApprovals"] = approvals
    result = encode(index)
    require(len(result) <= LIMIT, "索引超过 1 MiB")
    return result


def standards(root):
    folder = root / "packs"
    files = []
    for item in sorted(folder.iterdir()):
        if item.name.startswith("."):
            continue
        require(item.is_dir() and not item.is_symlink() and ID.fullmatch(item.name),
                f"非法包目录 {item.name}")
        require((item / "standard.json").is_file(), f"{item.name} 缺少 standard.json")
        require(all(p.name in ("standard.json", "extension.json") for p in item.glob("*.json")),
                f"{item.name} 存在未识别的包文件")
        files.append(item / "standard.json")
    return files


def has_auth_check(spec):
    login = spec.get("login")
    if isinstance(login, dict) and isinstance(login.get("success"), str) and login["success"].strip():
        return True
    steps = spec.get("prepare")
    return isinstance(steps, list) and any(
        isinstance(step, dict) and isinstance(step.get("check"), str) and step["check"].strip()
        for step in steps)


def profile_spec(base, profile, records, version):
    """只构造一组身份的环境，不合并其他组的字段、定义或步骤。"""
    auth_keys = {"login", "prepare", "defs", "captcha_models"}
    require(profile.keys() <= auth_keys | {"mode", "label", "fields"},
            "认证配置字段非法")
    require(profile.get("mode") in ("standard", "independent"), "mode 必须为 standard 或 independent")
    require("label" not in profile or display(profile["label"]), "认证配置标题无效")
    fields = profile.get("fields", [])
    require(isinstance(fields, list) and all(isinstance(f, dict) and isinstance(f.get("key"), str)
                                             and display(f.get("label")) for f in fields),
            "拓展字段需要 key 和标签")
    keys = {f["key"] for f in fields}
    require(len(keys) == len(fields) and "query" not in keys, "拓展字段重复或占用保留名")
    if profile["mode"] == "standard":
        require(not keys & {f["key"] for f in base["fields"]}, "共享字段与标准字段同名")
        require(not profile.keys() & auth_keys, "共享模式复用标准认证和定义")
        spec = dict(base, fields=base["fields"] + fields)
    else:
        spec = {k: base[k] for k in ("protocol_version", "id", "name", "description", "category", "maintainer")}
        spec.update({k: profile[k] for k in profile.keys() & auth_keys})
        spec["fields"] = fields
    if fields:
        require(not keys & set(spec.get("defs") or {}), "拓展字段不能覆盖定义")
        require(has_auth_check(spec), "有拓展字段时需要 login.success 或带 check 的认证组 prepare")
    spec.update(version=version, capabilities=records)
    return spec


PARAM_KEYS = {"key", "label", "default", "required", "widget", "options", "min", "max", "optionsSource"}
SOURCE_KEYS = {"method", "url", "contentType", "vars", "body", "headers", "raw", "charset",
               "binary", "manualRedirect", "acceptHttpError", "dependsOn", "check", "rows", "value", "label"}


def option_dependencies(param):
    options = param.get("options", [])
    require(isinstance(options, list), "查询参数选项必须为数组")
    dependencies = set()
    values = set()
    for option in options:
        require(isinstance(option, dict) and option.keys() <= {"value", "label", "when"}
                and isinstance(option.get("value"), str) and display(option.get("label")), "查询参数选项非法")
        value = option["value"].strip()
        require(value not in values, "查询参数选项重复")
        values.add(value)
        cond = option.get("when", {})
        require(isinstance(cond, dict) and all(isinstance(v, str) for v in cond.values()), "选项条件非法")
        dependencies.update(cond)

    if "optionsSource" not in param:
        require(options, "查询参数需要可选项")
        return dependencies
    source = param["optionsSource"]
    require(isinstance(source, dict) and source.keys() <= SOURCE_KEYS, "动态选项字段非法")
    require(str(source.get("method", "GET")).upper() == "GET" and source.get("binary", False) is False,
            "动态选项只支持只读 GET")
    for field in {"url", "rows"} | ({"value", "label", "check"} & source.keys()):
        require(isinstance(source.get(field), str) and source[field].strip(), f"动态选项缺少表达式 {field}")
    deps = source.get("dependsOn", [])
    require(isinstance(deps, list) and all(isinstance(k, str) for k in deps)
            and len(set(deps)) == len(deps), "动态选项依赖非法")
    return dependencies.union(deps)


def check_parameters(params, has_slots):
    require(isinstance(params, list) and len(params) <= 12, "查询参数必须为数组且最多 12 项")
    graph = {}
    for param in params:
        require(isinstance(param, dict) and param.keys() <= PARAM_KEYS and display(param.get("label"))
                and isinstance(param.get("default", ""), str) and isinstance(param.get("required", True), bool),
                "参数声明非法")
        key = param.get("key")
        require(isinstance(key, str) and re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]{0,31}", key)
                and key != "query" and key not in graph, "查询参数名非法或重复")
        widget = param.get("widget", "text")
        require(widget in ("text", "dropdown", "dialog", "range", "time", "date"), "查询参数控件非法")
        require(widget != "time" or has_slots, "时间筛选需要共享标准包 timeSlots")
        if widget == "range":
            lo, hi = param.get("min"), param.get("max")
            require(type(lo) is int and type(hi) is int and -2**31 <= lo <= hi < 2**31 and hi - lo <= 200,
                    "查询参数范围非法")
        else:
            require("min" not in param and "max" not in param, "查询参数不支持范围")
        default = param.get("default", "").strip()
        if default and widget in ("range", "time"):
            bounds = (1, 30) if widget == "time" else (param["min"], param["max"])
            match = re.fullmatch(r"(-?[0-9]+)-(-?[0-9]+)", default)
            require(match and bounds[0] <= int(match[1]) <= int(match[2]) <= bounds[1],
                    f"{key} 默认值应为控件范围内的开始-结束")
        if default and widget == "date":
            require(re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", default), f"{key} 默认日期应为 YYYY-MM-DD")
            date.fromisoformat(default)
        if widget in ("dropdown", "dialog"):
            graph[key] = option_dependencies(param)
        else:
            require("options" not in param and "optionsSource" not in param, "查询参数不支持选项")
            graph[key] = set()

    resolved = set()
    while graph:
        ready = {key for key, deps in graph.items() if deps <= resolved}
        require(ready, "查询参数依赖不存在或循环引用：" + ", ".join(graph))
        resolved.update(ready)
        for key in ready:
            del graph[key]


def extension_specs(base, ext):
    """按 authProfiles 的组名返回有效环境。网页、应用入口不加载任何身份。"""
    require(isinstance(ext, dict) and ext.keys() <= {
        "id", "protocol_version", "version", "authProfiles", "capabilities"},
        "拓展包顶层字段非法，请将认证声明放入 authProfiles")
    require(ext.get("id") == base["id"] and type(ext.get("protocol_version")) is int and
            ext["protocol_version"] == 2 and isinstance(ext.get("version"), str) and
            VERSION.fullmatch(ext["version"]), "拓展包标识或版本错误")
    profiles = ext.get("authProfiles", {})
    require(isinstance(profiles, dict) and all(ID.fullmatch(name) for name in profiles),
            "authProfiles 必须是以合法 id 为键的对象")
    for name, profile in profiles.items():
        require(isinstance(profile, dict), f"authProfiles.{name} 必须是对象")
    caps = ext.get("capabilities")
    require(isinstance(caps, list) and caps and all(
        isinstance(c, dict) and isinstance(c.get("id"), str) for c in caps), "拓展包需要带 id 的能力")
    ids = [c["id"] for c in caps]
    require(not set(ids) & {c["id"] for c in base["capabilities"]}, "拓展能力与标准包重复")
    require(len(set(ids)) == len(ids) and set(ids) <= SERVICES, "拓展能力重复或未登记")
    require("utilities" not in ids or not {"water", "electricity"} & set(ids), "合账与分账不能同时声明")
    groups = {name: [] for name in profiles}
    for cap in caps:
        require(display(cap["title"]), "需要能力标题")
        if cap["kind"] == "app":
            require(cap.keys() <= {"id", "kind", "title", "appName", "packageName", "guide",
                                   "webAlternative", "webTitle"}, "应用入口不接受自定义意图、参数或凭据")
            require(display(cap["appName"]) and display(cap["guide"]) and
                    re.fullmatch(r"[a-zA-Z][a-zA-Z0-9_]*(?:\.[a-zA-Z][a-zA-Z0-9_]*)+", cap["packageName"]),
                    "应用入口需提供名称、操作说明及合法 Android 包名")
            if "webAlternative" in cap or "webTitle" in cap:
                require(display(cap.get("webTitle", "")) and isinstance(cap.get("webAlternative"), str) and re.fullmatch(
                    r"https://[A-Za-z0-9.-]+(?:/[^?#\s\\]*)?", cap["webAlternative"]), "备用网页需提供标题与固定 HTTPS 地址")
        elif cap["kind"] == "web":
            require(cap.keys() <= {"id", "kind", "title", "url"} and
                    re.fullmatch(r"https://[A-Za-z0-9.-]+(?::[0-9]{1,5})?(?:[/?#][^\s\\]*)?", cap["url"]),
                    "网页入口只支持固定 HTTPS 学校网址")
        else:
            require(cap["kind"] == "records", "拓展只支持 records、web 或 app")
            name = cap.get("auth")
            require(isinstance(name, str) and name in profiles,
                    f"{cap['id']}.auth 必须引用已声明的认证组")
            has_slots = profiles[name].get("mode") == "standard" and any(
                c.get("timeSlots") for c in base["capabilities"] if c["kind"] == "timetable")
            check_parameters(cap.get("parameters", []), has_slots)
            groups[name].append({k: v for k, v in cap.items() if k != "auth"})
    specs = {}
    for name, records in groups.items():
        require(records, f"authProfiles.{name} 未被任何直查能力使用")
        try:
            specs[name] = profile_spec(base, profiles[name], records, ext["version"])
        except ValueError as exc:
            raise ValueError(f"authProfiles.{name} {exc}") from exc
    return specs
