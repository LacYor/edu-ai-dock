#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
campus_expr.py — 校园功能包表达式引擎的 Python 忠实镜像。

只在跨仓维护引擎时同步 Kotlin 内置函数和共用样例。适配学校时禁止改动镜像。

用法：
    from campus_expr import eval_expr
    eval_expr("weekRanges('1-8,10')", env={}, defs={})
命令行：
    python3 campus_expr.py "1 + 2 * 3"
    python3 campus_expr.py "pick(row, ['weeks'])" --env '{"row": {"weeks": [1, 2]}}'
    python3 campus_expr.py "x + y" --env '{"x": 1, "y": 2}' --defs '{"z": "'1'"}'

eval_expr 可选传入 captcha_models（已声明模型名集合），用于按引擎规则校验 captcha() 模型是否声明。
"""
import base64 as _b64
import hashlib
import json
import math
import random as _random
import re
import sys
from datetime import date, timedelta

MAX_STEPS = 1_000_000
MAX_DEPTH = 120
MAX_LIST_SIZE = 4_096
_MASK64 = (1 << 64) - 1
_LONG_MIN = -(1 << 63)
_LONG_MAX = (1 << 63) - 1


class ExprError(Exception):
    pass


# ── 公共辅助（对齐 CampusExpr.kt 顶层函数）──

def _i64(v):
    v &= _MASK64
    return v - (1 << 64) if v >= (1 << 63) else v


def _trunc_div(a, b):
    if b == 0:
        raise ExprError("除数不能为 0")
    q = abs(a) // abs(b)
    return -q if (a < 0) != (b < 0) else q


def _trunc_mod(a, b):
    if b == 0:
        raise ExprError("除数不能为 0")
    return a - _trunc_div(a, b) * b


def _double_to_long(value):
    # 对齐 JVM Double.toLong()：NaN -> 0，越界向 Long.MIN/MAX 饱和。
    if math.isnan(value):
        return 0
    if value >= 9223372036854775808.0:
        return _LONG_MAX
    if value <= -9223372036854775808.0:
        return _LONG_MIN
    return int(value)


def to_text(value):
    if value is None:
        return ""
    if isinstance(value, str):
        return value
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, int):
        return str(value)
    if isinstance(value, float):
        if math.isnan(value):
            return "NaN"
        if math.isinf(value):
            return "Infinity" if value > 0 else "-Infinity"
        l = _double_to_long(value)
        return str(l) if value == float(l) else str(value)
    if isinstance(value, list):
        return "[" + ", ".join(to_text(x) for x in value) + "]"
    if isinstance(value, dict):
        return "{" + ", ".join(f"{k}={to_text(v)}" for k, v in value.items()) + "}"
    if isinstance(value, (bytes, bytearray)):
        return "[B@" + str(id(value))
    return str(value)


def to_long(value):
    if isinstance(value, bool):
        raise ExprError(f"无法转为整数：{value}")
    if isinstance(value, int):
        return value
    if isinstance(value, float):
        l = _double_to_long(value)
        if math.isnan(value) or value != float(l):
            raise ExprError(f"需要整数，得到 {value}")
        return l
    if isinstance(value, str):
        s = value.strip()
        if re.fullmatch(r"[+-]?\d+", s):
            n = int(s)
            if _LONG_MIN <= n <= _LONG_MAX:
                return n
        raise ExprError(f"无法转为整数：{value}")
    raise ExprError(f"无法转为整数：{value}")


def _to_bytes(value):
    if isinstance(value, (bytes, bytearray)):
        return bytes(value)
    return to_text(value).encode("utf-8")


def truthy(value):
    if value is None:
        return False
    if isinstance(value, bool):
        return value
    if isinstance(value, (int, float)):
        return value != 0
    if isinstance(value, (str, list, dict)):
        return len(value) > 0
    return True


def _equals(a, b):
    # 对齐 Kotlin equalsValue：bool 与 number 不相等；number 间按 double 比；结构递归。
    if a is None or b is None:
        return a is b
    if isinstance(a, bool) or isinstance(b, bool):
        return isinstance(a, bool) and isinstance(b, bool) and a == b
    if isinstance(a, (int, float)) and isinstance(b, (int, float)):
        try:
            return float(a) == float(b)
        except OverflowError:
            return a == b
    if isinstance(a, str) and isinstance(b, str):
        return a == b
    if isinstance(a, list) and isinstance(b, list):
        return len(a) == len(b) and all(_equals(x, y) for x, y in zip(a, b))
    if isinstance(a, dict) and isinstance(b, dict):
        return a.keys() == b.keys() and all(_equals(a[k], b[k]) for k in a)
    return False


# ── Kotlin/JVM 字符串按 UTF-16 code unit 索引（仅非 BMP 字符需要特殊处理）──
_ASTRAL_RE = re.compile("[\U00010000-\U0010FFFF]")


def _has_astral(s):
    return bool(_ASTRAL_RE.search(s))


def _utf16_units(s):
    b = s.encode("utf-16-le", "surrogatepass")
    return [b[i] | (b[i + 1] << 8) for i in range(0, len(b), 2)]


def _from_utf16_units(units):
    b = bytearray()
    for u in units:
        b.append(u & 0xFF)
        b.append((u >> 8) & 0xFF)
    return bytes(b).decode("utf-16-le", "surrogatepass")


def _u16_len(s):
    return len(_utf16_units(s)) if _has_astral(s) else len(s)


def _u16_char_at(s, i):
    if not _has_astral(s):
        return s[i] if 0 <= i < len(s) else None
    units = _utf16_units(s)
    return _from_utf16_units([units[i]]) if 0 <= i < len(units) else None


def _u16_char_code_at(s, i):
    if not _has_astral(s):
        return ord(s[i]) if 0 <= i < len(s) else None
    units = _utf16_units(s)
    return units[i] if 0 <= i < len(units) else None


def _u16_substring(s, start, end=None):
    if end is None:
        end = _u16_len(s)
    if not _has_astral(s):
        return s[start:end]
    return _from_utf16_units(_utf16_units(s)[start:end])


def _u16_index_of(s, sub):
    if not _has_astral(s) and not _has_astral(sub):
        return s.find(sub)
    u = _utf16_units(s)
    v = _utf16_units(sub)
    if not v:
        return 0
    for i in range(0, len(u) - len(v) + 1):
        if u[i:i + len(v)] == v:
            return i
    return -1


def _u16_compare(a, b):
    if not _has_astral(a) and not _has_astral(b):
        return (a > b) - (a < b)
    ba = a.encode("utf-16-be", "surrogatepass")
    bb = b.encode("utf-16-be", "surrogatepass")
    return (ba > bb) - (ba < bb)


# ── 词法 / 语法（对齐 CampusExprParser）──

class _Parser:
    def __init__(self, source):
        self.s = source
        self.pos = 0

    def _skip(self):
        while self.pos < len(self.s) and self.s[self.pos].isspace():
            self.pos += 1

    def _peek(self):
        return self.s[self.pos] if self.pos < len(self.s) else "\0"

    def _expect(self, c):
        self._skip()
        if self._peek() != c:
            raise ExprError(f"表达式缺少 '{c}'（位置 {self.pos}）：{self.s}")
        self.pos += 1

    def _match_word(self, word):
        self._skip()
        if not self.s.startswith(word, self.pos):
            return False
        after = self.pos + len(word)
        if after < len(self.s) and (self.s[after].isalnum() or self.s[after] == "_"):
            return False
        self.pos = after
        return True

    def _read_op(self, op):
        if not self.s.startswith(op, self.pos):
            return False
        self.pos += len(op)
        return True

    def _read_ident(self):
        self._skip()
        start = self.pos
        if self.pos >= len(self.s) or not (self.s[self.pos].isalpha() or self.s[self.pos] == "_"):
            raise ExprError(f"缺少标识符（位置 {self.pos}）：{self.s}")
        while self.pos < len(self.s) and (self.s[self.pos].isalnum() or self.s[self.pos] == "_"):
            self.pos += 1
        return self.s[start:self.pos]

    def _read_string(self):
        quote = self.s[self.pos]
        self.pos += 1
        out = []
        while True:
            if self.pos >= len(self.s):
                raise ExprError(f"字符串未闭合：{self.s}")
            c = self.s[self.pos]
            self.pos += 1
            if c == quote:
                return "".join(out)
            if c == "\\":
                if self.pos >= len(self.s):
                    raise ExprError(f"字符串转义不完整：{self.s}")
                e = self.s[self.pos]
                self.pos += 1
                if e == "n":
                    out.append("\n")
                elif e == "t":
                    out.append("\t")
                elif e == "r":
                    out.append("\r")
                elif e == "\\":
                    out.append("\\")
                elif e == '"':
                    out.append('"')
                elif e == "'":
                    out.append("'")
                elif e == "u":
                    hexs = self.s[self.pos:self.pos + 4]
                    if len(hexs) != 4 or not re.fullmatch(r"[0-9a-fA-F]{4}", hexs):
                        raise ExprError(f"字符串转义不完整：{self.s}")
                    self.pos += 4
                    out.append(chr(int(hexs, 16)))
                else:
                    out.append("\\")
                    out.append(e)
            else:
                out.append(c)

    def _read_number(self):
        start = self.pos
        while self.pos < len(self.s) and self.s[self.pos].isdigit():
            self.pos += 1
        n = int(self.s[start:self.pos])
        if n > _LONG_MAX:
            raise ExprError(f"数字不合法：{self.s[start:self.pos]}")
        return n

    def parse_expression(self):
        self._skip()
        if self._match_word("let"):
            name = self._read_ident()
            self._expect("=")
            value = self.parse_expression()
            self._expect(";")
            body = self.parse_expression()
            return ("let", name, value, body)
        return self._ternary()

    def _ternary(self):
        cond = self._or()
        self._skip()
        if self._peek() == "?":
            self.pos += 1
            a = self.parse_expression()
            self._expect(":")
            b = self.parse_expression()
            return ("ternary", cond, a, b)
        return cond

    def _or(self):
        left = self._and()
        while True:
            self._skip()
            if self._read_op("||"):
                left = ("binary", "||", left, self._and())
            else:
                return left

    def _and(self):
        left = self._equality()
        while True:
            self._skip()
            if self._read_op("&&"):
                left = ("binary", "&&", left, self._equality())
            else:
                return left

    def _equality(self):
        left = self._relational()
        while True:
            self._skip()
            if self._read_op("=="):
                op = "=="
            elif self._read_op("!="):
                op = "!="
            else:
                return left
            left = ("binary", op, left, self._relational())

    def _relational(self):
        left = self._additive()
        while True:
            self._skip()
            for op in ("<=", ">=", "<", ">"):
                if self._read_op(op):
                    left = ("binary", op, left, self._additive())
                    break
            else:
                return left

    def _additive(self):
        left = self._multiplicative()
        while True:
            self._skip()
            if self._read_op("+"):
                left = ("binary", "+", left, self._multiplicative())
            elif self._read_op("-"):
                left = ("binary", "-", left, self._multiplicative())
            else:
                return left

    def _multiplicative(self):
        left = self._unary()
        while True:
            self._skip()
            for op in ("*", "/", "%"):
                if self._read_op(op):
                    left = ("binary", op, left, self._unary())
                    break
            else:
                return left

    def _unary(self):
        self._skip()
        if self._peek() == "!" and not self.s.startswith("!=", self.pos):
            self.pos += 1
            return ("unary", "!", self._unary())
        if self._peek() == "-" and not self.s.startswith("->", self.pos):
            self.pos += 1
            return ("unary", "-", self._unary())
        return self._postfix()

    def _postfix(self):
        node = self._primary()
        while True:
            self._skip()
            c = self._peek()
            if c == "[":
                self.pos += 1
                idx = self.parse_expression()
                self._expect("]")
                node = ("index", node, idx)
            elif c == "(":
                args = []
                self.pos += 1
                self._skip()
                if self._peek() != ")":
                    while True:
                        args.append(self.parse_expression())
                        self._skip()
                        if self._peek() == ",":
                            self.pos += 1
                            continue
                        break
                self._expect(")")
                node = ("call", node, args)
            else:
                return node

    def _looks_like_object(self):
        saved = self.pos
        try:
            self.pos += 1
            self._skip()
            if self._peek() == "}":
                return False
            if self._peek() in "\"'":
                self._read_string()
            else:
                first = self._peek()
                if not (first.isalpha() or first == "_"):
                    return False
                while self.pos < len(self.s) and (self.s[self.pos].isalnum() or self.s[self.pos] == "_"):
                    self.pos += 1
            self._skip()
            return self._peek() == ":"
        except Exception:
            return False
        finally:
            self.pos = saved

    def _primary(self):
        self._skip()
        c = self._peek()
        if c == "{":
            if self._looks_like_object():
                self.pos += 1
                entries = []
                while True:
                    self._skip()
                    if self._peek() == "}":
                        self.pos += 1
                        break
                    key = self._read_string() if self._peek() in "\"'" else self._read_ident()
                    self._skip()
                    self._expect(":")
                    value = self.parse_expression()
                    entries.append((key, value))
                    self._skip()
                    if self._peek() == ",":
                        self.pos += 1
                    elif self._peek() == "}":
                        self.pos += 1
                        break
                    else:
                        raise ExprError(f"对象字面量缺少 , 或 }}：{self.s}")
                return ("object", entries)
            self.pos += 1
            stmts = []
            while True:
                self._skip()
                if self._peek() == "}":
                    self.pos += 1
                    break
                stmts.append(self.parse_expression())
                self._skip()
                if self._peek() == ";":
                    self.pos += 1
                elif self._peek() == "}":
                    self.pos += 1
                    break
                else:
                    raise ExprError(f"表达式块缺少 ; 或 }}：{self.s}")
            if not stmts:
                raise ExprError("空表达式块")
            return ("block", stmts)
        if c == "[":
            self.pos += 1
            items = []
            self._skip()
            if self._peek() != "]":
                while True:
                    items.append(self.parse_expression())
                    self._skip()
                    if self._peek() == ",":
                        self.pos += 1
                        continue
                    break
            self._expect("]")
            return ("array", items)
        if c == "(":
            self.pos += 1
            inner = self.parse_expression()
            self._expect(")")
            return inner
        if c in "\"'":
            return ("lit", self._read_string())
        if c.isdigit():
            return ("lit", self._read_number())
        if c.isalpha() or c == "_":
            word = self._read_ident()
            if word == "true":
                return ("lit", True)
            if word == "false":
                return ("lit", False)
            if word == "null":
                return ("lit", None)
            if word == "fn":
                self._expect("(")
                params = []
                self._skip()
                if self._peek() != ")":
                    while True:
                        params.append(self._read_ident())
                        self._skip()
                        if self._peek() == ",":
                            self.pos += 1
                            continue
                        break
                self._expect(")")
                return ("lambda", params, self.parse_expression())
            return ("ident", word)
        raise ExprError(f"表达式无法解析（位置 {self.pos}）：{self.s}")

    def expect_end(self):
        self._skip()
        if self.pos != len(self.s):
            raise ExprError(f"表达式末尾有多余内容：{self.s}")


def parse(source):
    p = _Parser(source)
    root = p.parse_expression()
    p.expect_end()
    return root


# ── 求值（对齐 CampusEvaluator）──

class _Closure:
    def __init__(self, evaluator, params, body, captured):
        self.evaluator = evaluator
        self.params = params
        self.body = body
        self.captured = captured

    def call(self, args):
        env = dict(self.captured)
        for i, name in enumerate(self.params):
            env[name] = args[i] if i < len(args) else None
        return self.evaluator.eval(self.body, env)


class _Builtin:
    def __init__(self, name, evaluator):
        self.name = name
        self.evaluator = evaluator

    def call(self, args):
        return call_builtin(self.name, args, self.evaluator)


class Evaluator:
    def __init__(self, defs=None, captcha_models=None):
        # defs: name -> 表达式源码字符串
        self.defs = defs or {}
        # captcha_models: 已声明模型名集合；None 表示文本环境跳过存在性检查
        self.captcha_models = captcha_models
        self._def_nodes = {}
        self.steps = 0
        self.depth = 0

    def _def_node(self, name):
        if name not in self._def_nodes:
            self._def_nodes[name] = parse(self.defs[name])
        return self._def_nodes[name]

    def eval(self, node, env):
        self.steps += 1
        if self.steps > MAX_STEPS:
            raise ExprError("表达式执行步数超限")
        if self.depth > MAX_DEPTH:
            raise ExprError("表达式嵌套过深")
        self.depth += 1
        try:
            return self._eval(node, env)
        finally:
            self.depth -= 1

    def _eval(self, node, env):
        kind = node[0]
        if kind == "lit":
            return node[1]
        if kind == "ident":
            name = node[1]
            if name in env:
                return env[name]
            if name in self.defs:
                return self.eval(self._def_node(name), env)
            if name in BUILTIN_NAMES:
                return _Builtin(name, self)
            raise ExprError(f"未知标识符：{name}")
        if kind == "array":
            return [self.eval(x, env) for x in node[1]]
        if kind == "lambda":
            return _Closure(self, node[1], node[2], env)
        if kind == "index":
            return _index(self.eval(node[1], env), self.eval(node[2], env))
        if kind == "call":
            callee = self.eval(node[1], env)
            if not isinstance(callee, (_Closure, _Builtin)):
                raise ExprError("目标不可调用")
            args = [self.eval(a, env) for a in node[2]]
            return callee.call(args)
        if kind == "unary":
            op = node[1]
            v = self.eval(node[2], env)
            if op == "!":
                return not truthy(v)
            if op == "-":
                return _i64(-to_long(v))
            raise ExprError(f"未知一元运算符：{op}")
        if kind == "binary":
            return self._binary(node, env)
        if kind == "ternary":
            return self.eval(node[2] if truthy(self.eval(node[1], env)) else node[3], env)
        if kind == "let":
            value = self.eval(node[2], env)
            nxt = dict(env)
            nxt[node[1]] = value
            return self.eval(node[3], nxt)
        if kind == "object":
            return {k: self.eval(v, env) for k, v in node[1]}
        if kind == "block":
            last = None
            for stmt in node[1]:
                last = self.eval(stmt, env)
            return last
        raise ExprError(f"未知节点：{kind}")

    def _binary(self, node, env):
        op = node[1]
        if op == "&&":
            return truthy(self.eval(node[2], env)) and truthy(self.eval(node[3], env))
        if op == "||":
            return truthy(self.eval(node[2], env)) or truthy(self.eval(node[3], env))
        left = self.eval(node[2], env)
        right = self.eval(node[3], env)
        if op == "+":
            if isinstance(left, str) or isinstance(right, str):
                return to_text(left) + to_text(right)
            return _i64(to_long(left) + to_long(right))
        if op == "-":
            return _i64(to_long(left) - to_long(right))
        if op == "*":
            return _i64(to_long(left) * to_long(right))
        if op == "/":
            return _i64(_trunc_div(to_long(left), to_long(right)))
        if op == "%":
            return _i64(_trunc_mod(to_long(left), to_long(right)))
        if op == "==":
            return _equals(left, right)
        if op == "!=":
            return not _equals(left, right)
        if op in ("<", "<=", ">", ">="):
            if isinstance(left, str) and isinstance(right, str):
                c = _u16_compare(left, right)
            else:
                a, b = to_long(left), to_long(right)
                c = (a > b) - (a < b)
            return {"<": c < 0, "<=": c <= 0, ">": c > 0, ">=": c >= 0}[op]
        raise ExprError(f"未知运算符：{op}")


def _index(target, key):
    if target is None:
        return None
    if isinstance(target, dict):
        return target.get(to_text(key)) if key is not None else None
    if isinstance(target, list):
        i = to_long(key)
        return target[i] if 0 <= i < len(target) else None
    if isinstance(target, str):
        i = to_long(key)
        return target[i] if 0 <= i < len(target) else None
    raise ExprError("类型不可索引")


# ── 正则（Kotlin Regex 默认 = Java ASCII 字符类）──

def _compile(pattern):
    try:
        return re.compile(pattern, re.ASCII)
    except re.error:
        raise ExprError("正则表达式无效")


def _group_value(m, group):
    if group < 0 or group > m.re.groups:
        return m.group(0)
    g = m.group(group)
    return g if g is not None else ""


def _kotlin_repl(repl):
    segments = []
    i = 0
    while i < len(repl):
        c = repl[i]
        if c == "\\" and i + 1 < len(repl):
            segments.append(("lit", repl[i + 1]))
            i += 2
            continue
        if c == "$":
            j = i + 1
            if j < len(repl) and repl[j] == "{":
                k = repl.find("}", j)
                if k < 0:
                    raise ExprError("正则替换缺少 }")
                segments.append(("grp", repl[j + 1:k]))
                i = k + 1
                continue
            if j < len(repl) and repl[j].isdigit():
                k = j
                while k < len(repl) and repl[k].isdigit():
                    k += 1
                segments.append(("grp", int(repl[j:k])))
                i = k
                continue
            segments.append(("lit", "$"))
            i += 1
            continue
        segments.append(("lit", c))
        i += 1

    def f(m):
        out = []
        for t, v in segments:
            if t == "lit":
                out.append(v)
            else:
                try:
                    g = m.group(v)
                except (IndexError, re.error):
                    g = ""
                out.append(g if g is not None else "")
        return "".join(out)

    return f


# ── HTML 表格（对齐 htmlGrids / gridCells）──

_TABLE_RE = re.compile(r"(?is)<table\b([^>]*)>([\s\S]*?)</table>")
_TR_RE = re.compile(r"(?is)<tr\b[^>]*>([\s\S]*?)</tr>")
_CELL_RE = re.compile(r"(?is)<(t[hd])\b([^>]*)>([\s\S]*?)</\1>")
_ROWSPAN_RE = re.compile(r"(?i)rowspan\s*=\s*[\"']?(\d+)")
_COLSPAN_RE = re.compile(r"(?i)colspan\s*=\s*[\"']?(\d+)")
_ID_RE = re.compile(r"(?i)\bid\s*=\s*[\"']([^\"']+)[\"']")
_WS_RE = re.compile(r"\s+", re.ASCII)
_BR_RE = re.compile(r"(?i)<\s*br\s*/?>")
_BLOCK_CLOSE_RE = re.compile(r"(?i)</\s*(p|div|li|tr|td|th)\s*>")
_TAG_RE = re.compile(r"<[^>]*>")


def strip_tags(html):
    s = _BR_RE.sub(" ", html)
    s = _BLOCK_CLOSE_RE.sub(" ", s)
    s = _TAG_RE.sub("", s)
    s = (s.replace("&nbsp;", " ").replace("&lt;", "<").replace("&gt;", ">")
         .replace("&quot;", '"').replace("&#39;", "'").replace("&amp;", "&"))
    return s.strip()


def _grid_cells(table_html):
    occupied = set()
    grid = []
    row_index = 0
    for tr in _TR_RE.finditer(table_html):
        col = 0
        for cell in _CELL_RE.finditer(tr.group(1)):
            while (row_index * 1000 + col) in occupied:
                col += 1
            attrs = cell.group(2)
            inner = cell.group(3)
            rs = _ROWSPAN_RE.search(attrs)
            cs = _COLSPAN_RE.search(attrs)
            rowspan = max(1, min(40, int(rs.group(1)) if rs else 1))
            colspan = max(1, min(20, int(cs.group(1)) if cs else 1))
            for dr in range(rowspan):
                for dc in range(colspan):
                    occupied.add((row_index + dr) * 1000 + (col + dc))
            text = _WS_RE.sub(" ", strip_tags(inner)).strip()
            grid.append({"row": row_index, "col": col, "text": text, "html": inner})
            col += colspan
        row_index += 1
    return grid


def html_grids(html):
    if not html or not html.strip():
        return []
    out = []
    for m in _TABLE_RE.finditer(html):
        attrs = m.group(1)
        cells = _grid_cells(m.group(2))
        if not cells:
            continue
        rows_map = {}
        for c in cells:
            rows_map.setdefault(c["row"], []).append(c)
        rows = [rows_map[k] for k in sorted(rows_map)]
        idm = _ID_RE.search(attrs)
        out.append({"id": idm.group(1) if idm else "", "attrs": attrs, "cells": cells, "rows": rows})
    return out


def html_grid(html, selector=""):
    grids = html_grids(html)
    if not grids:
        return []
    key = selector.strip()
    if key.startswith("#"):
        key = key[1:].strip()
    if key:
        pool = [g for g in grids if g["id"] == key or key.lower() in g["attrs"].lower()]
        if not pool:
            pool = grids
    else:
        pool = grids
    best = max(pool, key=lambda g: len(g["cells"]))
    return best["cells"]


# ── 周次 / 节次（对齐 weekRanges / sections）──

def week_ranges(text):
    weeks = {}
    if not text or not text.strip():
        return []
    normalized = (text.replace("（", "(").replace("）", ")")
                  .replace("，", ",").replace("、", ",").replace(" ", ""))
    for raw in normalized.split(","):
        if not raw:
            continue
        parity = 1 if "单" in raw else 2 if "双" in raw else 0
        part = (raw.replace("单", "").replace("双", "").replace("周", "")
                .replace("(", "").replace(")", ""))
        if not part:
            continue
        bounds = part.split("-")
        if len(bounds) > 2:
            continue
        try:
            start = int(bounds[0])
            end = int(bounds[-1])
        except ValueError:
            continue
        if not (1 <= start <= end):
            continue
        for w in range(start, end + 1):
            if parity == 1 and w % 2 == 0:
                continue
            if parity == 2 and w % 2 != 0:
                continue
            if len(weeks) > MAX_LIST_SIZE:
                raise ExprError("周次过多")
            weeks[w] = None
    return list(weeks)


def _to_long_or_none(s):
    s = s.strip()
    if re.fullmatch(r"[+-]?\d+", s):
        return int(s)
    return None


def sections(csv, dash):
    raw = to_text(csv).strip() or to_text(dash).strip()
    if not raw:
        return None
    comma_parts = [p.strip() for p in raw.split(",")]
    if len(comma_parts) > 1:
        values = []
        ok = True
        for p in comma_parts:
            v = _to_long_or_none(p)
            if v is None or v <= 0:
                ok = False
                break
            values.append(v)
        if ok:
            return [min(values), max(values)]
    normalized = raw.replace("，", ",").replace("~", "-").replace("—", "-").replace("－", "-")
    parts = [p.strip() for p in normalized.split("-")]
    if len(parts) != 2:
        return None
    start = _to_long_or_none(parts[0])
    end = _to_long_or_none(parts[1])
    if start is None or end is None:
        return None
    return [start, end] if 1 <= start <= end else None


def pick(container, keys_value):
    if not isinstance(container, dict):
        return ""
    if not isinstance(keys_value, list):
        return ""
    for key in keys_value:
        raw = container.get(to_text(key))
        if raw is None:
            continue
        text = to_text(raw).strip()
        if text:
            return text
    return ""


def largest_rows(value):
    candidates = []

    def visit(cur):
        if isinstance(cur, list):
            if any(isinstance(x, dict) for x in cur):
                candidates.append(cur)
            for x in cur:
                visit(x)
        elif isinstance(cur, dict):
            for v in cur.values():
                visit(v)

    visit(value)

    def flat_count(rows):
        return sum(1 for r in rows if isinstance(r, dict) and not any(isinstance(v, (list, dict)) for v in r.values()))

    if not candidates:
        return []
    return max(candidates, key=lambda r: (len(r), flat_count(r)))


def _base36(value):
    if isinstance(value, int) and not isinstance(value, bool):
        n = value
    elif isinstance(value, str):
        n = _to_long_or_none(value)
        if n is None:
            raise ExprError("base36 参数不是整数")
    else:
        n = to_long(value)
    if n == 0:
        return "0"
    neg = n < 0
    n = abs(n)
    digits = "0123456789abcdefghijklmnopqrstuvwxyz"
    out = []
    while n:
        out.append(digits[n % 36])
        n //= 36
    return ("-" if neg else "") + "".join(reversed(out))


def _pad_start(s, width, pad):
    if not _has_astral(s) and not _has_astral(pad):
        if len(s) >= width or not pad:
            return s
        out = []
        total = 0
        while total + len(s) < width:
            out.append(pad)
            total += len(pad)
        return ("".join(out) + s)[-width:]
    su = _utf16_units(s)
    pu = _utf16_units(pad)
    if len(su) >= width or not pu:
        return s
    out = []
    total = 0
    while total + len(su) < width:
        out.extend(pu)
        total += len(pu)
    return _from_utf16_units((out + su)[-width:])


def _url_encode(text, charset="utf-8"):
    cs = charset.strip().lower()
    enc = "gb18030" if cs in ("gbk", "gb2312", "gb18030", "x-gbk") else "utf-8"
    data = text.encode(enc)
    hexd = "0123456789ABCDEF"
    out = []
    for b in data:
        plain = (48 <= b <= 57) or (65 <= b <= 90) or (97 <= b <= 122) or b in (45, 95, 46, 126)
        if plain:
            out.append(chr(b))
        else:
            out.append("%" + hexd[b >> 4] + hexd[b & 0x0F])
    return "".join(out)


# ── 加密（对齐 CampusCrypto.kt，纯 Python 实现）──

def _b64encode(data):
    return _b64.b64encode(data).decode("ascii") if data else ""


_B64_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"


def _b64decode(text):
    # 对齐 CampusCrypto.base64Decode：手写宽松解码，'=' 之后忽略，允许缺省填充。
    cleaned = "".join(ch for ch in text if ch not in " \t\r\n")
    if len(cleaned) % 4 == 1:
        raise ExprError("Base64 长度不合法")
    out = bytearray()
    buffer = 0
    bits = 0
    for ch in cleaned:
        if ch == "=":
            break
        v = _B64_ALPHABET.find(ch)
        if v < 0:
            raise ExprError(f"base64Decode 失败：Base64 含非法字符：{ch}")
        buffer = (buffer << 6) | v
        bits += 6
        if bits >= 8:
            bits -= 8
            out.append((buffer >> bits) & 0xFF)
            buffer &= (1 << bits) - 1 if bits else 0
    return bytes(out)


def _decode_utf8(data):
    # Kotlin ByteArray.decodeToString() 默认对非法序列替换为 U+FFFD，而非抛异常。
    return data.decode("utf-8", errors="replace")


def _cipher_bytes(value):
    if isinstance(value, (bytes, bytearray)):
        return bytes(value)
    return _b64decode(to_text(value))


def _hexencode(data):
    return data.hex()


def _hexdecode(text):
    cleaned = "".join(ch for ch in text if ch not in " \t\r\n")
    if len(cleaned) % 2 != 0:
        raise ExprError("Hex 长度必须为偶数")
    try:
        return bytes.fromhex(cleaned)
    except ValueError:
        raise ExprError("Hex 含非法字符")


def _pkcs7_pad(data, block):
    n = block - (len(data) % block)
    return data + bytes([n]) * n


def _pkcs7_unpad(data, block):
    if not data or len(data) % block != 0:
        raise ExprError("PKCS7 数据长度不合法")
    n = data[-1]
    if n < 1 or n > block or data[-n:] != bytes([n]) * n:
        raise ExprError("PKCS7 填充不合法")
    return data[:-n]


# AES（S-box 由 GF(2^8) 构造，避免手抄错误）
def _aes_tables():
    p = 1
    q = 1
    sbox = [0] * 256
    while True:
        p = p ^ ((p << 1) & 0xFF) ^ (0x1B if p & 0x80 else 0)
        q ^= q << 1
        q ^= q << 2
        q ^= q << 4
        q &= 0xFF
        if q & 0x80:
            q ^= 0x09
        x = q ^ ((q << 1) | (q >> 7)) ^ ((q << 2) | (q >> 6)) ^ ((q << 3) | (q >> 5)) ^ ((q << 4) | (q >> 4))
        sbox[p] = (x ^ 0x63) & 0xFF
        if p == 1:
            break
    sbox[0] = 0x63
    return sbox


_AES_SBOX = _aes_tables()
_AES_RCON = [0x01, 0x02, 0x04, 0x08, 0x10, 0x20, 0x40, 0x80, 0x1B, 0x36, 0x6C, 0xD8, 0xAB, 0x4D]


def _xtime(a):
    a <<= 1
    if a & 0x100:
        a = (a ^ 0x1B) & 0xFF
    return a


def _aes_expand_key(key):
    nk = len(key) // 4
    nr = nk + 6
    words = [list(key[4 * i:4 * i + 4]) for i in range(nk)]
    for i in range(nk, 4 * (nr + 1)):
        temp = list(words[i - 1])
        if i % nk == 0:
            temp = temp[1:] + temp[:1]
            temp = [_AES_SBOX[b] for b in temp]
            temp[0] ^= _AES_RCON[i // nk - 1]
        elif nk > 6 and i % nk == 4:
            temp = [_AES_SBOX[b] for b in temp]
        words.append([words[i - nk][j] ^ temp[j] for j in range(4)])
    return words, nr


def _aes_encrypt_block(block, words, nr):
    s = [list(block[i::4]) for i in range(4)]  # state[row][col]

    def add_round_key(rnd):
        for c in range(4):
            w = words[rnd * 4 + c]
            for r in range(4):
                s[r][c] ^= w[r]

    add_round_key(0)
    for rnd in range(1, nr):
        for r in range(4):
            for c in range(4):
                s[r][c] = _AES_SBOX[s[r][c]]
        for r in range(1, 4):
            s[r] = s[r][r:] + s[r][:r]
        for c in range(4):
            a = [s[r][c] for r in range(4)]
            t = a[0] ^ a[1] ^ a[2] ^ a[3]
            s[0][c] = a[0] ^ t ^ _xtime(a[0] ^ a[1])
            s[1][c] = a[1] ^ t ^ _xtime(a[1] ^ a[2])
            s[2][c] = a[2] ^ t ^ _xtime(a[2] ^ a[3])
            s[3][c] = a[3] ^ t ^ _xtime(a[3] ^ a[0])
        add_round_key(rnd)
    for r in range(4):
        for c in range(4):
            s[r][c] = _AES_SBOX[s[r][c]]
    for r in range(1, 4):
        s[r] = s[r][r:] + s[r][:r]
    add_round_key(nr)
    return bytes(s[r][c] for c in range(4) for r in range(4))


def _aes_check_key(key):
    if len(key) not in (16, 24, 32):
        raise ExprError(f"AES 密钥须 16/24/32 字节（当前 {len(key)}）")


def aes_ecb_encrypt(plain, key):
    _aes_check_key(key)
    words, nr = _aes_expand_key(key)
    data = _pkcs7_pad(plain, 16)
    return b"".join(_aes_encrypt_block(data[i:i + 16], words, nr) for i in range(0, len(data), 16))


def aes_ecb_decrypt(cipher, key):
    _aes_check_key(key)
    if not cipher or len(cipher) % 16 != 0:
        raise ExprError("AES 密文长度不合法")
    words, nr = _aes_expand_key(key)
    inv = [0] * 256
    for i, v in enumerate(_AES_SBOX):
        inv[v] = i
    out = bytearray()
    for i in range(0, len(cipher), 16):
        out += _aes_decrypt_block(cipher[i:i + 16], words, nr, inv)
    return _pkcs7_unpad(bytes(out), 16)


def _aes_decrypt_block(block, words, nr, inv):
    s = [list(block[i::4]) for i in range(4)]

    def add_round_key(rnd):
        for c in range(4):
            w = words[rnd * 4 + c]
            for r in range(4):
                s[r][c] ^= w[r]

    def mul(x, y):
        r = 0
        for _ in range(8):
            if y & 1:
                r ^= x
            x = _xtime(x)
            y >>= 1
        return r

    def inv_mix():
        for c in range(4):
            a = [s[r][c] for r in range(4)]
            s[0][c] = mul(a[0], 14) ^ mul(a[1], 11) ^ mul(a[2], 13) ^ mul(a[3], 9)
            s[1][c] = mul(a[0], 9) ^ mul(a[1], 14) ^ mul(a[2], 11) ^ mul(a[3], 13)
            s[2][c] = mul(a[0], 13) ^ mul(a[1], 9) ^ mul(a[2], 14) ^ mul(a[3], 11)
            s[3][c] = mul(a[0], 11) ^ mul(a[1], 13) ^ mul(a[2], 9) ^ mul(a[3], 14)

    add_round_key(nr)
    for rnd in range(nr - 1, 0, -1):
        for r in range(1, 4):
            s[r] = s[r][-r:] + s[r][:-r]
        for r in range(4):
            for c in range(4):
                s[r][c] = inv[s[r][c]]
        add_round_key(rnd)
        inv_mix()
    for r in range(1, 4):
        s[r] = s[r][-r:] + s[r][:-r]
    for r in range(4):
        for c in range(4):
            s[r][c] = inv[s[r][c]]
    add_round_key(0)
    return bytes(s[r][c] for c in range(4) for r in range(4))


def aes_cbc_encrypt(plain, key, iv):
    _aes_check_key(key)
    if len(iv) != 16:
        raise ExprError("AES IV 须 16 字节")
    words, nr = _aes_expand_key(key)
    data = _pkcs7_pad(plain, 16)
    prev = iv
    out = bytearray()
    for i in range(0, len(data), 16):
        blk = bytes(data[i + j] ^ prev[j] for j in range(16))
        enc = _aes_encrypt_block(blk, words, nr)
        out += enc
        prev = enc
    return bytes(out)


def aes_cbc_decrypt(cipher, key, iv):
    _aes_check_key(key)
    if len(iv) != 16:
        raise ExprError("AES IV 须 16 字节")
    if not cipher or len(cipher) % 16 != 0:
        raise ExprError("AES 密文长度不合法")
    words, nr = _aes_expand_key(key)
    inv = [0] * 256
    for i, v in enumerate(_AES_SBOX):
        inv[v] = i
    prev = iv
    out = bytearray()
    for i in range(0, len(cipher), 16):
        blk = cipher[i:i + 16]
        dec = _aes_decrypt_block(blk, words, nr, inv)
        out += bytes(dec[j] ^ prev[j] for j in range(16))
        prev = blk
    return _pkcs7_unpad(bytes(out), 16)


# DES / 3DES（标准表）
_DES_IP = [58, 50, 42, 34, 26, 18, 10, 2, 60, 52, 44, 36, 28, 20, 12, 4,
           62, 54, 46, 38, 30, 22, 14, 6, 64, 56, 48, 40, 32, 24, 16, 8,
           57, 49, 41, 33, 25, 17, 9, 1, 59, 51, 43, 35, 27, 19, 11, 3,
           61, 53, 45, 37, 29, 21, 13, 5, 63, 55, 47, 39, 31, 23, 15, 7]
_DES_FP = [40, 8, 48, 16, 56, 24, 64, 32, 39, 7, 47, 15, 55, 23, 63, 31,
           38, 6, 46, 14, 54, 22, 62, 30, 37, 5, 45, 13, 53, 21, 61, 29,
           36, 4, 44, 12, 52, 20, 60, 28, 35, 3, 43, 11, 51, 19, 59, 27,
           34, 2, 42, 10, 50, 18, 58, 26, 33, 1, 41, 9, 49, 17, 57, 25]
_DES_E = [32, 1, 2, 3, 4, 5, 4, 5, 6, 7, 8, 9, 8, 9, 10, 11, 12, 13,
          12, 13, 14, 15, 16, 17, 16, 17, 18, 19, 20, 21, 20, 21, 22, 23, 24, 25,
          24, 25, 26, 27, 28, 29, 28, 29, 30, 31, 32, 1]
_DES_P = [16, 7, 20, 21, 29, 12, 28, 17, 1, 15, 23, 26, 5, 18, 31, 10,
          2, 8, 24, 14, 32, 27, 3, 9, 19, 13, 30, 6, 22, 11, 4, 25]
_DES_PC1 = [57, 49, 41, 33, 25, 17, 9, 1, 58, 50, 42, 34, 26, 18,
            10, 2, 59, 51, 43, 35, 27, 19, 11, 3, 60, 52, 44, 36,
            63, 55, 47, 39, 31, 23, 15, 7, 62, 54, 46, 38, 30, 22,
            14, 6, 61, 53, 45, 37, 29, 21, 13, 5, 28, 20, 12, 4]
_DES_PC2 = [14, 17, 11, 24, 1, 5, 3, 28, 15, 6, 21, 10, 23, 19, 12, 4,
            26, 8, 16, 7, 27, 20, 13, 2, 41, 52, 31, 37, 47, 55, 30, 40,
            51, 45, 33, 48, 44, 49, 39, 56, 34, 53, 46, 42, 50, 36, 29, 32]
_DES_SHIFT = [1, 1, 2, 2, 2, 2, 2, 2, 1, 2, 2, 2, 2, 2, 2, 1]
_DES_SBOX = [
    [14, 4, 13, 1, 2, 15, 11, 8, 3, 10, 6, 12, 5, 9, 0, 7,
     0, 15, 7, 4, 14, 2, 13, 1, 10, 6, 12, 11, 9, 5, 3, 8,
     4, 1, 14, 8, 13, 6, 2, 11, 15, 12, 9, 7, 3, 10, 5, 0,
     15, 12, 8, 2, 4, 9, 1, 7, 5, 11, 3, 14, 10, 0, 6, 13],
    [15, 1, 8, 14, 6, 11, 3, 4, 9, 7, 2, 13, 12, 0, 5, 10,
     3, 13, 4, 7, 15, 2, 8, 14, 12, 0, 1, 10, 6, 9, 11, 5,
     0, 14, 7, 11, 10, 4, 13, 1, 5, 8, 12, 6, 9, 3, 2, 15,
     13, 8, 10, 1, 3, 15, 4, 2, 11, 6, 7, 12, 0, 5, 14, 9],
    [10, 0, 9, 14, 6, 3, 15, 5, 1, 13, 12, 7, 11, 4, 2, 8,
     13, 7, 0, 9, 3, 4, 6, 10, 2, 8, 5, 14, 12, 11, 15, 1,
     13, 6, 4, 9, 8, 15, 3, 0, 11, 1, 2, 12, 5, 10, 14, 7,
     1, 10, 13, 0, 6, 9, 8, 7, 4, 15, 14, 3, 11, 5, 2, 12],
    [7, 13, 14, 3, 0, 6, 9, 10, 1, 2, 8, 5, 11, 12, 4, 15,
     13, 8, 11, 5, 6, 15, 0, 3, 4, 7, 2, 12, 1, 10, 14, 9,
     10, 6, 9, 0, 12, 11, 7, 13, 15, 1, 3, 14, 5, 2, 8, 4,
     3, 15, 0, 6, 10, 1, 13, 8, 9, 4, 5, 11, 12, 7, 2, 14],
    [2, 12, 4, 1, 7, 10, 11, 6, 8, 5, 3, 15, 13, 0, 14, 9,
     14, 11, 2, 12, 4, 7, 13, 1, 5, 0, 15, 10, 3, 9, 8, 6,
     4, 2, 1, 11, 10, 13, 7, 8, 15, 9, 12, 5, 6, 3, 0, 14,
     11, 8, 12, 7, 1, 14, 2, 13, 6, 15, 0, 9, 10, 4, 5, 3],
    [12, 1, 10, 15, 9, 2, 6, 8, 0, 13, 3, 4, 14, 7, 5, 11,
     10, 15, 4, 2, 7, 12, 9, 5, 6, 1, 13, 14, 0, 11, 3, 8,
     9, 14, 15, 5, 2, 8, 12, 3, 7, 0, 4, 10, 1, 13, 11, 6,
     4, 3, 2, 12, 9, 5, 15, 10, 11, 14, 1, 7, 6, 0, 8, 13],
    [4, 11, 2, 14, 15, 0, 8, 13, 3, 12, 9, 7, 5, 10, 6, 1,
     13, 0, 11, 7, 4, 9, 1, 10, 14, 3, 5, 12, 2, 15, 8, 6,
     1, 4, 11, 13, 12, 3, 7, 14, 10, 15, 6, 8, 0, 5, 9, 2,
     6, 11, 13, 8, 1, 4, 10, 7, 9, 5, 0, 15, 14, 2, 3, 12],
    [13, 2, 8, 4, 6, 15, 11, 1, 10, 9, 3, 14, 5, 0, 12, 7,
     1, 15, 13, 8, 10, 3, 7, 4, 12, 5, 6, 11, 0, 14, 9, 2,
     7, 11, 4, 1, 9, 12, 14, 2, 0, 6, 10, 13, 15, 3, 5, 8,
     2, 1, 14, 7, 4, 10, 8, 13, 15, 12, 9, 0, 3, 5, 6, 11],
]


def _des_permute(block, table):
    out = 0
    for i, pos in enumerate(table):
        out = (out << 1) | ((block >> (64 - pos)) & 1)
    return out


def _des_subkeys(key8):
    key = int.from_bytes(key8, "big")
    perm = _des_permute(key, _DES_PC1)  # 56 bit
    c = (perm >> 28) & 0xFFFFFFF
    d = perm & 0xFFFFFFF
    subkeys = []
    for shift in _DES_SHIFT:
        c = ((c << shift) | (c >> (28 - shift))) & 0xFFFFFFF
        d = ((d << shift) | (d >> (28 - shift))) & 0xFFFFFFF
        combined = (c << 28) | d
        sk = 0
        for pos in _DES_PC2:
            sk = (sk << 1) | ((combined >> (56 - pos)) & 1)
        subkeys.append(sk)
    return subkeys


def _des_f(r, sk):
    expanded = 0
    for pos in _DES_E:
        expanded = (expanded << 1) | ((r >> (32 - pos)) & 1)
    x = expanded ^ sk
    out = 0
    for i in range(8):
        six = (x >> (42 - 6 * i)) & 0x3F
        row = ((six >> 4) & 0b10) | (six & 1)
        col = (six >> 1) & 0xF
        out = (out << 4) | _DES_SBOX[i][row * 16 + col]
    perm = 0
    for pos in _DES_P:
        perm = (perm << 1) | ((out >> (32 - pos)) & 1)
    return perm


def _des_crypt_block(block8, subkeys, encrypt):
    b = int.from_bytes(block8, "big")
    perm = _des_permute(b, _DES_IP)
    l = (perm >> 32) & 0xFFFFFFFF
    r = perm & 0xFFFFFFFF
    keys = subkeys if encrypt else subkeys[::-1]
    for sk in keys:
        l, r = r, l ^ _des_f(r, sk)
    combined = (r << 32) | l
    out = _des_permute(combined, _DES_FP)
    return out.to_bytes(8, "big")


def _des_key_set(key, triple):
    if not triple and len(key) == 8:
        return [_des_subkeys(key)]
    if triple and len(key) == 16:
        return [_des_subkeys(key[0:8]), _des_subkeys(key[8:16]), _des_subkeys(key[0:8])]
    if triple and len(key) == 24:
        return [_des_subkeys(key[0:8]), _des_subkeys(key[8:16]), _des_subkeys(key[16:24])]
    raise ExprError(f"3DES 密钥须 16 或 24 字节（当前 {len(key)}）" if triple else f"DES 密钥须 8 字节（当前 {len(key)}）")


def _des_ede_block(block, keyset, encrypt):
    if len(keyset) == 1:
        return _des_crypt_block(block, keyset[0], encrypt)
    if encrypt:
        b = _des_crypt_block(block, keyset[0], True)
        b = _des_crypt_block(b, keyset[1], False)
        return _des_crypt_block(b, keyset[2], True)
    b = _des_crypt_block(block, keyset[2], False)
    b = _des_crypt_block(b, keyset[1], True)
    return _des_crypt_block(b, keyset[0], False)


def _des_ecb_crypt(data, keyset, encrypt):
    out = bytearray()
    for i in range(0, len(data), 8):
        out += _des_ede_block(data[i:i + 8], keyset, encrypt)
    return bytes(out)


def des_ecb_encrypt(plain, key):
    return _des_ecb_crypt(_pkcs7_pad(plain, 8), _des_key_set(key, False), True)


def des_ecb_decrypt(cipher, key):
    if not cipher or len(cipher) % 8 != 0:
        raise ExprError("DES 密文长度不合法")
    return _pkcs7_unpad(_des_ecb_crypt(cipher, _des_key_set(key, False), False), 8)


def triple_des_ecb_encrypt(plain, key):
    return _des_ecb_crypt(_pkcs7_pad(plain, 8), _des_key_set(key, True), True)


def triple_des_ecb_decrypt(cipher, key):
    if not cipher or len(cipher) % 8 != 0:
        raise ExprError("DES 密文长度不合法")
    return _pkcs7_unpad(_des_ecb_crypt(cipher, _des_key_set(key, True), False), 8)


def _des_cbc_crypt(data, keyset, iv, encrypt):
    if len(iv) != 8:
        raise ExprError("DES IV 须 8 字节")
    out = bytearray()
    prev = iv
    for i in range(0, len(data), 8):
        blk = data[i:i + 8]
        if encrypt:
            blk = bytes(blk[j] ^ prev[j] for j in range(8))
            enc = _des_ede_block(blk, keyset, True)
            out += enc
            prev = enc
        else:
            dec = _des_ede_block(blk, keyset, False)
            out += bytes(dec[j] ^ prev[j] for j in range(8))
            prev = blk
    return bytes(out)


def des_cbc_encrypt(plain, key, iv):
    return _des_cbc_crypt(_pkcs7_pad(plain, 8), _des_key_set(key, False), iv, True)


def des_cbc_decrypt(cipher, key, iv):
    if not cipher or len(cipher) % 8 != 0:
        raise ExprError("DES 密文长度不合法")
    return _pkcs7_unpad(_des_cbc_crypt(cipher, _des_key_set(key, False), iv, False), 8)


def triple_des_cbc_encrypt(plain, key, iv):
    return _des_cbc_crypt(_pkcs7_pad(plain, 8), _des_key_set(key, True), iv, True)


def triple_des_cbc_decrypt(cipher, key, iv):
    if not cipher or len(cipher) % 8 != 0:
        raise ExprError("DES 密文长度不合法")
    return _pkcs7_unpad(_des_cbc_crypt(cipher, _des_key_set(key, True), iv, False), 8)


# RSA（PKCS#1 v1.5，DER 公钥解析）
def _der_read_tlv(data, pos):
    if pos + 2 > len(data):
        raise ExprError("DER 数据不完整")
    tag = data[pos]
    pos += 1
    length = data[pos]
    pos += 1
    if length & 0x80:
        n = length & 0x7F
        if not 1 <= n <= 4 or pos + n > len(data):
            raise ExprError("DER 长度字段非法")
        length = 0
        for _ in range(n):
            length = (length << 8) | data[pos]
            pos += 1
    start = pos
    if start + length > len(data):
        raise ExprError("DER 内容越界")
    return tag, start, length, start + length


def _der_integer_bytes(data, start, length):
    end = start + length
    while start < end - 1 and data[start] == 0:
        start += 1
    return data[start:end]


def parse_rsa_public_key_der(der):
    tag, cs, cl, _ = _der_read_tlv(der, 0)
    if tag != 0x30:
        raise ExprError("RSA 公钥必须是 DER SEQUENCE")
    pos = cs
    tag1, cs1, cl1, end1 = _der_read_tlv(der, pos)
    if tag1 == 0x30:
        pos = end1
        tag2, cs2, cl2, end2 = _der_read_tlv(der, pos)
        if tag2 != 0x03:
            raise ExprError("SubjectPublicKeyInfo 缺少 BIT STRING")
        if der[cs2] != 0:
            raise ExprError("RSA BIT STRING 未用位必须为 0")
        tag3, cs3, cl3, _ = _der_read_tlv(der, cs2 + 1)
        if tag3 != 0x30:
            raise ExprError("RSAPublicKey 必须是 SEQUENCE")
        pos = cs3
    else:
        if tag1 != 0x02:
            raise ExprError("RSA 公钥结构无法识别")
        pos = cs1
    tn, csn, cln, endn = _der_read_tlv(der, pos)
    te, cse, cle, ende = _der_read_tlv(der, endn)
    if tn != 0x02 or te != 0x02:
        raise ExprError("RSA 公钥缺少模数/指数 INTEGER")
    return _der_integer_bytes(der, csn, cln), _der_integer_bytes(der, cse, cle)


def rsa_raw_mod_pow(data, modulus, exponent):
    n = int.from_bytes(modulus, "big")
    e = int.from_bytes(exponent, "big")
    m = int.from_bytes(data, "big")
    return pow(m, e, n).to_bytes((n.bit_length() + 7) // 8, "big")


def rsa_encrypt_pkcs1(plain, modulus, exponent, padding=None):
    n = int.from_bytes(modulus, "big")
    if n == 0:
        raise ExprError("RSA 公钥模数为空")
    k = (n.bit_length() + 7) // 8
    if len(plain) > k - 11:
        raise ExprError(f"RSA 明文过长（{len(plain)} 字节，上限 {k - 11}）")
    ps_len = k - len(plain) - 3
    if padding is None:
        ps = bytes(_random.randint(1, 255) for _ in range(ps_len))
    else:
        ps = padding
    if len(ps) != ps_len:
        raise ExprError("RSA 填充长度不匹配")
    if any(b == 0 for b in ps):
        raise ExprError("RSA 填充必须为非零字节")
    em = b"\x00\x02" + ps + b"\x00" + plain
    cipher = pow(int.from_bytes(em, "big"), int.from_bytes(exponent, "big"), n)
    return cipher.to_bytes(k, "big")


def rsa_encrypt(plain, public_key_der):
    modulus, exponent = parse_rsa_public_key_der(public_key_der)
    return rsa_encrypt_pkcs1(plain, modulus, exponent)


# ── 内置函数分发（对齐 CampusBuiltins）──

BUILTIN_NAMES = {
    "len", "str", "int", "charAt", "charCodeAt", "substring", "padStart", "takeLast", "chunk",
    "join", "map", "range", "md5", "base36", "pick", "largestRows", "sections", "weekRanges",
    "academicTerm", "daysBetween", "addDays", "clockTime", "htmlOptionValues",
    "trim", "replace", "today", "has", "max", "min", "filter", "stripTags", "regexFirst", "regexAll",
    "contains", "split", "flatMap", "indexOf", "htmlGrid", "htmlGrids", "regexReplace", "urlEncode",
    "captcha", "toMap", "reverse", "base64Encode", "base64Decode", "base64DecodeBytes",
    "hexEncode", "hexDecode", "hexDecodeBytes",
    "aesCbcEncrypt", "aesCbcDecrypt", "rsaEncrypt", "randomString",
    "sha1", "sha256", "aesEcbEncrypt", "aesEcbDecrypt",
    "desEcbEncrypt", "desEcbDecrypt", "desCbcEncrypt", "desCbcDecrypt",
    "tripleDesEcbEncrypt", "tripleDesEcbDecrypt", "tripleDesCbcEncrypt", "tripleDesCbcDecrypt",
}


def _arg(args, i):
    return args[i] if i < len(args) else None


def _need_list(v, name):
    if not isinstance(v, list):
        raise ExprError(f"{name} 需要数组")
    if len(v) > MAX_LIST_SIZE:
        raise ExprError("数组过大")
    return v


def _need_fn(v, name):
    if not isinstance(v, (_Closure, _Builtin)):
        raise ExprError(f"{name} 需要函数")
    return v


def _date(raw):
    text = to_text(raw)
    try:
        if re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", text):
            return date.fromisoformat(text)
    except ValueError as exc:
        raise ExprError("日期无效") from exc
    raise ExprError("需要 YYYY-MM-DD 日期")


def _academic_term(args):
    day = _date(_arg(args, 0))

    def integer(index, default):
        value = _arg(args, index)
        return default if value is None else to_long(value)

    offset, spring, autumn = integer(1, 0), integer(2, 2), integer(3, 8)
    if not (-100 <= offset <= 100 and 1 <= spring < autumn <= 12):
        raise ExprError("学期偏移或分界月份无效")
    years, half = divmod(offset + int(spring <= day.month < autumn), 2)
    year = day.year - int(day.month < autumn) + years
    school_year = f"{year}-{year + 1}"
    return dict(year=year, number=half + 1, schoolYear=school_year, id=f"{school_year}-{half + 1}")


def _html_option_values(html, target):
    attribute = r"""\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))"""
    for attrs, block in re.findall(r"(?is)<select\s+([^>]*)>(.*?)</select\s*>", html):
        match = re.search(r"(?i)(?:^|\s)id" + attribute, attrs)
        if match and "".join(match.groups("")) == target:
            options = re.finditer(r"(?i)<option(?:\s+[^>]*?)?\svalue" + attribute, block)
            values = ["".join(m.groups("")).strip() for m in options]
            result = [v for v in values if v]
            if len(result) > MAX_LIST_SIZE:
                raise ExprError("选项过多")
            return result
    return []


def call_builtin(name, args, evaluator):
    if name == "len":
        v = _arg(args, 0)
        if v is None:
            return 0
        if isinstance(v, str):
            return _u16_len(v)
        if isinstance(v, (list, dict, bytes, bytearray)):
            return len(v)
        raise ExprError("len 不支持该类型")
    if name == "str":
        return to_text(_arg(args, 0))
    if name == "int":
        return to_long(_arg(args, 0))
    if name == "charAt":
        return _u16_char_at(to_text(_arg(args, 0)), to_long(_arg(args, 1)))
    if name == "charCodeAt":
        return _u16_char_code_at(to_text(_arg(args, 0)), to_long(_arg(args, 1)))
    if name == "substring":
        s = to_text(_arg(args, 0))
        length = _u16_len(s)
        start = max(0, min(length, to_long(_arg(args, 1))))
        end = max(start, min(length, to_long(args[2]))) if len(args) >= 3 else length
        return _u16_substring(s, start, end)
    if name == "padStart":
        pad = to_text(_arg(args, 2)) if _arg(args, 2) is not None else " "
        return _pad_start(to_text(_arg(args, 0)), to_long(_arg(args, 1)), pad)
    if name == "takeLast":
        s = to_text(_arg(args, 0))
        n = to_long(_arg(args, 1))
        if n <= 0:
            return ""
        if not _has_astral(s):
            return s if n >= len(s) else s[len(s) - n:]
        units = _utf16_units(s)
        return s if n >= len(units) else _from_utf16_units(units[-n:])
    if name == "chunk":
        s = to_text(_arg(args, 0))
        n = to_long(_arg(args, 1))
        if n <= 0:
            raise ExprError("chunk 长度必须大于 0")
        if not _has_astral(s):
            return [s[i:i + n] for i in range(0, len(s), n)]
        units = _utf16_units(s)
        return [_from_utf16_units(units[i:i + n]) for i in range(0, len(units), n)]
    if name == "join":
        lst = _need_list(_arg(args, 0), "join")
        sep = to_text(_arg(args, 1))
        return sep.join(to_text(x) for x in lst)
    if name == "map":
        lst = _need_list(_arg(args, 0), "map")
        fn = _need_fn(_arg(args, 1), "map")
        return [fn.call([item, i]) for i, item in enumerate(lst)]
    if name == "flatMap":
        lst = _need_list(_arg(args, 0), "flatMap")
        fn = _need_fn(_arg(args, 1), "flatMap")
        out = []
        for i, item in enumerate(lst):
            mapped = fn.call([item, i])
            if not isinstance(mapped, list):
                raise ExprError("flatMap 的函数需要返回数组")
            out.extend(mapped)
            if len(out) > MAX_LIST_SIZE:
                raise ExprError("数组过大")
        return out
    if name == "filter":
        lst = _need_list(_arg(args, 0), "filter")
        fn = _need_fn(_arg(args, 1), "filter")
        return [item for i, item in enumerate(lst) if truthy(fn.call([item, i]))]
    if name == "range":
        if len(args) >= 2:
            start, end = to_long(args[0]), to_long(args[1])
        else:
            start, end = 0, to_long(_arg(args, 0))
        if end < start:
            return []
        if end - start > MAX_LIST_SIZE:
            raise ExprError("range 过大")
        return list(range(start, end))
    if name == "md5":
        return hashlib.md5(_to_bytes(_arg(args, 0))).hexdigest()
    if name == "sha1":
        return hashlib.sha1(_to_bytes(_arg(args, 0))).hexdigest()
    if name == "sha256":
        return hashlib.sha256(_to_bytes(_arg(args, 0))).hexdigest()
    if name == "base36":
        return _base36(_arg(args, 0))
    if name == "pick":
        return pick(_arg(args, 0), _arg(args, 1))
    if name == "largestRows":
        return largest_rows(_arg(args, 0))
    if name == "sections":
        return sections(_arg(args, 0), _arg(args, 1))
    if name == "weekRanges":
        return week_ranges(to_text(_arg(args, 0)))
    if name == "trim":
        return to_text(_arg(args, 0)).strip()
    if name == "replace":
        return to_text(_arg(args, 0)).replace(to_text(_arg(args, 1)), to_text(_arg(args, 2)))
    if name == "academicTerm":
        return _academic_term(args)
    if name == "daysBetween":
        return (_date(_arg(args, 1)) - _date(_arg(args, 0))).days
    if name == "addDays":
        return (_date(_arg(args, 0)) + timedelta(days=to_long(_arg(args, 1)))).isoformat()
    if name == "clockTime":
        clock = re.fullmatch(r"([01]?[0-9]|2[0-3]):?([0-5][0-9])", to_text(_arg(args, 0)).strip())
        return f"{clock[1].zfill(2)}:{clock[2]}" if clock else ""
    if name == "htmlOptionValues":
        return _html_option_values(to_text(_arg(args, 0)), to_text(_arg(args, 1)))
    if name == "today":
        return date.today().isoformat()
    if name == "has":
        lst = _arg(args, 0)
        if not isinstance(lst, list):
            return False
        if len(lst) > MAX_LIST_SIZE:
            raise ExprError("数组过大")
        target = to_text(_arg(args, 1))
        return any(to_text(x) == target for x in lst)
    if name == "max":
        return max(to_long(_arg(args, 0)), to_long(_arg(args, 1)))
    if name == "min":
        return min(to_long(_arg(args, 0)), to_long(_arg(args, 1)))
    if name == "stripTags":
        return strip_tags(to_text(_arg(args, 0)))
    if name == "regexFirst":
        rx = _compile(to_text(_arg(args, 1)))
        group = to_long(_arg(args, 2)) if _arg(args, 2) is not None else 1
        m = rx.search(to_text(_arg(args, 0)))
        return _group_value(m, group) if m else ""
    if name == "regexAll":
        rx = _compile(to_text(_arg(args, 1)))
        group = to_long(_arg(args, 2)) if _arg(args, 2) is not None else 1
        out = []
        for m in rx.finditer(to_text(_arg(args, 0))):
            out.append(_group_value(m, group))
            if len(out) > MAX_LIST_SIZE:
                raise ExprError("匹配结果过多")
        return out
    if name == "regexReplace":
        rx = _compile(to_text(_arg(args, 1)))
        return rx.sub(_kotlin_repl(to_text(_arg(args, 2))), to_text(_arg(args, 0)))
    if name == "contains":
        return to_text(_arg(args, 1)) in to_text(_arg(args, 0))
    if name == "split":
        s = to_text(_arg(args, 0))
        sep = to_text(_arg(args, 1))
        return s.split(sep) if sep else [""] + list(s) + [""]
    if name == "indexOf":
        return _u16_index_of(to_text(_arg(args, 0)), to_text(_arg(args, 1)))
    if name == "toMap":
        lst = _arg(args, 0)
        if not isinstance(lst, list):
            lst = []
        if len(lst) > MAX_LIST_SIZE:
            raise ExprError("数组过大")
        out = {}
        for item in lst:
            if not isinstance(item, list) or len(item) < 2 or item[0] is None:
                continue
            out[to_text(item[0])] = item[1]
        return out
    if name == "htmlGrid":
        return html_grid(to_text(_arg(args, 0)), to_text(_arg(args, 1)))
    if name == "htmlGrids":
        return html_grids(to_text(_arg(args, 0)))
    if name == "urlEncode":
        cs = to_text(_arg(args, 1)) if _arg(args, 1) is not None else "utf-8"
        return _url_encode(to_text(_arg(args, 0)), cs)
    if name == "reverse":
        s = to_text(_arg(args, 0))
        if not _has_astral(s):
            return s[::-1]
        return _from_utf16_units(list(reversed(_utf16_units(s))))
    if name == "base64Encode":
        return _b64encode(_to_bytes(_arg(args, 0)))
    if name == "base64Decode":
        return _decode_utf8(_b64decode(to_text(_arg(args, 0))))
    if name == "base64DecodeBytes":
        return _b64decode(to_text(_arg(args, 0)))
    if name == "hexEncode":
        return _hexencode(_to_bytes(_arg(args, 0)))
    if name == "hexDecode":
        return _decode_utf8(_hexdecode(to_text(_arg(args, 0))))
    if name == "hexDecodeBytes":
        return _hexdecode(to_text(_arg(args, 0)))
    if name == "randomString":
        chars = to_text(_arg(args, 0))
        length = to_long(_arg(args, 1))
        if length <= 0:
            return ""
        if not chars:
            raise ExprError("randomString 字符集不能为空")
        if length > MAX_LIST_SIZE:
            raise ExprError("randomString 长度过大")
        return "".join(_random.choice(chars) for _ in range(length))
    if name == "captcha":
        if _arg(args, 0) is None:
            return ""  # 与引擎一致：无图像直接返回空串（不查模型）
        requested = to_text(_arg(args, 1)).strip() if _arg(args, 1) is not None else ""
        models = evaluator.captcha_models
        if models is not None:
            if requested:
                if requested not in models:
                    raise ExprError(f"验证码模型不存在：{requested}")
            elif len(models) != 1:
                raise ExprError("未声明验证码模型")
        return ""  # 文本环境无图像识别能力
    if name == "aesEcbEncrypt":
        return _b64encode(aes_ecb_encrypt(_to_bytes(_arg(args, 0)), _to_bytes(_arg(args, 1))))
    if name == "aesEcbDecrypt":
        return _decode_utf8(aes_ecb_decrypt(_cipher_bytes(_arg(args, 0)), _to_bytes(_arg(args, 1))))
    if name == "aesCbcEncrypt":
        return _b64encode(aes_cbc_encrypt(_to_bytes(_arg(args, 0)), _to_bytes(_arg(args, 1)), _to_bytes(_arg(args, 2))))
    if name == "aesCbcDecrypt":
        return _decode_utf8(aes_cbc_decrypt(_cipher_bytes(_arg(args, 0)), _to_bytes(_arg(args, 1)), _to_bytes(_arg(args, 2))))
    if name == "desEcbEncrypt":
        return _b64encode(des_ecb_encrypt(_to_bytes(_arg(args, 0)), _to_bytes(_arg(args, 1))))
    if name == "desEcbDecrypt":
        return _decode_utf8(des_ecb_decrypt(_cipher_bytes(_arg(args, 0)), _to_bytes(_arg(args, 1))))
    if name == "desCbcEncrypt":
        return _b64encode(des_cbc_encrypt(_to_bytes(_arg(args, 0)), _to_bytes(_arg(args, 1)), _to_bytes(_arg(args, 2))))
    if name == "desCbcDecrypt":
        return _decode_utf8(des_cbc_decrypt(_cipher_bytes(_arg(args, 0)), _to_bytes(_arg(args, 1)), _to_bytes(_arg(args, 2))))
    if name == "tripleDesEcbEncrypt":
        return _b64encode(triple_des_ecb_encrypt(_to_bytes(_arg(args, 0)), _to_bytes(_arg(args, 1))))
    if name == "tripleDesEcbDecrypt":
        return _decode_utf8(triple_des_ecb_decrypt(_cipher_bytes(_arg(args, 0)), _to_bytes(_arg(args, 1))))
    if name == "tripleDesCbcEncrypt":
        return _b64encode(triple_des_cbc_encrypt(_to_bytes(_arg(args, 0)), _to_bytes(_arg(args, 1)), _to_bytes(_arg(args, 2))))
    if name == "tripleDesCbcDecrypt":
        return _decode_utf8(triple_des_cbc_decrypt(_cipher_bytes(_arg(args, 0)), _to_bytes(_arg(args, 1)), _to_bytes(_arg(args, 2))))
    if name == "rsaEncrypt":
        return _b64encode(rsa_encrypt(_to_bytes(_arg(args, 0)), _cipher_bytes(_arg(args, 1))))
    raise ExprError(f"未知函数：{name}")


# ── 对外 API ──

def eval_expr(source, env=None, defs=None, captcha_models=None):
    """真实求值一条表达式。env 为变量字典，defs 为 {名称: 表达式源码}。"""
    evaluator = Evaluator(defs or {}, captcha_models=captcha_models)
    return evaluator.eval(parse(source), dict(env or {}))


def free_variables(source):
    """返回表达式引用的自由变量名（扣除 lambda 参数与 let 绑定），用于静态可用性分析。"""
    root = parse(source)
    bound = set()
    free = set()

    def walk(node, local):
        kind = node[0]
        if kind == "ident":
            if node[1] not in local and node[1] not in BUILTIN_NAMES and node[1] not in ("true", "false", "null", "fn"):
                free.add(node[1])
        elif kind == "lambda":
            walk(node[2], local | set(node[1]))
        elif kind == "let":
            walk(node[2], local)
            walk(node[3], local | {node[1]})
        elif kind == "array":
            for x in node[1]:
                walk(x, local)
        elif kind == "object":
            for _, v in node[1]:
                walk(v, local)
        elif kind == "block":
            for s in node[1]:
                walk(s, local)
        elif kind == "index":
            walk(node[1], local)
            walk(node[2], local)
        elif kind == "call":
            walk(node[1], local)
            for a in node[2]:
                walk(a, local)
        elif kind == "unary":
            walk(node[2], local)
        elif kind == "binary":
            walk(node[2], local)
            walk(node[3], local)
        elif kind == "ternary":
            walk(node[1], local)
            walk(node[2], local)
            walk(node[3], local)

    walk(root, bound)
    return free


def _canonical(value):
    """把求值结果转成可比较的规范 JSON 结构。"""
    if isinstance(value, (_Closure, _Builtin)):
        return "<callable>"
    if isinstance(value, dict):
        return {k: _canonical(v) for k, v in value.items()}
    if isinstance(value, list):
        return [_canonical(x) for x in value]
    if isinstance(value, bool):
        return value
    if isinstance(value, (int, float)):
        return value
    if value is None:
        return None
    return to_text(value)


def main(argv):
    args = [a for a in argv if not a.startswith("--")]
    env = {}
    defs = {}
    if "--env" in argv:
        env = json.loads(argv[argv.index("--env") + 1])
    if "--defs" in argv:
        defs = json.loads(argv[argv.index("--defs") + 1])
    if not args:
        print("用法：python3 campus_expr.py '<表达式>' [--env JSON] [--defs JSON]", file=sys.stderr)
        return 2
    try:
        result = eval_expr(args[0], env, defs)
    except ExprError as e:
        print(f"ExprError: {e}", file=sys.stderr)
        return 1
    print(json.dumps(_canonical(result), ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))