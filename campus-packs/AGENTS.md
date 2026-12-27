# AGENTS.md — 校园功能包开发主流程

写给**替用户开发校园功能包的 AI**。交付物是 `packs/<id>.json` 校园功能包（声明式 JSON），**不是 `resources/` 拾光导入脚本**。协议字段与表达式见 [docs/protocol.md](docs/protocol.md)；主流程之外的扩展按需阅读 [docs/extensions/](docs/extensions/)，不要把扩展细节塞进主流程。用户只需提供教务网址、账号、密码；抓包、分析、写包、校验、更新索引都由你完成。**你只接触本仓库（功能包 + 参考脚本），接触不到客户端/应用代码**；引擎联调、验收测试、应用内验收由集成方在客户端仓库完成，不在你的职责内，列为交接事项即可。协议尚未发版可直接演进，**不留旧版本兼容分支**。

## 0. 铁律

1. **第一轮只问必要信息**：教务登录网址（完整 URL）、学号/账号、密码、学校名称（可选）。不要一开始就要接口地址、Cookie、抓包文件或截图。
2. **绝不把账号、密码、Cookie 写进 JSON、日志、测试、提交记录或最终回复**；只在内存/临时会话中使用，结束清理临时抓包与截图。**凭据逐字符原样使用**：末尾的点、标点、空格都可能是密码的一部分，绝不当作句号修剪或「规范化」；转发给子任务时同样原样传递。
3. **不编造接口和字段**：每个 URL、参数、响应字段、成功判定都必须来自真实浏览器/真实账号观察。旧脚本只是参考起点，不能替代实测（入口/参数/路径可能不同）。**实测才算数**：静态推演不能证明 check/rows 表达式正确，须用真实账号 HTTP 实测把响应与表达式语义逐条核对；汇报要区分「已实测核对」与「待引擎联调」。
4. **先判断能否自动登录，再决定降级**：登录形态、密码加密与多跳 SSO 见 [login 扩展](docs/extensions/login.md)；图形验证码见 [captcha 扩展](docs/extensions/captcha.md)。不能自动登录时按扩展文档降级 Cookie，不要因「统一身份认证」或「密码加密」直接放弃。
5. **真实登录要克制**：侦察期登录总次数（含成功重登）≤4 次，失败最多 2 轮即熔断；复用同一浏览器会话；收到「密码错误/账号锁定」立即停手。
6. **交付物必须完整**：通过校验的 `packs/<id>.json` + 更新的 `index.json`，并运行 `python3 validate_pack.py`。只提交本任务产出的文件，不碰用户自己的未提交修改；不删除/改动仓库里已有的其它包与文件。
7. **职责边界**：通用能力（表达式、加解密、多步登录、重定向、会话复用、通用解析、验证码模型推理）由引擎提供，语义见 [docs/protocol.md](docs/protocol.md)；包只写学校专属请求、字段映射、加密参数组合、模型声明与解析规则，学校逻辑绝不写进通用层。缺原语时不要自行实现引擎，列为待办。
8. **工作边界**：只读写本仓库（及临时侦察目录）；任务输入只有用户消息给出的信息和本仓库内容。引擎扩展、验收测试、引擎联调、应用内验收都不由你执行，在交付汇报中列为交接事项。

## 1. 开始话术

信息不全时用类似下面的原话回复用户，不要额外提问：

> 我可以帮你做这个学校的校园功能包，自动更新课表（以及成绩/考试查询）。请发我：
> 1. 教务系统的登录网址（浏览器地址栏里的完整地址）
> 2. 你的学号/账号
> 3. 你的密码
> 4. 学校名称（可选）
>
> 拿到后我会直接用浏览器登录并抓取接口，不需要你抓包或看代码。

不要猜学号或套用别人的包。

## 2. 主流程

```
1 找已验证脚本 → 2 浏览器侦察登录 → 3 抓课表 → 4 成绩/考试/学分 → 5 写包+索引 → 6 校验+真实账号实测 → 7 交付汇报
```

### 第 1 步：找已验证解析脚本（最先做，先于打开浏览器）

1. 先查本仓库 `resources/<ID>/`（130+ 所学校，配 `adapters.yaml` 与 `index/root_index.yaml` 查对应关系）；没有再查拾光 `ShiGuangSchedule/shiguang_warehouse` 的 `resources/<ID>/`（可克隆到临时目录）。按中文名、拼音、域名关键词搜。
2. **有脚本就照抄复用它的解析方法，不重造**：把解析语义摘成翻译清单——周次规则（单/双周、坏分段跳过）、节次解析与相邻合并、合并键与去重（是否忽略课程代码/教学班）、缺字段行过滤、开学日/总周数取法。第 3 步逐条翻译成包内表达式或协议开关（`weekRanges`/`sections`/`mergeAdjacent`/`filter`）。
3. **复用解析 ≠ 照抄请求**：旧脚本的 URL/入口/参数可能是直连或旧环境，请求链仍须真实实测。
4. 两处都没有，才现场编写。

**本步产出**：参考脚本路径 + 解析语义翻译清单；或「无脚本，现场编写」结论。

### 第 2 步：真实浏览器侦察登录

1. **必须用真实浏览器工具**实际登录，不要只读旧脚本静态推演。记录最终地址、每跳 302/`Set-Cookie`、表单字段（含隐藏字段）、提交方式、验证码/统一认证情况；重新登录一次抓全登录链与加密参数来源。
2. 按观察结果选择方案：
   - 明文/哈希/对称加密/RSA/多跳 SSO/WebVPN → `login` 自动登录，详见 [login.md](docs/extensions/login.md)；
   - 图形验证码需要自动登录 → `captcha_models` + `captcha()`，详见 [captcha.md](docs/extensions/captcha.md)；
   - 无法自动登录（滑块/点选/短信/SM2/SM4/无法还原的混淆 JS/验证码无法可靠识别）→ Cookie 模式，详见 [login.md](docs/extensions/login.md#降级-cookie-模式)；
   - 登录后需要 token/当前学期/隐藏字段 → `prepare` 或 `login.steps` 的 `outputs`。
3. 浏览器抓包与页面 JS 定位见 [browser-recon.md](docs/extensions/browser-recon.md)。

**本步产出**：完整登录链 + 自动登录或 Cookie 模式的判定。

### 第 3 步：抓取课表（必做）

解析按**第 1 步的翻译清单**逐条落地；无参考脚本才现场分析。用真实返回人工核对至少 2 门课的星期/节次/周次/课程名，覆盖各种格式，并保留合并/坏分段/单双周样例作交接说明。

- 找到真正返回课程数据的请求与响应结构，按 [parsing.md](docs/extensions/parsing.md) 选择 `once` / `days` / `rows` / `mergeAdjacent` / HTML 解析写法。
- **学期与总周数**：默认不提供手填学期/周数字段；按日期推断当前学年学期，空课表用 `timetable.fallback` 回退候选学期；先用推断学期确认非空课表；总周数优先取校历接口，开学日取第 1 周日期。
- 需要确定的表达式值：`term`、`startDate`、`totalWeeks`、`maxSections`（一般 11–14，最多 30）、`weekNumber`（响应有回显才写）。

**本步产出**：课表接口与参数、学期推断/回退规则、开学日/总周数/节次来源、真实数据核对过的行映射。

### 第 4 步：成绩 / 考试 / 学分

课表和登录确定后再补，每个能力限 5 分钟 / 10 次请求，做不出来就跳过并在回复说明。字段映射、跨学期分页、空表判断与考试占位处理见 [parsing.md](docs/extensions/parsing.md)。

- `grades`：标 `score`、`credits`、`term`、`type`/`category`；拉全部学期并处理分页。
- `exams`：标 `time`、`location`、`seat`、`examName`、`note`；空表不等于无数据，按解析扩展探明真实数据源与占位。
- `credits`：有毕业学分要求数据才声明，否则由成绩自动汇总。

**本步产出**：各能力接口与字段映射；跳过项及原因；空数据未验证项标注。

### 第 5 步：写包与索引

1. 可用 `python3 pack.py new <id> --mode once --auth cookie` 建骨架（模式按实测选择）。`id` 用小写拼音/英文+下划线，文件 `packs/<id>.json`；最少包含 `protocol_version: 2`、`id`、`name`、`version`、`maintainer`、`category: "school"`、`description`、`fields`、`capabilities`（含 `timetable`）。完整 schema 见 [docs/protocol.md](docs/protocol.md)，结构参考已有包。
2. 注意：
   - **字段最少化**：只留用户必须提供的（账号/密码/`baseUrl`），能自动推断的参数不暴露成字段；`baseUrl` 默认值填真实入口；密码/Cookie 用 `kind: "secret"`；
   - 表达式固定字符串带引号（`"'application/json'"`）；JSON 里正则写 `\\d`；复用逻辑放顶层 `defs`；
   - **嵌套 JSON 请求体用 `bodyJson`**；**check 先于同步 outputs 求值**；**列表字段不走 `pick`**；
   - **HTML 片段匹配容空格**：check/提取用容空格正则，不用无空格字面量 `contains`；
   - 会话复用引擎内置（同凭据跨能力只登录一次），按需配 `sessionTtlMinutes`/`sessionExpired`；
   - 验证码模型只在需要时声明：`captcha_models` + `captcha(...)`，详见 [captcha.md](docs/extensions/captcha.md)；
   - `grades`/`exams`/`credits` 的 `id` 必须用这三个名字。
3. **只用已有原语**（md5/sha1/sha256、AES-CBC/ECB、DES/3DES、RSA、Base64/Hex、htmlGrids/regexAll 等，清单见 [docs/protocol.md](docs/protocol.md) 与 `campus_expr.py` 的 `BUILTIN_NAMES`），不重复造。确实缺通用原语时**不要自行扩展引擎**：降级 Cookie 或在汇报中列为待办，说明缺哪个原语、期望语义。
4. 在 `cases/<id>/` 补构造的回归样例。按 [维护手册](docs/authoring.md) 执行 `python3 pack.py check <id>` 和 `python3 pack.py finish <id>` 生成 `index.json`。禁止手编索引。所有包版本采用三段数字，字节变化时递增。

**本步产出**：`packs/<id>.json`、合成样例与自动生成的 `index.json` 条目（缺原语时附待办说明）。

### 第 6 步：校验与真实账号实测

1. 先 `python3 pack.py check --all` 回放合成样例，再 `python3 validate_pack.py`（或只校验 `packs/<id>.json`）确保通过。校验接入引擎表达式镜像 `campus_expr.py`：真实解析语法、真实求值判 `row.weeks` 是否为列表、自由变量分析判 `check` 是否引用了本步才算出的 outputs。**`campus_expr.py` 是客户端引擎的逐语义镜像，禁止修改**；可用它本地真实求值核对表达式，如 `python3 campus_expr.py "weekRanges(pick(row,['zcd']))" --env '{"row":{"zcd":"1-8,10"}}'`。
2. 用真实账号做 HTTP 实测复核（浏览器或临时 HTTP 脚本，凭据只经环境变量/内存注入，跑完即删）：登录链每跳、课表/成绩/考试接口各请求一次，把真实响应与包内 check/rows 语义逐条人工核对——星期/节次/周次/课程名、term/totalWeeks/startDate、成绩条数、考试条数与官方页面一致，周次须为列表且范围正确。拿不到非空数据的项目如实标注。临时脚本/验证码图片/日志清理，确认仓库无凭据残留。
3. 引擎联调（testLogin→课表→成绩→考试）、验收测试、应用内验收由集成方在客户端仓库执行，**不由你操作**；把真实响应样例、期望 term/totalWeeks/startDate/各能力条数、已核对的解析语义整理成交接说明，标注空数据未验证项与缺原语待办。

**本步产出**：validate 0 错误、真实账号 HTTP 实测核对结果、交接说明（空数据项如实标注）。

### 第 7 步：交付汇报

最终回复必须包含：文件路径、包 id、已实现能力（跳过项/空数据未验证项及原因）、登录方式与用户需填字段、校验与真实账号实测结果、交接事项（引擎联调/验收测试/应用内验收由集成方完成）、仍存限制（风控/验证码/平台差异/缺原语）。

## 3. 扩展文档索引（按需阅读）

| 遇到的情况 | 文档 |
|---|---|
| 登录加密、RSA/AES/DES、token、多跳 SSO/WebVPN/CAS、登录重试与 Cookie 降级 | [docs/extensions/login.md](docs/extensions/login.md) |
| 图形验证码、模型声明与训练导出、验证码降级 | [docs/extensions/captcha.md](docs/extensions/captcha.md) |
| 课表/成绩/考试响应解析、HTML/GBK、周次节次、分页、学期回退、常见学校系统路径、排障 | [docs/extensions/parsing.md](docs/extensions/parsing.md) |
| 浏览器 Network、POST body 抓取、页面 JS/内嵌 JSON、iframe | [docs/extensions/browser-recon.md](docs/extensions/browser-recon.md) |
| 协议字段、`index.json`、`fields`/`prepare`/`login`、能力 schema、表达式语言与内置函数 | [docs/protocol.md](docs/protocol.md) |

## 4. 交付前自检

- [ ] `validate_pack.py` 通过 0 错误；包 id/文件名/`index.json` 条目与版本一致。
- [ ] `fields` 最少化：`baseUrl` 有真实默认值，密码/Cookie 为 `secret`，无真实凭据，无可用推断代替的手填字段。
- [ ] 登录链与每个接口已用真实浏览器/真实账号核对，非旧脚本静态推演。
- [ ] 真实账号 HTTP 实测已核对响应形状与解析语义；引擎联调/验收测试已列入交接，未冒充「引擎已验证」。
- [ ] HTML 片段 check/提取用容空格正则，无空格敏感字面量；列表字段未走 `pick`。
- [ ] `sessionExpired` 仅在 `login` 下；Cookie 模式用 `acceptHttpError` + 真实数据节点的 `check`/`message`。
- [ ] `rows`/解析过滤对缺字段/空串安全（先校验再 `int`）；`timeSlots` 每项含合法 `start`/`end`（同节次多套时刻时可成对提供可选 `row.startTime`/`row.endTime`）；fallback 候选最近优先且 `prepare` 输出未与 `defs` 同名。
- [ ] 已避开常见表达式误区：`has(list, item)` 未用于对象键判断，`max`/`min` 传两个整数，`reverse` 仅用于字符串。
- [ ] `login.attempts` 控制在 4 次以内（确需更高时在汇报说明风控与 `stop` 条件）。
- [ ] 已先查本仓库 `resources/` 与拾光仓库脚本：有则照抄解析语义，无则说明现场编写。
- [ ] `timetable` 已声明，`term`/`maxSections` 已填；自动学期推断 + 空课表回退可用；总周数/开学日来自校历。
- [ ] 解析已对照参考脚本的合并/周次/缺字段语义，用真实返回或真实形状样例核对。
- [ ] 成绩跨学期 + 分页；非空数据未验证的解析已注明。
- [ ] 涉及验证码时已按 captcha 扩展核对模型声明与降级方案。
- [ ] `grades`/`exams`/`credits` id 与语义键按 [docs/protocol.md 4.2](docs/protocol.md#42-列语义键-columnskey) 标注（接口直接返回已修学分时标 `credits.done`）。
- [ ] 只用已有原语；缺原语已列为待办，未自行扩展引擎。
- [ ] 只提交本任务文件，未删除/改动其它包与文件，用户自己的未提交修改未动。
- [ ] 最终回复无密码/Cookie 原文；临时文件与凭据残留已清理。
