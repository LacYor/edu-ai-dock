#!/usr/bin/env python3
"""Regression checks for the XHSYSU academic-status credits parser.

Uses the repository's expression evaluator mirror and the sanitized fixtures next to
this file. Fixtures contain no student identifiers, cookies, or other credentials.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
CAMPUS_PACKS = HERE.parents[1]
sys.path.insert(0, str(CAMPUS_PACKS))
import campus_expr as ex  # noqa: E402


def load_target():
    pack = json.loads((CAMPUS_PACKS / "packs/xhsysu/standard.json").read_text(encoding="utf-8"))
    cap = next(c for c in pack["capabilities"] if c["id"] == "credits")
    return pack["defs"], cap


DEFS, CREDITS = load_target()


def evaluate(filename):
    body = (HERE / filename).read_text(encoding="utf-8")
    env = {"body": body}
    check = ex.eval_expr(CREDITS["check"], env, DEFS)
    return body, bool(check), ex.eval_expr(CREDITS["rows"], env, DEFS)


def row(title, required, done, group="毕业学分要求"):
    return {"title": title, "required": required, "done": done, "group": group}


# 1. Real page structure, sanitized: 19 structural nodes from the rendered DOM,
# 11 positive-required nodes, and 7 additive frontier rows summing to 153.5.
body, checked, rows = evaluate("real-tree-sanitized.html")
assert checked is True
assert rows == [
    row("思想政治理论课程", "17", "0.0"),
    row("公共基础课程", "27", "0.0"),
    row("计算机课程", "3.5", "0.0"),
    row("专业基础课程", "38.5", "0.0"),
    row("专业必修课程", "37.5", "0.0"),
    row("专业选修课程", "20", "0.0"),
    row("通识教育选修课程", "10", "0.0"),
], rows
assert abs(sum(float(x["required"]) for x in rows) - 153.5) < 1e-9
nodes = ex.eval_expr("parseCreditNodes(body)", {"body": body}, DEFS)
assert len(nodes) == 11
assert nodes[0]["parent"] == "" and nodes[0]["required"] == "153.5"

# 2. Sanitized raw JS-template shape seen by the HTTP client. Covers duplicate
# conditional branches, single-quoted title literal, empty yxxf, reordered attrs,
# and a positive parent whose only child has zero required credits.
body, checked, rows = evaluate("raw-template-sanitized.js")
assert checked is True
assert rows == [
    row("专业必修课程", "30.5", "12.5"),
    row("专业选修课程", "20", "5.0"),
], rows
nodes = ex.eval_expr("parseCreditNodes(body)", {"body": body}, DEFS)
by_id = {n["id"]: n for n in nodes}
assert len(nodes) == 4 and set(by_id) == {"ROOT", "P", "C", "B"}
assert by_id["P"]["parent"] == "ROOT" and by_id["P"]["done"] == ""
assert by_id["C"]["parent"] == "P" and by_id["C"]["title"] == "专业必修课程"

# 3. Synthetic nested DOM: double quotes, reordered attributes, multi-line/extra
# whitespace, entity variants, empty yxxf, and both kinds of positive parents.
body, checked, rows = evaluate("nested-variants.html")
assert checked is True
assert rows == [
    row("公共基础课程", "27", "10.0"),
    row("计算机课程", "23.5", ""),
    row("专业选修课程", "27", "5.0"),
], rows
nodes = ex.eval_expr("parseCreditNodes(body)", {"body": body}, DEFS)
by_id = {n["id"]: n for n in nodes}
assert by_id["rootNode"]["parent"] == ""
assert by_id["nodeA"]["parent"] == "rootNode" and by_id["nodeA"]["done"] == ""
assert by_id["leafA1"]["parent"] == "nodeA"
assert by_id["leafA2"]["parent"] == "nodeA" and by_id["leafA2"]["done"] == ""
assert by_id["nodeB"]["parent"] == "rootNode"

# 4. A page that only contains the old keyword markers must fail the structural
# check rather than silently return an empty list that the client renders as "暂无数据".
_, checked, rows = evaluate("malformed.html")
assert checked is False
print("PASS: 4 XHSYSU credits fixtures")

