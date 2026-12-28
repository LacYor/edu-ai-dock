"""只回放包内已有表达式。与客户端的模拟 HTTP 验收分开。"""
from datetime import date

import campus_expr
from tools.contracts import extension_specs, ID, SERVICES, load, require


def same(actual, expected):
    if type(actual) is not type(expected):
        return False
    if isinstance(expected, dict):
        return expected.keys() <= actual.keys() and all(same(actual[k], v) for k, v in expected.items())
    if isinstance(expected, list):
        return len(actual) == len(expected) and all(same(a, b) for a, b in zip(actual, expected))
    return actual == expected


def service_context_keys(pack, cap):
    """只允许模拟所选认证组和当前查询实际能产生的输出。"""
    keys = {"query"}
    if "pagination" in cap:
        keys.update(("page", "pageSize"))
    login = pack.get("login") or {}
    for steps in (login.get("steps"), pack.get("prepare"), cap.get("prepare")):
        for step in steps or []:
            outputs = step.get("outputs") or {}
            keys.update(outputs if isinstance(outputs, dict) else (name for name, _ in outputs))
    return keys


def query_values(params, query, today):
    require(isinstance(query, dict) and query.keys() <= {p["key"] for p in params}
            and all(isinstance(value, str) for value in query.values()),
            "context.query 只能包含本能力已声明的文本参数")
    values = {}
    for param in params:
        key = param["key"]
        value = query.get(key, param.get("default", "")).strip()
        if param.get("widget") == "date" and not value:
            value = param.get("default", "").strip() or today.isoformat()
        require(value or not param.get("required", True), f"context.query 缺少必填参数 {key}")
        values[key] = value
    return values


def replay(pack, case):
    cap = next((c for c in pack["capabilities"] if c["id"] == case["capability"]), None)
    require(cap, "能力不存在")
    stage = case["stage"]
    require(isinstance(case["input"], dict), "input 必须为对象")
    env = case["input"].copy()
    require("body" in env and env.keys() <= {"body", "httpStatus", "finalUrl"},
            "input 只能包含合成 body、httpStatus、finalUrl")
    context = case.get("context", {})
    require(isinstance(context, dict) and not set(context) & {"row", "cookies", "body", "httpStatus", "finalUrl", *pack.get("defs", {}),
            *(field["key"] for field in pack["fields"])}, "context 不可覆盖响应、凭据或定义")
    if "maxSections" in context:
        require(stage == "rows" and cap["kind"] == "timetable", "maxSections 不在当前作用域")
    env.update(context)
    if cap["id"] in SERVICES:
        require(context.keys() <= service_context_keys(pack, cap),
                "context 只能使用当前认证组和能力的输出、查询参数或分页变量")
        env["query"] = query_values(cap.get("parameters", []), context.get("query", {}), date.today())
    expected = case["expect"]

    def evaluate(expr, scope):
        return campus_expr.eval_expr(expr, scope, pack.get("defs"), set(pack.get("captcha_models", {})))

    if stage == "check":
        require("check" in cap and type(expected) is bool, "check 需要目标表达式与布尔期望")
        require(same(evaluate(cap["check"], env), expected), "check 结果不符")
        return
    require(stage == "rows" and isinstance(expected, dict) and set(expected) == {"count", "items"},
            "rows 期望需提供 count 与 items")
    if cap["id"] in SERVICES and cap.get("check"):
        require(evaluate(cap["check"], env) is True, "拓展响应未通过 check，不能作为正常结果")
    if "days" in cap:
        require(isinstance(env["body"], dict) and all(isinstance(env["body"].get(k, []), list)
                for k in cap["days"]), "days 响应需按天提供数组")
        rows = [(i, r) for i, k in enumerate(cap["days"], 1) for r in env["body"].get(k, [])]
    else:
        raw = evaluate(cap["rows"], env)
        if raw is None and env["body"] is None and cap["kind"] == "timetable" and not cap.get("once"):
            raw = []
        require(isinstance(raw, list), "rows 未返回数组")
        rows = [(None, r) for r in raw]
    require(type(expected["count"]) is int and isinstance(expected["items"], list)
            and len(rows) == expected["count"] == len(expected["items"]), "行数不符")
    for index, ((day, row), want) in enumerate(zip(rows, expected["items"])):
        scope = dict(env, row=row)
        if cap.get("once"):
            scope.pop("week", None)
        if cap["kind"] == "timetable":
            actual = {k: evaluate(v, scope) for k, v in cap["row"].items()}
            if day:
                actual["day"] = day
        else:
            fields = {}
            for c in cap["columns"]:
                value = campus_expr.to_text(evaluate(c["expr"], scope)).strip()
                if c.get("key") and value:
                    fields[c["key"]] = value
            actual = {"title": campus_expr.to_text(evaluate(cap["rowTitle"], scope)).strip(), "fields": fields}
        require(isinstance(want, dict) and want and same(actual, want), f"items[{index}] 字段或类型不符")


def run_cases(root, selected=None):
    errors, counts = [], {}
    for path in sorted((root / "cases").glob("*/*.json")):
        try:
            case = load(path)
            owner = path.parent.name
            require(type(case["format"]) is int and case["format"] == 1 and case["id"] == path.stem,
                    "样例版本或文件名不符")
            require(owner == "_shared" or "packs" not in case, "仅共享样例可指定 packs")
            targets = case["packs"] if owner == "_shared" else [owner]
            require(isinstance(targets, list) and len(set(targets)) == len(targets) > 0, "样例目标错误")
            for pid in targets:
                require(ID.fullmatch(pid), "无效包 id")
                if selected is not None and pid not in selected:
                    continue
                try:
                    folder = root / "packs" / pid
                    spec = load(folder / "standard.json")
                    if case.get("package", "standard") == "extension":
                        specs = extension_specs(spec, load(folder / "extension.json"))
                        spec = next((group for group in specs.values()
                                     if any(c["id"] == case["capability"] for c in group["capabilities"])), None)
                        require(spec, "找不到对应的拓展直查能力")
                    else:
                        require(case.get("package", "standard") == "standard", "无效样例目标")
                    replay(spec, case)
                    counts[pid] = counts.get(pid, 0) + 1
                except Exception as exc:
                    detail = str(exc) if type(exc) is ValueError else type(exc).__name__
                    errors.append(f"CASE_MISMATCH {pid} {path.name} {detail}")
        except (TypeError, KeyError, OSError, ValueError, RecursionError) as exc:
            errors.append(f"CASE_INVALID {path.name} {exc}")
    return errors, counts
