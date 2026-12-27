"""只回放包内已有表达式。与客户端的模拟 HTTP 验收分开。"""
import campus_expr
from tools.contracts import ID, load, require


def same(actual, expected):
    if type(actual) is not type(expected):
        return False
    if isinstance(expected, dict):
        return expected.keys() <= actual.keys() and all(same(actual[k], v) for k, v in expected.items())
    if isinstance(expected, list):
        return len(actual) == len(expected) and all(same(a, b) for a, b in zip(actual, expected))
    return actual == expected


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
    expected = case["expect"]

    def evaluate(expr, scope):
        return campus_expr.eval_expr(expr, scope, pack.get("defs"), set(pack.get("captcha_models", {})))

    if stage == "check":
        require("check" in cap and type(expected) is bool, "check 需要目标表达式与布尔期望")
        require(same(evaluate(cap["check"], env), expected), "check 结果不符")
        return
    require(stage == "rows" and isinstance(expected, dict) and set(expected) == {"count", "items"},
            "rows 期望需提供 count 与 items")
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
                    replay(load(root / "packs" / (pid + ".json")), case)
                    counts[pid] = counts.get(pid, 0) + 1
                except Exception as exc:
                    detail = str(exc) if type(exc) is ValueError else type(exc).__name__
                    errors.append(f"CASE_MISMATCH {pid} {path.name} {detail}")
        except (TypeError, KeyError, OSError, ValueError, RecursionError) as exc:
            errors.append(f"CASE_INVALID {path.name} {exc}")
    return errors, counts
