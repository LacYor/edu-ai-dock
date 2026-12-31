#!/usr/bin/env python3
"""校验校园功能包 JSON（与 NexioSchedule CampusPackParser / CampusPackRuntime 关键约束保持一致）。

表达式校验不再靠静态猜测：本脚本导入 campus_expr.py（客户端 CampusExpr/CampusCrypto
的逐语义镜像，真实可跑），用真实解析器判定语法、用真实求值判定 row.weeks / row.sections
是否产出列表、用作用域自由变量分析检查各阶段表达式引用的变量是否在运行时环境中可用、
用 AST 核对 captcha() 引用的模型是否已声明，并校验 linear_char 权重数量/编码与 index.json
分类字段；同时对审核高频误用给出提示/报错（顶层 sessionExpired、prepare 输出与 defs 同名遮蔽、
timeSlots 槽位缺 end、sessionExpired 仅凭 csrftoken 判断等）。campus_expr.py 为镜像文件，由维护者随客户端引擎同步，功能包作者不可修改。

用法：
    python3 validate_pack.py                 # 校验 index.json 与 packs/ 下所有包
    python3 validate_pack.py packs/x/standard.json    # 只校验指定包
    python3 validate_pack.py --index-only    # 只校验 index.json
"""
import base64
import argparse
import math
import re
import struct
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import campus_expr
from tools.contracts import extension_specs, CAP_KEYS, SERVICES, VERSION, display, generate, load, ROOT, web_login_approvals

ID_RE = re.compile(r"^[a-z0-9][a-z0-9_-]{0,63}$")
FIELD_KEY_RE = re.compile(r"^[A-Za-z_][A-Za-z0-9_]{0,31}$")
DEF_NAME_RE = re.compile(r"^[A-Za-z_][A-Za-z0-9_]{0,63}$")
METHODS = {"GET", "POST", "PUT", "DELETE"}
CATEGORIES = {"school", "tool"}
ACTIVATIONS = {"linear", "relu", "leaky_relu", "sigmoid", "tanh"}
TOP_LEVEL_KEYS = {
    "protocol_version", "id", "name", "description", "version", "maintainer",
    "category", "fields", "prepare", "login", "webLogin", "defs", "captcha_models", "capabilities",
}
# 与 CampusWebLogin 的目录格式和学校域分组一致。
WEB_DIRECTORY = re.compile(r"https://[a-z0-9-]+\.([a-z0-9-]+\.edu\.cn)/(?:[a-zA-Z0-9_-]+/)*")

# 运行时注入的变量（与 CampusPackRuntime stepEnv 一致）：响应体/最终地址/状态码
RUNTIME_VARS = {"body", "finalUrl", "httpStatus"}
# 其他由运行时按阶段写入环境的变量（请求层/课表解析/记录分页）
DYNAMIC_VARS = RUNTIME_VARS | {"cookies", "week", "page", "pageSize", "maxSections", "row"}
# contains(变量, '字面量') 的第二参数字面量（用于 HTML/JS 片段空格敏感提醒）
CONTAINS_LITERAL_RE = re.compile(
    r"""contains\s*\(\s*[^,()]+?\s*,\s*('(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*")"""
)
_STR_LITERAL_RE = re.compile(r"'([^']*)'|\"([^\"]*)\"")
_ROW_KEY_RE = re.compile(
    r"""row\s*\[\s*(['"])(.*?)\1\s*\]|pick\s*\(\s*row\s*,\s*\[(.*?)\]"""
)


def html_fragment_literals(expr):
    """挑出 contains 里疑似 HTML/JS 结构片段的字面量（带括号引号或逗号引号相邻），
    这类用字面量匹配易因真实页面空格/换行不同而静默失败，建议改容空格正则。"""
    hits = []
    for m in CONTAINS_LITERAL_RE.finditer(expr):
        lit = m.group(1)[1:-1]
        if re.search(r"\([^)]*[\"']", lit) or re.search(r"[\"']\s*,\s*[\"']", lit):
            hits.append(lit)
    return hits


def is_nonempty_str(v):
    return isinstance(v, str) and v.strip() != ""


def json_file_hygiene(path: Path):
    """仓库文件统一为 UTF-8 无 BOM、LF 换行、末尾带换行。"""
    problems = []
    try:
        raw = path.read_bytes()
    except OSError:
        return problems
    if raw.startswith(b"\xef\xbb\xbf"):
        problems.append("文件包含 UTF-8 BOM")
    if b"\r\n" in raw:
        problems.append("文件使用 CRLF 换行，请统一为 LF")
    if raw and not raw.endswith(b"\n"):
        problems.append("文件末尾缺少换行")
    return problems


def weights_nonfinite(data, dtype):
    """检查解码后的权重是否含 NaN/Inf，返回错误信息或 None。"""
    fmt = "<e" if dtype == "float16" else "<f"
    size = 2 if dtype == "float16" else 4
    try:
        for (v,) in struct.iter_unpack(fmt, data[: len(data) // size * size]):
            if not math.isfinite(v):
                return True
    except Exception:
        return False
    return False


def _collect_declared_names(node, outputs, vars_):
    """递归收集包内所有步骤 outputs 与 request.vars 声明的变量名。"""
    if isinstance(node, dict):
        out = node.get("outputs")
        if isinstance(out, dict):
            outputs.update(k for k in out if isinstance(k, str))
        elif isinstance(out, list):
            for pair in out:
                if isinstance(pair, list) and len(pair) == 2 and isinstance(pair[0], str):
                    outputs.add(pair[0])
        v = node.get("vars")
        if isinstance(v, dict):
            vars_.update(k for k in v if isinstance(k, str))
        elif isinstance(v, list):
            for pair in v:
                if isinstance(pair, list) and len(pair) == 2 and isinstance(pair[0], str):
                    vars_.add(pair[0])
        for value in node.values():
            _collect_declared_names(value, outputs, vars_)
    elif isinstance(node, list):
        for item in node:
            _collect_declared_names(item, outputs, vars_)


def _collect_output_sources(node, sources):
    """收集 outputs 变量名 -> 表达式源码，供 timeSlots 等静态依赖分析使用。"""
    if isinstance(node, dict):
        out = node.get("outputs")
        if isinstance(out, dict):
            items = out.items()
        elif isinstance(out, list):
            items = [
                (p[0], p[1]) for p in out
                if isinstance(p, list) and len(p) == 2 and isinstance(p[0], str) and isinstance(p[1], str)
            ]
        else:
            items = []
        for name, src in items:
            if isinstance(name, str) and isinstance(src, str):
                sources.setdefault(name, []).append(src)
        for value in node.values():
            _collect_output_sources(value, sources)
    elif isinstance(node, list):
        for item in node:
            _collect_output_sources(item, sources)


def _walk_ast(node, *, skip_bound=None):
    """遍历 campus_expr.parse 返回的 AST（node 为 (kind, ...) 元组）。"""
    if not isinstance(node, tuple) or not node:
        return
    yield node
    kind = node[0]
    children = []
    if kind == "array":
        children = node[1]
    elif kind == "lambda":
        if skip_bound not in node[1]:
            children = [node[2]]
    elif kind == "index":
        children = [node[1], node[2]]
    elif kind == "call":
        children = [node[1]] + list(node[2])
    elif kind == "unary":
        children = [node[2]]
    elif kind == "binary":
        children = [node[2], node[3]]
    elif kind == "ternary":
        children = [node[1], node[2], node[3]]
    elif kind == "let":
        children = [node[2]] if node[1] == skip_bound else [node[2], node[3]]
    elif kind == "object":
        children = [v for _, v in node[1]]
    elif kind == "block":
        children = list(node[1])
    for child in children:
        yield from _walk_ast(child, skip_bound=skip_bound)


class Checker:
    def __init__(self, path: Path, data: dict, errors: list, warnings: list, profile=None, root=ROOT):
        self.root = root
        self.path = path
        self.location = f"{path} authProfiles.{profile}" if profile else str(path)
        self.data = data
        self.errors = errors
        self.warnings = warnings
        self.def_names = set()
        self.defs_src = {}
        self.field_keys = set()
        self.captcha_names = set()
        self.all_output_names = set()
        self._parsed_exprs = []
        self._html_warned = set()
        self._shadow_warned = set()
        self.output_sources = {}
        self.def_refs = {}
        self.extension = path.name == "extension.json"
        self.query_keys = None
        self.def_query_keys = {}

    def check_query_keys(self, where, keys):
        if self.query_keys is not None:
            for key in sorted(keys - self.query_keys):
                self.err(f"QUERY_UNKNOWN {where} 引用了未声明的查询参数：{key}")

    def check_dependencies(self, where, free, allowed):
        """defs 延迟求值，调用点必须能提供传递依赖。"""
        checked = set()
        def visit(key, chain):
            if key in allowed:
                return
            if key in chain:
                self.err(f"EXPR_CYCLE {where} 循环引用：" + " → ".join(chain + [key]))
                return
            if key in checked:
                return
            checked.add(key)
            if key not in self.def_refs:
                if key not in allowed:
                    self.err(f"EXPR_SCOPE {where} 未定义：" + " → ".join(chain + [key]))
                return
            self.check_query_keys(f"{where} → defs.{key}", self.def_query_keys.get(key, set()))
            for dep in sorted(self.def_refs[key]):
                visit(dep, chain + [key])
        for name in sorted(free & self.def_names):
            visit(name, [])

    def err(self, msg):
        self.errors.append(f"{self.location}: {msg}")

    def warn(self, msg):
        self.warnings.append(f"{self.location}: {msg}")

    def expr(self, value, where, allowed=None):
        if not is_nonempty_str(value):
            return
        # 真实解析器判定语法（与引擎一致：整数字面量、字符串转义、括号配平等）
        try:
            root = campus_expr.parse(value)
        except campus_expr.ExprError as e:
            self.err(f"{where} 表达式语法错误：{e}")
            return
        except Exception as e:
            self.err(f"{where} 表达式解析异常：{type(e).__name__}: {e}")
            return
        self._parsed_exprs.append((root, where))
        if allowed is not None:
            try:
                free = campus_expr.free_variables(value)
            except Exception:
                free = set()
            if self.extension and "query" in free:
                # 只核对直接索引的字面量，跳过 let / fn 内同名局部变量。
                keys = {node[2][1] for node in _walk_ast(root, skip_bound="query")
                        if node[0] == "index" and node[1] == ("ident", "query")
                        and node[2][0] == "lit" and isinstance(node[2][1], str)}
                if where.startswith("defs."):
                    self.def_query_keys[where[5:]] = keys
                else:
                    self.check_query_keys(where, keys)
            if not where.startswith("defs."):
                self.check_dependencies(where, free, allowed)
            for name in sorted(free - allowed - self.def_names):
                self.err(f"{where} 引用了当前作用域未定义的变量：{name}")
        for lit in html_fragment_literals(value):
            if lit not in self._html_warned:
                self._html_warned.add(lit)
                self.warn(f"{where} contains 字面量 {lit!r} 疑似 HTML/JS 片段，建议改容空格正则（regexFirst + \\s*），真实页面空格/换行可能不一致")
        self._check_expr_pitfalls(root, where)

    def _check_expr_pitfalls(self, root, where):
        for node in _walk_ast(root):
            if not isinstance(node, tuple) or node[0] != "call":
                continue
            callee, args = node[1], node[2]
            if not isinstance(callee, tuple) or callee[0] != "ident":
                continue
            fn_name = callee[1]
            if fn_name in ("max", "min") and len(args) != 2:
                self.err(f"{where} 调用 {fn_name}() 需要恰好 2 个整数参数（收到 {len(args)} 个）；不支持直接传数组")
            elif fn_name == "has" and args:
                first = args[0]
                if isinstance(first, tuple) and first[0] == "ident" and first[1] in ("body", "row"):
                    self.warn(f"{where} 调用 has({first[1]}, ...)：has() 仅用于数组成员判断，若检查对象键请改用 {first[1]}['key'] != null")
            elif fn_name == "reverse" and args:
                first = args[0]
                if isinstance(first, tuple) and first[0] == "ident" and first[1].lower().endswith(("list", "rows", "options", "items")):
                    self.warn(f"{where} 调用 reverse({first[1]})：reverse() 仅支持字符串反转，若反转数组请改用 map(range(0, len(a)), fn(i) {{ a[len(a) - 1 - i] }})")

    def _eval_row_shapes(self, expr):
        """用几种典型行字段形状真实求值；仅当所有可求值样例都不是目标类型时才判错。
        行数据格式未知，单一样例会误报（如 sections 期望 '1-2' 字符串、weeks 期望列表）。"""
        keys = []
        for m in _ROW_KEY_RE.finditer(expr):
            if m.group(2) is not None:
                names = [m.group(2)]
            else:
                names = [a or b for a, b in _STR_LITERAL_RE.findall(m.group(3) or "")]
            for name in names:
                if name and name not in keys:
                    keys.append(name)
        if not keys:
            keys = list(dict.fromkeys(a or b for a, b in _STR_LITERAL_RE.findall(expr)))
        shapes = [
            {k: "1-2" for k in keys},
            {k: [1, 2] for k in keys},
            {k: ("1" if i % 2 == 0 else "2") for i, k in enumerate(keys)},
            {k: ("2" if i % 2 == 0 else "1") for i, k in enumerate(keys)},
            {k: str(i + 1) for i, k in enumerate(keys)},
            {k: "1" for k in keys},
        ]
        results = []
        for row in shapes:
            env = {"row": row, "body": "", "finalUrl": "", "httpStatus": 200,
                   "week": 1, "page": 1, "pageSize": 100, "maxSections": 12}
            env.update({k: "1" for k in self.field_keys})
            try:
                results.append(campus_expr.eval_expr(expr, env, self.defs_src,
                                                     captcha_models=self.captcha_names))
            except Exception:
                continue
        return results

    def weeks_yields_list(self, expr):
        """用样例 row 真实求值 row.weeks，判断结果是否为列表。
        引擎按 `as? List<*> ?: emptyList` 消费：非列表（如 pick 直接返回字符串）会被静默丢弃。
        weekRanges(pick(...)) 仍产出列表，合法；样例数据不足以求值时不报错。"""
        results = self._eval_row_shapes(expr)
        if not results:
            return True
        return any(isinstance(v, list) for v in results)

    def sections_yields_list(self, expr):
        """用样例 row 真实求值 row.sections；引擎按 List 取前两节，非列表或不足两项会静默丢课。"""
        results = self._eval_row_shapes(expr)
        if not results:
            return True
        return any(isinstance(v, list) and len(v) >= 2 for v in results)

    def req_expr(self, obj, key, where, required=True):
        v = obj.get(key)
        if v is None:
            if required:
                self.err(f"{where} 缺少表达式字段 {key}")
            return
        if not is_nonempty_str(v):
            self.err(f"{where}.{key} 必须是非空字符串表达式")

    def check_web_login(self, fields):
        web = self.data["webLogin"]
        if not isinstance(web, dict) or set(web) != {"entry", "guide"}:
            self.err("webLogin 需要且仅允许 entry 和 guide")
            return
        if not display(web["guide"]):
            self.err("webLogin.guide 必须为非空文案或语言对象")
        if self.data.get("login") is not None:
            self.err("webLogin 与 login 不能并用")
        steps = self.data.get("prepare")
        if not (isinstance(steps, list) and steps and isinstance(steps[0], dict)
                and is_nonempty_str(steps[0].get("check"))):
            self.err("webLogin 需要 prepare[0].check 验证教务会话")
        for key, kind in (("cookie", "secret"), ("baseUrl", "url")):
            field = fields.get(key, {})
            if str(field.get("kind", "")).strip().lower() != kind or not field.get("required", True):
                self.err(f"webLogin 需要必填的 {key} 字段（{kind}）")
        url = fields.get("baseUrl", {}).get("default")
        target = WEB_DIRECTORY.fullmatch(url) if isinstance(url, str) else None
        entry = WEB_DIRECTORY.fullmatch(web["entry"]) if isinstance(web["entry"], str) else None
        if entry and target and entry[1] == target[1]:
            return
        approvals = web_login_approvals(load(self.root / "catalog.json"))
        if approvals.get(self.data.get("id")) != {"entry": web["entry"], "target": url}:
            self.err("webLogin.entry 与 baseUrl.default 须为同校 .edu.cn 的 HTTPS 目录或与索引登记的地址对完全一致")

    def check_request(self, req, where, base_allowed):
        if not isinstance(req, dict):
            self.err(f"{where} 缺少 request 对象")
            return
        req_allowed = set(base_allowed) | {"cookies"}
        local_vars = set()
        raw_vars = req.get("vars")
        if raw_vars is not None:
            if isinstance(raw_vars, dict):
                for k, v in raw_vars.items():
                    if not isinstance(v, str):
                        self.err(f"{where}.request.vars.{k} 必须是表达式字符串")
                    else:
                        self.expr(v, f"{where}.request.vars.{k}", req_allowed | local_vars)
                    if isinstance(k, str):
                        local_vars.add(k)
            elif isinstance(raw_vars, list):
                for i, pair in enumerate(raw_vars):
                    if not (isinstance(pair, list) and len(pair) == 2 and isinstance(pair[0], str) and isinstance(pair[1], str)):
                        self.err(f"{where}.request.vars[{i}] 必须是 [\"名\", \"表达式\"]")
                    else:
                        self.expr(pair[1], f"{where}.request.vars[{i}][1]", req_allowed | local_vars)
                        local_vars.add(pair[0])
            else:
                self.err(f"{where}.request.vars 必须是对象或数组")
        allowed = req_allowed | local_vars
        self.req_expr(req, "url", f"{where}.request")
        self.expr(req.get("url"), f"{where}.request.url", allowed)
        method = str(req.get("method", "GET")).strip().upper() or "GET"
        if method not in METHODS:
            self.err(f"{where}.request.method 不支持：{method}")
        elif self.extension and where.startswith("capabilities[") and method not in ("GET", "POST"):
            self.err(f"{where}.request.method 拓展查询只支持 GET 或 POST")
        if method in ("POST", "PUT", "DELETE"):
            body = req.get("body")
            has_body = (isinstance(body, dict) and len(body) > 0) or (isinstance(body, list) and len(body) > 0)
            has_body_json = is_nonempty_str(req.get("bodyJson"))
            if not has_body and not has_body_json:
                self.err(f"{where}.request 是 {method} 但缺少非空 body/bodyJson：客户端 OkHttp 会报 method {method} must have a request body")
        for k in ("raw", "binary", "manualRedirect", "acceptHttpError"):
            if k in req and not isinstance(req[k], bool):
                self.err(f"{where}.request.{k} 必须是 true/false")
        if req.get("bodyJson") and req.get("body"):
            self.err(f"REQ_BODY_CONFLICT {where} body 与 bodyJson 不能并用")
        if "bodyJson" in req and req["bodyJson"] is not None:
            if not is_nonempty_str(req["bodyJson"]):
                self.err(f"{where}.request.bodyJson 必须是非空字符串表达式")
            else:
                self.expr(req["bodyJson"], f"{where}.request.bodyJson", allowed)
                if method == "GET":
                    self.err(f"{where}.request.bodyJson 仅支持非 GET 请求")
                if "json" not in str(req.get("contentType", "")).lower():
                    self.err(f"{where}.request.bodyJson 需要 contentType 含 json")
        for key in ("body", "headers"):
            val = req.get(key)
            if val is None:
                continue
            if key == "headers" and "webLogin" in self.data and isinstance(val, (dict, list)):
                names = val.keys() if isinstance(val, dict) else [
                    pair[0] for pair in val if isinstance(pair, list) and pair
                ]
                if any(str(name).strip().lower() == "cookie" for name in names):
                    self.err(f"{where}.request.headers 在 webLogin 模式下禁止显式设置 Cookie")
            if isinstance(val, dict):
                for k, v in val.items():
                    if not isinstance(v, str):
                        self.err(f"{where}.request.{key}.{k} 必须是表达式字符串")
                    else:
                        self.expr(v, f"{where}.request.{key}.{k}", allowed)
            elif isinstance(val, list):
                for i, pair in enumerate(val):
                    if not (isinstance(pair, list) and len(pair) == 2 and isinstance(pair[0], str) and isinstance(pair[1], str)):
                        self.err(f"{where}.request.{key}[{i}] 必须是 [\"名\", \"表达式\"]")
                    else:
                        self.expr(pair[1], f"{where}.request.{key}[{i}][1]", allowed)
            else:
                self.err(f"{where}.request.{key} 必须是对象或数组")

    def check_steps(self, steps, where, require_effect, base_allowed):
        if steps is None:
            return set(base_allowed)
        if not isinstance(steps, list):
            self.err(f"{where} 必须是数组")
            return set(base_allowed)
        env = set(base_allowed)
        for i, step in enumerate(steps):
            w = f"{where}[{i}]"
            if not isinstance(step, dict):
                self.err(f"{w} 必须是对象")
                continue
            self.check_request(step.get("request"), w, env)
            outputs = step.get("outputs")
            out_items = []
            if outputs is not None:
                if isinstance(outputs, dict):
                    ok = all(isinstance(v, str) for v in outputs.values())
                    if ok:
                        for k, v in outputs.items():
                            out_items.append((k, v, f"{w}.outputs.{k}"))
                elif isinstance(outputs, list):
                    ok = all(isinstance(p, list) and len(p) == 2 and all(isinstance(x, str) for x in p) for p in outputs)
                    if ok:
                        for j, p in enumerate(outputs):
                            out_items.append((p[0], p[1], f"{w}.outputs[{j}][1]"))
                else:
                    ok = False
                if not ok:
                    self.err(f"{w}.outputs 格式不合法")
                    out_items = []
            step_env = env | RUNTIME_VARS
            out_so_far = set()
            for name, src, label in out_items:
                self.expr(src, label, step_env | out_so_far)
                if "prepare" in where and name in self.def_names and is_nonempty_str(src):
                    try:
                        free = campus_expr.free_variables(src)
                    except Exception:
                        free = set()
                    if name in free and name not in self._shadow_warned:
                        self._shadow_warned.add(name)
                        self.warn(
                            f"{label} 输出变量 {name} 与 defs 同名且在表达式中引用自身；"
                            f"fallback 重跑 prepare 时环境优先可能沿用上一候选旧值，建议改用不同变量名或直接展开表达式"
                        )
                out_so_far.add(name)
            has_outputs = bool(outputs)
            has_check = is_nonempty_str(step.get("check"))
            if require_effect and not has_outputs and not has_check:
                self.err(f"{w} 需要至少一个 outputs 或 check")
            out_names = set(out_so_far)
            for k in ("check", "message"):
                if k in step and step[k] is not None and not is_nonempty_str(step[k]):
                    self.err(f"{w}.{k} 必须是非空表达式字符串")
                elif k in step:
                    # check/message 先于本步 outputs 求值；这里把 out_names 加入可解析作用域，
                    # 由下方专门给出「引用了本步 outputs」的清晰报错，避免重复报未知变量。
                    self.expr(step[k], f"{w}.{k}", step_env | out_names if k == "check" else step_env)
            # check 先于本步 outputs 求值：仅当某变量「只」由本步 outputs 产出、
            # 且不是字段/defs/前序 outputs/运行时变量时，才是真错误（自由变量分析，排除 lambda/let 绑定）。
            chk = step.get("check")
            if is_nonempty_str(chk) and out_names:
                try:
                    free = campus_expr.free_variables(chk)
                except Exception:
                    free = set()
                for name in sorted((free & out_names) - step_env - self.def_names):
                    self.err(f"{w}.check 引用了本步 outputs 变量 {name}：check 先于 outputs 求值，此时取不到该值")
            env |= out_names
        return env

    def check_time_slots_schema(self, expr, where):
        """沿 timeSlots 表达式引用的 defs / prepare outputs 查找作息对象字面量，
        确认没有只写 start/startTime 而漏掉 end/endTime（客户端会整条丢弃）。"""
        if not is_nonempty_str(expr):
            return
        queue = [expr]
        seen = set()
        while queue:
            src = queue.pop()
            if src in seen:
                continue
            seen.add(src)
            try:
                root = campus_expr.parse(src)
            except Exception:
                continue
            for node in _walk_ast(root):
                if isinstance(node, tuple) and node and node[0] == "object":
                    keys = {k for k, _ in node[1] if isinstance(k, str)}
                    has_start = bool(keys & {"start", "startTime"})
                    has_end = bool(keys & {"end", "endTime"})
                    if has_start and not has_end and (keys & {"number", "indexNo", "start", "startTime"}):
                        self.err(
                            f"{where} 的作息槽位对象只有 start 缺少 end："
                            f"客户端 parseTimeSlots 会丢弃该节次，请输出 {{number, start, end}} 且为 HH:mm、end > start"
                        )
            try:
                free = campus_expr.free_variables(src)
            except Exception:
                free = set()
            for var in free:
                if var in self.defs_src:
                    queue.append(self.defs_src[var])
                for dep in self.output_sources.get(var, []):
                    queue.append(dep)

    def check_timetable(self, cap, where, base_env):
        once = bool(cap.get("once", False))
        self.check_request(cap.get("request"), where, set(base_env) | {"week"})
        if "startDate" in cap and not is_nonempty_str(cap.get("startDate")):
            self.err(f"{where}.startDate 必须是非空表达式字符串（可选，输出 YYYY-MM-DD）")
        if "timeSlots" in cap and not is_nonempty_str(cap.get("timeSlots")):
            self.err(f"{where}.timeSlots 必须是非空表达式字符串（可选，输出作息时间列表）")
        for k in ("term", "maxSections"):
            self.req_expr(cap, k, where)
        if "totalWeeks" in cap and not is_nonempty_str(cap.get("totalWeeks")):
            self.err(f"{where}.totalWeeks 必须是非空表达式字符串（可选，once 模式省略时按课程周次推断）")
        days = cap.get("days")
        rows = cap.get("rows")
        has_days = isinstance(days, list) and len(days) > 0
        has_rows = is_nonempty_str(rows)
        if has_days == has_rows:
            self.err(f"{where} 必须二选一：days（天桶数组）或 rows（平铺行表达式）")
        if has_days:
            if len(days) > 7 or not all(isinstance(d, str) and d.strip() for d in days):
                self.err(f"{where}.days 必须是最多 7 个非空字符串")
        row = cap.get("row")
        if not isinstance(row, dict):
            self.err(f"{where} 缺少 row 对象")
            return
        for k in ("name", "code", "sections"):
            self.req_expr(row, k, f"{where}.row")
        allowed_row_keys = {"name", "code", "group", "teacher", "room", "sections", "note", "day", "weeks", "startTime", "endTime"}
        for k in ("group", "teacher", "room", "note", "day", "weeks", "startTime", "endTime"):
            if k in row:
                self.req_expr(row, k, f"{where}.row", required=False)
        for k in row.keys():
            if k not in allowed_row_keys:
                self.warn(f"{where}.row 包含未知字段会被旧客户端忽略：{k}")
        if ("startTime" in row) != ("endTime" in row):
            self.err(f"{where}.row.startTime 与 endTime 建议成对声明")
        # 与 CampusPackRuntime.syncTimetable 各表达式求值环境对齐（含 httpStatus/finalUrl）
        first_env = set(base_env) | RUNTIME_VARS | {"week"}
        non_once_env = set(base_env) | RUNTIME_VARS | {"week", "maxSections"}
        row_env = set(base_env) | RUNTIME_VARS | {"maxSections", "row"}
        if not once:
            row_env |= {"week"}
        cap_scopes = {
            "totalWeeks": first_env,
            "term": first_env,
            "maxSections": first_env,
            "startDate": first_env,
            "timeSlots": first_env,
            "weekNumber": non_once_env,
            "rows": non_once_env,
        }
        for k in ("check", "message"):
            if k in cap:
                self.req_expr(cap, k, where)
                self.expr(cap[k], f"{where}.{k}", first_env)
        for k, scope in cap_scopes.items():
            self.expr(cap.get(k), f"{where}.{k}", scope)
        self.check_time_slots_schema(cap.get("timeSlots"), f"{where}.timeSlots")
        for k in ("name", "code", "group", "teacher", "room", "note", "day", "weeks", "sections", "startTime", "endTime"):
            self.expr(row.get(k), f"{where}.row.{k}", row_env)
        sections_expr = row.get("sections")
        if is_nonempty_str(sections_expr) and not self.sections_yields_list(sections_expr):
            self.err(f"{where}.row.sections 真实求值结果不是长度≥2的列表（引擎按 List 取前两节，非列表/过短会静默丢弃课程）")
        weeks_expr = row.get("weeks")
        if is_nonempty_str(weeks_expr) and not self.weeks_yields_list(weeks_expr):
            self.err(f"{where}.row.weeks 真实求值结果不是列表（引擎按 List 消费，非列表会静默丢弃课程）；"
                     f"如取周次文本请用 weekRanges(pick(row,[...]))，取列表字段直接 row['weeks']，不要用 pick 直接返回字符串")
        if has_rows and not is_nonempty_str(row.get("day")):
            self.err(f"{where} 平铺模式（rows）需要 row.day")
        if once:
            if not has_rows or not is_nonempty_str(row.get("weeks")):
                self.err(f"{where} once 模式需要 rows 与 row.weeks")
        elif not is_nonempty_str(cap.get("totalWeeks")):
            self.err(f"{where} 非 once 模式需要 totalWeeks")
        # 表达式之外的约束：属性类型
        for k in ("once", "probe", "mergeAdjacent"):
            if k in cap and not isinstance(cap[k], bool):
                self.err(f"{where}.{k} 必须是 true/false")
        if "fallback" in cap and cap["fallback"] is not None:
            fb = cap["fallback"]
            if not isinstance(fb, dict):
                self.err(f"{where}.fallback 必须是对象")
            else:
                if not once:
                    self.err(f"{where}.fallback 仅支持 once 模式（非 once 模式按周查询，不需要空结果回退）")
                if not is_nonempty_str(fb.get("candidates")):
                    self.err(f"{where}.fallback 缺少 candidates 表达式（返回候选学期变量对象列表）")
                else:
                    self.expr(fb["candidates"], f"{where}.fallback.candidates", first_env)
                max_tries = fb.get("maxTries", 4)
                if isinstance(max_tries, bool) or not isinstance(max_tries, int) or not 1 <= max_tries <= 12:
                    self.err(f"{where}.fallback.maxTries 必须是 1-12 的整数")

    def check_option_sources(self, params, where, env):
        for param in params:
            if "optionsSource" not in param:
                continue
            source = param["optionsSource"]
            path = f"{where}.parameters[{param['key']}].optionsSource"
            # 只有 dependsOn 的值变化才会触发重新加载。
            self.query_keys = set(source.get("dependsOn", []))
            self.check_request(source, path, env)
            for field in ("check", "rows", "value", "label"):
                allowed = env | RUNTIME_VARS
                if field in ("value", "label"):
                    allowed.add("row")
                self.expr(source.get(field), f"{path}.{field}", allowed)

    def check_records(self, cap, where, base_env):
        pg = cap.get("pagination")
        if pg is not None and not isinstance(pg, dict):
            self.err(f"{where}.pagination 必须是对象")
            pg = None
        if isinstance(pg, dict):
            size = pg.get("size", 100)
            if isinstance(size, bool) or not isinstance(size, int) or not 1 <= size <= 500:
                self.err(f"{where}.pagination.size 必须是 1-500 的整数")
            max_pages = pg.get("maxPages", 20)
            if isinstance(max_pages, bool) or not isinstance(max_pages, int) or not 1 <= max_pages <= 100:
                self.err(f"{where}.pagination.maxPages 必须是 1-100 的整数")
            if "total" in pg and pg["total"] is not None and not is_nonempty_str(pg["total"]):
                self.err(f"{where}.pagination.total 必须是非空表达式字符串")
        # 能力级 prepare 先执行，outputs 进入后续 request/rows/columns 环境
        env = self.check_steps(cap.get("prepare"), f"{where}.prepare", require_effect=True,
                               base_allowed=set(base_env))
        if self.extension:
            self.check_option_sources(cap.get("parameters", []), where, env)
            self.query_keys = {p["key"] for p in cap.get("parameters", [])}
        request_env = set(env)
        if isinstance(pg, dict):
            request_env |= {"page", "pageSize"}
        self.check_request(cap.get("request"), where, request_env)
        body_env = request_env | RUNTIME_VARS
        self.req_expr(cap, "rows", where)
        self.expr(cap.get("rows"), f"{where}.rows", body_env)
        row_title = cap.get("rowTitle")
        if not is_nonempty_str(row_title):
            self.err(f"{where} 缺少 rowTitle 表达式")
        else:
            self.expr(row_title, f"{where}.rowTitle", body_env | {"row"})
        cols = cap.get("columns")
        if not isinstance(cols, list) or len(cols) == 0:
            self.err(f"{where} 缺少 columns 数组")
        else:
            keys = set()
            for i, col in enumerate(cols):
                if not isinstance(col, dict):
                    self.err(f"{where}.columns[{i}] 必须是对象")
                    continue
                if not is_nonempty_str(col.get("expr")):
                    self.err(f"{where}.columns[{i}] 缺少 expr")
                else:
                    self.expr(col["expr"], f"{where}.columns[{i}].expr", body_env | {"row"})
                if "key" in col and not isinstance(col["key"], str):
                    self.err(f"{where}.columns[{i}].key 必须是字符串")
                elif col.get("key"):
                    if col["key"] in keys:
                        self.err(f"{where}.columns[{i}] 语义键重复")
                    keys.add(col["key"])
        if isinstance(pg, dict) and "total" in pg and pg["total"] is not None:
            if is_nonempty_str(pg["total"]):
                self.expr(pg["total"], f"{where}.pagination.total", body_env)
        for k in ("check", "message"):
            if k in cap and cap[k] is not None and not is_nonempty_str(cap[k]):
                self.err(f"{where}.{k} 必须是非空表达式字符串")
            elif k in cap:
                self.expr(cap[k], f"{where}.{k}", body_env)

    def check_cnn_captcha_model(self, where, m):
        """校验 `cnn_char` 模型结构，按与客户端 CampusCaptcha.kt 相同的尺寸推导核对权重数量。"""
        alphabet = m.get("alphabet") if isinstance(m.get("alphabet"), str) else ""
        char_count = m.get("char_count") if isinstance(m.get("char_count"), int) else 0
        split_slots = m.get("split_slots", False)
        if not isinstance(split_slots, bool):
            self.err(f"{where}.split_slots 必须是布尔值")
            split_slots = False
        input_w = m.get("input_width")
        input_h = m.get("input_height")
        if not isinstance(input_w, int) or not 8 <= input_w <= 512:
            self.err(f"{where}.input_width 必须是 8-512 的整数")
        if not isinstance(input_h, int) or not 8 <= input_h <= 512:
            self.err(f"{where}.input_height 必须是 8-512 的整数")
        layers = m.get("layers")
        if not isinstance(layers, list) or not layers:
            self.err(f"{where} 缺少 layers")
            return
        if len(layers) > 32:
            self.err(f"{where}.layers 不能超过 32 层")
            return
        if not isinstance(input_w, int) or not isinstance(input_h, int):
            return
        if input_w * input_h > 4_000_000:
            self.err(f"{where} 的输入尺寸过大")
            return
        channels, height, width = 1, input_h, input_w
        flattened, vector_size, output_size = False, 0, 0
        expected_floats = 0
        ok = True
        for i, layer in enumerate(layers):
            lw = f"{where}.layers[{i}]"
            if not isinstance(layer, dict):
                self.err(f"{lw} 必须是对象")
                ok = False
                continue
            op = str(layer.get("op", "")).strip().lower()
            if op == "conv":
                if flattened:
                    self.err(f"{lw} 卷积分层不能出现在 flatten 之后")
                    ok = False
                out_ch = layer.get("out_channels")
                kernel = layer.get("kernel")
                stride = layer.get("stride", 1)
                padding = layer.get("padding", 0)
                activation = str(layer.get("activation", "linear")).strip().lower() or "linear"
                if not isinstance(out_ch, int) or not 1 <= out_ch <= 256:
                    self.err(f"{lw}.out_channels 必须是 1-256 的整数")
                    ok = False
                if not isinstance(kernel, int) or not 1 <= kernel <= 7:
                    self.err(f"{lw}.kernel 必须是 1-7 的整数")
                    ok = False
                if not isinstance(stride, int) or not 1 <= stride <= 4 or not isinstance(padding, int) or not 0 <= padding <= 4:
                    self.err(f"{lw}.stride/padding 不合法")
                    ok = False
                if activation not in ACTIVATIONS:
                    self.err(f"{lw}.activation 不支持：{activation}")
                    ok = False
                if not ok:
                    return
                out_h = (height + 2 * padding - kernel) // stride + 1
                out_w = (width + 2 * padding - kernel) // stride + 1
                if out_h <= 0 or out_w <= 0:
                    self.err(f"{lw} 输出尺寸无效")
                    return
                expected_floats += out_ch * (channels * kernel * kernel + 1)
                channels, height, width = out_ch, out_h, out_w
            elif op in ("maxpool", "avgpool"):
                if flattened:
                    self.err(f"{lw} 池化层不能出现在 flatten 之后")
                    return
                size = layer.get("size")
                stride = layer.get("stride", 0)
                if isinstance(stride, int) and stride == 0:
                    stride = size
                if not isinstance(size, int) or not 1 <= size <= 4 or not isinstance(stride, int) or not 1 <= stride <= 4:
                    self.err(f"{lw}.size/stride 不合法")
                    return
                out_h = (height - size) // stride + 1
                out_w = (width - size) // stride + 1
                if out_h <= 0 or out_w <= 0:
                    self.err(f"{lw} 输出尺寸无效")
                    return
                height, width = out_h, out_w
            elif op == "global_pool":
                if flattened:
                    self.err(f"{lw} global_pool 不能出现在 flatten 之后")
                    return
                mode = str(layer.get("mode", "avg")).strip().lower() or "avg"
                if mode not in ("avg", "max"):
                    self.err(f"{lw}.mode 仅支持 avg / max")
                    return
                height, width = 1, 1
            elif op == "dropout":
                pass
            elif op == "flatten":
                if flattened:
                    self.err(f"{where} 重复 flatten")
                    return
                flattened = True
                vector_size = channels * height * width
            elif op == "dense":
                if not flattened:
                    self.err(f"{lw} dense 层前必须 flatten")
                    return
                out_size = layer.get("out_size")
                activation = str(layer.get("activation", "linear")).strip().lower() or "linear"
                if not isinstance(out_size, int) or not 1 <= out_size <= 1024:
                    self.err(f"{lw}.out_size 必须是 1-1024 的整数")
                    return
                if activation not in ACTIVATIONS:
                    self.err(f"{lw}.activation 不支持：{activation}")
                    return
                in_size = output_size if output_size > 0 else vector_size
                expected_floats += out_size * (in_size + 1)
                output_size = out_size
            else:
                self.err(f"{lw} 不支持的 op：{op or '空'}")
                return
        if not flattened:
            self.err(f"{where} 缺少 flatten 层")
            return
        expected_output = len(alphabet) if split_slots else char_count * len(alphabet)
        if output_size != expected_output:
            mode = "alphabet.length（split_slots 模式）" if split_slots else "char_count × alphabet.length"
            self.err(f"{where} 的输出维度不是 {mode}（期望 {expected_output}，实际 {output_size}）")
        raw = m.get("weights_base64")
        if not is_nonempty_str(raw):
            return
        try:
            data = base64.b64decode(raw, validate=True)
        except Exception:
            self.err(f"{where}.weights_base64 不是合法 base64")
            return
        dtype = str(m.get("weights_dtype", "float32")).strip().lower() or "float32"
        element_size = 2 if dtype == "float16" else 4
        if len(data) % element_size != 0:
            self.err(f"{where}.weights_base64 字节数不是 {element_size} 的倍数")
            return
        if len(data) > 4 * 1024 * 1024:
            self.err(f"{where}.weights_base64 超过 4MB")
            return
        actual = len(data) // element_size
        if actual != expected_floats:
            self.err(f"{where}.weights_base64 权重数量不匹配：期望 {expected_floats}，实际 {actual}")
        if weights_nonfinite(data, "float16" if dtype == "float16" else "float32"):
            self.err(f"{where}.weights_base64 包含 NaN/Inf")

    def check_linear_captcha_model(self, where, m, weights_dtype):
        raw = m.get("weights_base64")
        if not is_nonempty_str(raw):
            return
        try:
            data = base64.b64decode(raw, validate=True)
        except Exception:
            self.err(f"{where}.weights_base64 不是合法 base64")
            return
        if not data:
            self.err(f"{where}.weights_base64 为空")
            return
        if len(data) > 4 * 1024 * 1024:
            self.err(f"{where}.weights_base64 超过 4MB")
            return
        element_size = 2 if weights_dtype == "float16" else 4
        if len(data) % element_size != 0:
            self.err(f"{where}.weights_base64 字节数不是 {element_size} 的倍数")
            return
        alphabet = m.get("alphabet") if isinstance(m.get("alphabet"), str) else ""
        if not alphabet:
            return
        total = len(data) // element_size
        if total % len(alphabet) != 0:
            self.err(f"{where}.weights_base64 权重数量 {total} 不是 alphabet 长度 {len(alphabet)} 的整数倍")
        elif total // len(alphabet) < 2:
            self.err(f"{where}.weights_base64 权重过少（每类至少 2 个权重）")
        if weights_nonfinite(data, "float16" if weights_dtype == "float16" else "float32"):
            self.err(f"{where}.weights_base64 包含 NaN/Inf")

    def check_captcha_references(self):
        models = set(self.captcha_names)
        for root, where in self._parsed_exprs:
            for node in _walk_ast(root):
                if node[0] != "call":
                    continue
                callee, args = node[1], node[2]
                if not (isinstance(callee, tuple) and len(callee) == 2 and callee[0] == "ident" and callee[1] == "captcha"):
                    continue
                # 引擎：image == null 时直接返回空串，不查模型
                if not args:
                    continue
                if args[0][0] == "lit" and args[0][1] is None:
                    continue
                if len(args) >= 2:
                    model_node = args[1]
                    if model_node[0] == "lit":
                        requested = campus_expr.to_text(model_node[1]).strip()
                        if requested:
                            if requested not in models:
                                self.err(f"{where} captcha() 引用了未声明的验证码模型：{requested!r}")
                        elif len(models) != 1:
                            self.err(f"{where} captcha() 省略模型名时需恰好声明 1 个验证码模型（当前 {len(models)} 个）")
                    else:
                        if not models:
                            self.err(f"{where} captcha() 使用了动态模型名但未声明 captcha_models")
                        else:
                            self.warn(f"{where} captcha() 的模型名不是字符串字面量，无法静态核对")
                else:
                    if len(models) != 1:
                        self.err(f"{where} captcha() 省略模型名时需恰好声明 1 个验证码模型（当前 {len(models)} 个）")

    def check(self):
        d = self.data
        if not isinstance(d, dict):
            self.err("顶层必须是 JSON 对象")
            return
        try:
            size = self.path.stat().st_size
            if size > 1_048_576:
                self.err(f"包文件大小 {size} 字节超过客户端 MAX_DOWNLOAD_BYTES（1MB），会导致无法下载；请压缩或拆分大模型权重（如 weights_dtype: float16）")
        except OSError:
            pass
        for problem in json_file_hygiene(self.path):
            self.err(problem)
        if "sessionExpired" in d:
            self.err("sessionExpired 不能写在顶层：客户端只读取 login.sessionExpired；Cookie 模式无 login 时请用 prepare/能力请求的 acceptHttpError + check/message 处理登录失效")
        for key in sorted(set(d) - TOP_LEVEL_KEYS - {"sessionExpired"}):
            self.warn(f"未知顶层字段会被客户端忽略：{key}")
        self.output_sources.clear()
        _collect_output_sources(d, self.output_sources)
        pv = d.get("protocol_version")
        if not isinstance(pv, int) or pv != 2:
            self.err(f"protocol_version 必须为 2（当前 {pv!r}）")
        pid = d.get("id", "")
        if not isinstance(pid, str) or not ID_RE.match(pid):
            self.err(f"id 不合法：{pid!r}")
        elif self.path.name in ("standard.json", "extension.json") and self.path.parent.name != pid:
            self.err(f"文件名 {self.path.name} 必须与 id 一致：packs/{pid}/standard.json")
        if not isinstance(d.get("version"), str) or not VERSION.fullmatch(d["version"]):
            self.err("VERSION version 版本号需为三段数字")
        for key in ("name", "description"):
            if not display(d.get(key)):
                self.err(f"{key} 必须是非空文案或语言对象")
        if not is_nonempty_str(d.get("maintainer")) or "category" not in d or "fields" not in d:
            self.err("仓库包需显式提供 maintainer、category、fields")
        category = str(d.get("category", "school")).strip().lower() or "school"
        if category not in CATEGORIES:
            self.err(f"category 只能是 school 或 tool：{category}")
        if not isinstance(d.get("fields", []), list):
            self.err("fields 必须是数组")
        else:
            fields = {}
            for i, f in enumerate(d.get("fields", [])):
                if not isinstance(f, dict):
                    self.err(f"fields[{i}] 必须是对象")
                    continue
                key = f.get("key", "")
                if not isinstance(key, str) or not FIELD_KEY_RE.match(key):
                    self.err(f"fields[{i}].key 不合法：{key!r}")
                    continue
                if key in fields:
                    self.err(f"fields key 重复：{key}")
                fields[key] = f
                if isinstance(key, str) and FIELD_KEY_RE.match(key):
                    self.field_keys.add(key)
                kind = str(f.get("kind", "text")).strip().lower() or "text"
                if kind == "secret" and f.get("default", "") != "":
                    self.err(f"SECRET_DEFAULT fields[{i}] 密钥字段禁止预填")
                if kind not in ("text", "secret", "url"):
                    self.err(f"fields[{i}].kind 不支持：{kind}")
                if "required" in f and not isinstance(f["required"], bool):
                    self.err(f"fields[{i}].required 必须是 true/false")
            if "webLogin" in d:
                self.check_web_login(fields)

        outputs_all, vars_all = set(), set()
        _collect_declared_names(d, outputs_all, vars_all)
        self.all_output_names = outputs_all
        defs = d.get("defs")
        if self.extension and ("query" in self.field_keys | outputs_all | vars_all
                               or isinstance(defs, dict) and "query" in defs):
            self.err("query 是拓展查询参数的保留名，不能作为字段、定义、输出或请求变量")
        if defs is not None:
            if not isinstance(defs, dict):
                self.err("defs 必须是对象")
            else:
                self.def_names = {k for k in defs if isinstance(k, str) and DEF_NAME_RE.match(k)}
                def_allowed = (
                    set(self.field_keys) | set(self.def_names) | set(outputs_all) | set(vars_all)
                    | DYNAMIC_VARS
                )
                if self.extension:
                    def_allowed.add("query")
                for k, v in defs.items():
                    if not DEF_NAME_RE.match(k):
                        self.warn(f"defs 名称不合法会被忽略：{k}")
                    if not isinstance(v, str) or not v.strip():
                        self.err(f"defs.{k} 必须是非空表达式字符串")
                    else:
                        self.expr(v, f"defs.{k}", def_allowed)
                        if DEF_NAME_RE.match(k):
                            self.defs_src[k] = v
                            try:
                                self.def_refs[k] = campus_expr.free_variables(v)
                            except campus_expr.ExprError:
                                pass  # 语法错误已由 expr 报告

        captcha = d.get("captcha_models")
        if captcha is not None:
            if not isinstance(captcha, dict):
                self.err("captcha_models 必须是对象")
            else:
                if len(captcha) > 8:
                    self.err("captcha_models 最多 8 个模型")
                for name, m in captcha.items():
                    w = f"captcha_models.{name}"
                    if not DEF_NAME_RE.match(name):
                        self.warn(f"模型名不合法会被忽略：{name}")
                    if not isinstance(m, dict):
                        self.err(f"{w} 必须是对象")
                        continue
                    if DEF_NAME_RE.match(name):
                        self.captcha_names.add(name)
                    if not is_nonempty_str(m.get("alphabet")):
                        self.err(f"{w} 缺少 alphabet")
                    elif len(set(m["alphabet"])) != len(m["alphabet"]):
                        self.err(f"{w}.alphabet 有重复字符")
                    if not isinstance(m.get("char_count"), int) or not 1 <= m["char_count"] <= 8:
                        self.err(f"{w}.char_count 必须是 1-8 的整数")
                    preprocess = m.get("preprocess")
                    if preprocess is not None:
                        if not isinstance(preprocess, dict):
                            self.err(f"{w}.preprocess 必须是对象")
                        else:
                            for key in ("invert", "auto_contrast"):
                                if key in preprocess and not isinstance(preprocess[key], bool):
                                    self.err(f"{w}.preprocess.{key} 必须是布尔值")
                            if "threshold" in preprocess:
                                th = preprocess["threshold"]
                                if not (th == "otsu" or (isinstance(th, int) and not isinstance(th, bool) and 0 <= th <= 255)):
                                    self.err(f"{w}.preprocess.threshold 仅支持 0-255 或 otsu")
                    model_type = str(m.get("type", "linear_char")).strip() or "linear_char"
                    if model_type == "linear_char":
                        for k, lo, hi in (("margin_x", 0, 256), ("pad", 0, 32), ("top", 0, 64), ("bottom", 0, 64)):
                            v = m.get(k, 0)
                            if not isinstance(v, int) or not lo <= v <= hi:
                                self.err(f"{w}.{k} 必须是 {lo}-{hi} 的整数")
                    elif model_type == "cnn_char":
                        self.check_cnn_captcha_model(w, m)
                    else:
                        self.err(f"{w}.type 不支持：{model_type}（支持 linear_char / cnn_char）")
                    weights_dtype = str(m.get("weights_dtype", "float32")).strip().lower() or "float32"
                    if weights_dtype not in ("float32", "float16"):
                        self.err(f"{w}.weights_dtype 仅支持 float32 / float16")
                    if not is_nonempty_str(m.get("weights_base64")):
                        self.err(f"{w} 缺少 weights_base64")
                    elif len(m["weights_base64"]) > 6_000_000:
                        self.err(f"{w}.weights_base64 过大（总包需 < 1MB 才适合下发）")
                    elif model_type == "linear_char":
                        self.check_linear_captcha_model(w, m, weights_dtype)

        base_env = set(self.field_keys)
        env_after_login = set(base_env)
        login = d.get("login")
        if login is not None:
            if not isinstance(login, dict):
                self.err("login 必须是对象")
            else:
                if not isinstance(login.get("steps"), list) or not login["steps"]:
                    self.err("login.steps 必须是非空数组")
                else:
                    env_after_login = self.check_steps(login.get("steps"), "login.steps", require_effect=False,
                                                       base_allowed=env_after_login)
                login_result_env = env_after_login | RUNTIME_VARS
                if not is_nonempty_str(login.get("success")):
                    self.err("login 缺少 success 表达式")
                else:
                    self.expr(login["success"], "login.success", login_result_env)
                attempts = login.get("attempts", 3)
                if type(attempts) is not int or not 1 <= attempts <= 6:
                    self.err("login.attempts 必须是 1-6 的整数")
                elif attempts > 4:
                    self.warn(f"login.attempts={attempts} 偏高，建议控制在 4 次以内以降低风控/锁号风险")
                session_expired_env = (
                    set(base_env) | set(outputs_all) | DYNAMIC_VARS
                )
                for k in ("message", "stop", "sessionExpired"):
                    if k in login and login[k] is not None and not is_nonempty_str(login[k]):
                        self.err(f"login.{k} 必须是非空表达式字符串")
                    elif k in login:
                        allowed = session_expired_env if k == "sessionExpired" else login_result_env
                        self.expr(login[k], f"login.{k}", allowed)
                se = login.get("sessionExpired")
                if is_nonempty_str(se) and "csrftoken" in se.lower() and "yhm" not in se.lower():
                    self.warn(
                        "login.sessionExpired 含 csrftoken 但没有同时限定登录表单特征（如 id=\"yhm\"）；"
                        "已登录页面也可能包含全站 csrftoken，可能误判会话失效并清空缓存"
                    )
                if "sessionTtlMinutes" in login:
                    ttl = login["sessionTtlMinutes"]
                    if isinstance(ttl, bool) or not isinstance(ttl, int) or not 1 <= ttl <= 120:
                        self.err("login.sessionTtlMinutes 必须是 1-120 的整数（分钟）")

        env_after_prepare = self.check_steps(d.get("prepare"), "prepare", require_effect=True,
                                             base_allowed=env_after_login)

        if "library" in d:
            self.err("已不支持 library：请删除该字段并改用 timetable 能力纯 HTTP 实现课表同步")
        caps = d.get("capabilities", [])
        if not isinstance(caps, list):
            self.err("capabilities 必须是数组")
            caps = []
        if not caps:
            self.err("功能包未声明能力（capabilities 不能为空）")
        seen_ids = set()
        timetable_count = 0
        for i, cap in enumerate(caps):
            w = f"capabilities[{i}]"
            if not isinstance(cap, dict):
                self.err(f"{w} 必须是对象")
                continue
            cid = cap.get("id", "")
            if not is_nonempty_str(cid):
                self.err(f"{w} 缺少 id")
                continue
            elif cid in seen_ids:
                self.err(f"能力 id 重复：{cid}")
            seen_ids.add(cid)
            if self.extension:
                w = f"capabilities[{cid}]"
            if not self.extension and cid in SERVICES:
                self.err(f"{w} 拓展服务 {cid} 只能在 extension.json 声明")
            kind = cap.get("kind")
            if not isinstance(kind, str):
                self.err(f"{w}.kind 必须是字符串")
                continue
            allowed_keys = CAP_KEYS.get(kind, set())
            if self.extension and kind == "records":
                allowed_keys = allowed_keys | {"parameters"}
            for k in sorted(cap.keys() - allowed_keys):
                self.err(f"CAP_UNKNOWN {w}.{k} 未定义")
            if (cid == "timetable") != (kind == "timetable"):
                self.err(f"{w} 课表 id 和 kind 必须同时为 timetable")
            if kind == "timetable":
                timetable_count += 1
                self.check_timetable(cap, w, env_after_prepare)
            elif kind == "records":
                env = env_after_prepare
                if self.extension:
                    self.query_keys = {p["key"] for p in cap.get("parameters", [])}
                    env = env | {"query"}
                    if not cap.get("check"):
                        self.warn(f"{w} 建议声明 check，区分授权失败与正常空结果")
                self.check_records(cap, w, env)
                self.query_keys = None
            else:
                self.err(f"{w} 不支持的 kind：{kind!r}（只能是 timetable 或 records）")

        if not self.extension and timetable_count != 1:
            self.err("CAP_TIMETABLE_COUNT 需要且只能有一个 timetable 能力")
        if "credits" in seen_ids and "grades" not in seen_ids:
            self.err("credits 需同时声明 grades")
        self.check_captcha_references()


def check_files(paths, root=ROOT):
    errors, warnings = [], []
    for path in paths:
        try:
            if path.name != "extension.json":
                Checker(path, load(path), errors, warnings, root=root).check()
            extra = path.with_name("extension.json")
            if path.name in ("standard.json", "extension.json") and (extra.exists() or path == extra):
                path = extra
                specs = extension_specs(load(path.with_name("standard.json")), load(extra))
                for name, spec in specs.items():
                    Checker(extra, spec, errors, warnings, profile=name).check()
                if not specs:
                    errors.extend(f"{extra}: {problem}" for problem in json_file_hygiene(extra))
        except (ValueError, TypeError, KeyError, AttributeError, OSError, RecursionError) as exc:
            errors.append(f"{path}: FILE_INVALID {exc}")
    return errors, warnings


def check_index(root, errors):
    try:
        path = root / "index.json"
        load(path)
        if path.read_bytes() != generate(root):
            errors.append("INDEX_DRIFT 索引与包不一致，请运行 python3 pack.py index --write")
    except (ValueError, KeyError, TypeError, OSError, RecursionError) as exc:
        errors.append(f"INDEX_INVALID {exc}")


def main(argv):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--index-only", action="store_true")
    parser.add_argument("files", nargs="*", type=Path)
    args = parser.parse_args(argv)
    if args.files and args.index_only:
        parser.error("--index-only 不接受包路径")
    paths = args.files or sorted((ROOT / "packs").glob("*/standard.json"))
    errors, warnings = check_files([] if args.index_only else paths)
    if not args.files:
        check_index(ROOT, errors)
    for w in warnings:
        print(f"WARN  {w}")
    for e in errors:
        print(f"ERROR {e}")
    print(f"校验{'失败' if errors else '通过'}：{len(errors)} 个错误，{len(warnings)} 个提醒")
    return int(bool(errors))


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
