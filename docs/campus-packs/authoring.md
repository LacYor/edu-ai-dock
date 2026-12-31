# 校园包维护手册（工具、索引与样例）

所有命令在 `campus-packs/` 目录下执行，仅依赖 **Python 3.10+ 标准库**，全程离线、不登录任何学校。

> 新校适配的侦察与实测要求见 [workflow.md](workflow.md)；隐私与脱敏规则见 [隐私与安全边界](../privacy-and-security.md)。

## 1. 日常命令

先检查工作目录和参考包。虚构学校 [demo_school](../../campus-packs/examples/demo_school/standard.json) 位于 `examples/`，可直接用下列测试演练新校提交流程，不改分发目录。

```sh
python3 pack.py inspect qiangzhi
python3 -m unittest discover -s tests -p test_packs.py -k school_contribution
```

### 按需创建

下列 `example_u` 是占位 id，请换成实际目标。只执行需要的创建步骤。已有标准包直接编辑，已有拓展在原数组中增加能力。

```sh
# 新建学校时使用
python3 pack.py new example_u --mode once --auth custom

# 已有标准包且首次增加拓展时使用
python3 pack.py extend example_u --service classrooms
```

| 参数 | 选择依据 |
| --- | --- |
| `--mode once` | 整学期的 [rows、day 和 weeks](../../campus-packs/examples/demo_school/cases/courses.json) |
| `--mode weekly` | 按周平铺的 [rows 和 day](../../campus-packs/cases/fjpit/weekly.json)，须提供总周数 |
| `--mode days` | 按星期分桶的 [days](../../campus-packs/cases/kingosoft/bucket.json)，须提供总周数 |
| `--auth` | 按[认证方式](guides/login-and-auth.md)选择 `login`、`cookie` 或 `custom` |
| `--service` | 取[已登记服务](guides/services.md#能力选择)之一，生成固定网页骨架。直查需按协议改用 `records` 并配置对应的认证组 |

两个创建命令均拒绝覆盖已有文件。填完所有 `__TODO__` 后再检查。`inspect` 可查看标准包字段名、能力、模型、字节数及拓展服务与认证组映射。

### 生成与核验

```sh
python3 pack.py check example_u
python3 pack.py finish example_u
python3 -m unittest discover -s tests
python3 validate_pack.py
python3 pack.py check --all --base HEAD
```

- `check <id>` 预览样例数与 `indexChanges`。`finish <id> [<id> ...]` 全量检查后更新索引，拒绝无关学校的差异。它不会自动升版、提交或推送。
- 未提交修改可用 `HEAD`。分支已有提交时，传目标基线提交，如 `git merge-base HEAD origin/main` 的输出。旧扁平文件会映射到同 id 标准包再比较。无 Git 基线时执行 `python3 pack.py check --all` 并说明未检查升版和误删。
- `python3 validate_pack.py packs/qiangzhi/standard.json` 同时校验同目录拓展。单独指定 `extension.json` 时也会读取标准包。指定路径不核对整个索引。可用 `python3 validate_pack.py --index-only` 或 `python3 pack.py index --check` 单独对照索引。
- Windows 下建议启用 Python UTF-8 模式。若 `test_extension_file_lifecycle` 仅因临时文件出现 CRLF 失败，先区分临时样本和仓库文件，再在 Linux 或 WSL 运行同一套测试。不要放宽 LF 校验。
- `pack.py` 子命令支持 `--json`。退出码 0 为通过，1 为内容不合规，2 为参数或环境错误。

## 2. 包格式与索引规则

- **格式卫生**：UTF-8 无 BOM、LF 换行、两空格缩进、文件末尾单换行。存量包只做局部改动，避免无意义全库重排。
- **路径与展示文案**：所有新增/修改的包文件、样例和索引均须在 `campus-packs/` 下（不要在仓库根目录生成 `packs/`、`cases/`、`index.json`）。`description` 面向终端用户展示，只写学校、登录方式与已支持能力，不要写「待客户端验收」等过程备注。
- **标准包字段推荐顺序**：`protocol_version → id → name → description → version → maintainer → category → fields → defs → captcha_models → login → prepare → capabilities`（省略无用的可选段；能力顺序建议 `timetable`、`grades`、`exams`、`credits`、自定义记录）。
- **索引生成**：索引汇总 `packs/*/standard.json` 与同目录可选的 `extension.json`。`catalog.json` 由维护者管理展示顺序、名称与简介覆盖，以及[独立 .cn 域名的网页登录登记](guides/web-login.md#使用独立-cn-域名的学校)。登记变化会列入 `indexChanges`，需单独复核并执行 `python3 pack.py index --write`。
  - 排序规则：`tool` 在前、`school` 在后；组内先按 `catalog.json` 的 `order` 排列，其余按 `id` 字典序追加。
  - 遇到 `index.json` 合并冲突时：先解决源包与 `catalog.json` 冲突，再执行 `python3 pack.py index --write`。
- **版本与容量**：见 [边界与协作规则 §4](../boundaries-and-governance.md#4-版本体积与回退规则)。

## 3. 合成样例（`cases/`）

每条样例为单个 JSON 文件，`format` 固定整数 `1`，`id` 与不含 `.json` 后缀的文件名一致：

- 单校样例：`cases/<pack_id>/<case>.json`
- 多包共享样例：`cases/_shared/<case>.json`（必须显式填写 `"packs": [...]`）

**硬要求**：只允许从零构造的合成输入与预期，**严禁**真实账号、Cookie、抓包打码或真实成绩/课表。

### 支持的两个阶段

| `stage` | 作用 | 参考样例 |
| --- | --- | --- |
| `check` | 断言 `check` 表达式返回预期布尔值（正常空表与错误响应各备一例） | `cases/cqwu/normal.json`、`cases/cqwu/rejected.json` |
| `rows` | 使用真实包表达式回放列表提取与行映射；先比条数再逐行比预期字段 | `cases/_shared/zf-course-weeks.json`、`cases/fjpit/weekly.json`、`cases/kingosoft/bucket.json`、`cases/zfsoft/grades.json`、`cases/qiangzhi/empty-week.json` |

标准包的 `rows` 不会先执行 `check`，两种阶段分开写。[拓展直查样例](../../campus-packs/cases/qiangzhi/classrooms.json)指定 `"package": "extension"`，按 `capability` 选择组。`rows` 会先执行已声明的 `check`。业务失败使用 [`check` 为 false](../../campus-packs/cases/swu/classrooms-expired.json) 的独立样例。网页和应用入口没有直查行映射。

拓展的 `context.query` 只填本能力声明的字符串参数，缺项按默认值处理，必填项不能留空。其余上下文限本组登录和预请求输出、当前能力预请求输出和已启用的分页变量。不得覆盖字段、响应、定义、Cookie 或行变量。

以下节选自[共享周次样例](../../campus-packs/cases/_shared/zf-course-weeks.json)。完整样例还会验证缺周次行被过滤。

```json
{
  "format": 1,
  "id": "zf-course-weeks",
  "packs": ["zfsoft", "gzjd"],
  "capability": "timetable",
  "stage": "rows",
  "input": {
    "httpStatus": 200,
    "body": { "kbList": [{ "kcmc": "示例课", "xqj": "2", "jcs": "1-2节", "zcd": "1-5单,坏段,8" }] }
  },
  "context": { "maxSections": 14 },
  "expect": {
    "count": 1,
    "items": [{ "name": "示例课", "day": 2, "sections": [1, 2], "weeks": [1, 3, 5, 8] }]
  }
}
```

- `input` 只含 `body` 及可选 `httpStatus` / `finalUrl`；`context` 仅补当前阶段可见的合成上下文，不能用于绕过作用域限制。
- `expect.count`、`items` 长度与实际行数必须相等，每行至少断言一项。字段类型和数组顺序也要匹配。
- 样例不执行跨页循环、真实网络请求、会话缓存、时钟模拟、图片识别、课程合并或数据库写入。
- 修改解析逻辑时必须补充对应回归样例；不要为了消除失败而盲目重写期望值。

## 4. 常见诊断码速查

| 诊断码 | 含义与修复 |
| --- | --- |
| `FILE_DUPLICATE_KEY` | JSON 存在重复键，保留正确键值 |
| `INDEX_DRIFT` | `index.json` 与源文件不一致，查看差异后执行 `pack.py finish <id>` |
| `EXPR_SCOPE` | 顺着依赖路径检查表达式引用了当前阶段尚未注入的变量或未定义名 |
| `VERSION` / `REMOVED` | 逐文件核对版本变化和误删项。正式撤下服务须独立审核 |
| `CAP_TIMETABLE_COUNT` | 标准包必须恰有一个 `id="timetable"` 且 `kind="timetable"` 的能力 |
| `CAP_UNKNOWN` | 能力字段名不在白名单，对照 [protocol.md](protocol.md) 核对拼写 |
| `REQ_BODY_CONFLICT` | 非 GET 请求同时写了非空 `body` 与 `bodyJson`，保留一种 |
| `SECRET_DEFAULT` | `kind: "secret"` 字段设置了非空默认值，立即删除并排查是否泄露凭据 |
| `CASE_MISMATCH` | 合成样例断言失败，先查输入形态、类型差异与表达式逻辑 |

## 5. CI 与双仓验收边界

[校园包工作流](../../.github/workflows/validate-campus-packs.yml)在相关路径的 PR 和 `main` 推送时运行工具测试、全量校验和样例回放。有可用基线时核对版本递增和误删。包作者按[PR 模板](../../.github/PULL_REQUEST_TEMPLATE/campus-pack.md)列出实测与待确认项。跨端表达式、模拟 HTTP、真实平台与覆盖保护由集成方按[集成维护](integration.md)验收。
