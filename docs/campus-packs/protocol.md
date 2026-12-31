# 校园功能包协议 v2

每所学校或通用系统在 `campus-packs/packs/<id>/` 下维护必需的 `standard.json` 和可选的 `extension.json`。标准包独立提供课表及教务记录。拓展包在同一 id 下独立升版，提供空教室与水电服务。参考[完整标准包](../../campus-packs/examples/demo_school/standard.json)、[拓展服务](guides/services.md)、[表达式速查](expressions.md)与[维护手册](authoring.md)。

> 文件契约与白名单以 `campus-packs/tools/contracts.py` 与 `campus-packs/validate_pack.py` 为准；本文描述运行时语义与字段约束。

## 1. 目录索引 `index.json`

由 `pack.py` 确定性生成。客户端读取 `{base}/campus-packs/index.json`，以下路径均相对于 `campus-packs/`。索引、每个标准包与每个拓展包分别不超过 **1 MiB**。兼容旧缓存和发布顺序见[集成维护](integration.md)。

可选顶层字段 `webLoginApprovals` 是按包 id 索引的 `{entry, target}` 地址对，缺省为空。仅用于[独立 .cn 域名的网页登录](guides/web-login.md#使用独立-cn-域名的学校)，不参与 `packs` 列表和版本比较。

```json
{
  "protocol_version": 2,
  "packs": [
    {
      "id": "demo_university",
      "name": "示例大学教务",
      "description": "示例大学教务系统：自动登录并同步学期课表，支持成绩与考试查询。",
      "version": "1.0.0",
      "maintainer": "维护者名",
      "category": "school",
      "capabilities": [
        { "id": "timetable", "title": "学期课表" },
        { "id": "grades", "title": "成绩查询" },
        { "id": "exams", "title": "考试安排" }
      ],
      "path": "packs/demo_university/standard.json",
      "extension": {
        "version": "1.1.0",
        "path": "packs/demo_university/extension.json",
        "capabilities": ["classrooms"]
      }
    }
  ]
}
```

| 字段 | 必填 | 约束 |
| --- | --- | --- |
| `protocol_version` | 是 | 固定整数 `2`；高于客户端支持版本时整体忽略 |
| `packs[].id` | 是 | `^[a-z0-9][a-z0-9_-]{0,63}$`，与目录名、标准包和拓展包的 `id` 一致 |
| `packs[].name` | 是 | 展示名称（纯字符串或非空多语言对象） |
| `packs[].description` | 是 | 展示简介（字符串或多语言对象） |
| `packs[].version` | 是 | 标准包的 `MAJOR.MINOR.PATCH`，每段 1–9 位，除 0 外不带前导零，按整数逐段比较 |
| `packs[].maintainer` | 是 | 维护者名称 |
| `packs[].category` | 是 | `"school"`（学校）或 `"tool"`（通用工具） |
| `packs[].capabilities` | 是 | 按标准包能力顺序投影 `{ "id", "title" }`（缺 `title` 时按 `action → id` 回退） |
| `packs[].path` | 是 | 精确匹配 `packs/<id>/standard.json` |
| `packs[].extension` | 否 | 有拓展时包含独立的 `version`、`path` 和 `capabilities`。路径为 `packs/<id>/extension.json`，能力为有序的服务 id 字符串数组 |

标准包摘要是对象数组，拓展摘要是字符串数组。展示文案可由 `catalog.json` 覆盖，认证组、查询参数和表达式只从对应包读取。标准包版本相同时仍可能有拓展变更。

## 2. 标准包顶层字段

| 字段 | 必填 | 说明 |
| --- | --- | --- |
| `protocol_version` | 是 | 固定整数 `2` |
| `id` / `name` / `description` / `version` / `maintainer` / `category` | 是 | 含义同索引字段 |
| `fields` | 是 | 账号配置表单数组，见 §3 |
| `prepare` | 否 | 登录后、业务请求前执行的预请求步骤，见 §4 |
| `login` | 否 | 自动登录流程，见 §5 |
| `webLogin` | 否 | 网页认证入口 `entry` 与操作提示 `guide`，与 `login` 互斥，见 [网页登录 `webLogin`](guides/web-login.md) |
| `defs` | 否 | 包内复用定义/函数：`{ "名称": "表达式" }`，如 `{"clean": "fn(s) { trim(stripTags(s)) }"}` |
| `captcha_models` | 否 | 验证码识别模型（最多 8 个），见 §7 |
| `capabilities` | 是 | 能力列表，**必须恰有一个** `id="timetable"` 且 `kind="timetable"` 的能力 |

**多语言展示文案**：`name`、`description`、`title`、`action`、`label`、`group`、`error` 等展示字段可写纯字符串，或非空多语言对象（如 `{ "zh-CN": "学号", "en": "Student ID" }`）。缺省回退 `zh-CN`，再取第一个非空值。

## 3. 账号配置 `fields`

```json
{
  "fields": [
    {
      "key": "username",
      "label": "账号",
      "kind": "text"
    },
    {
      "key": "password",
      "label": "密码",
      "kind": "secret"
    },
    {
      "key": "baseUrl",
      "label": "教务地址",
      "kind": "url",
      "default": "https://school.example.invalid"
    }
  ]
}
```

| 字段 | 必填 | 说明 |
| --- | --- | --- |
| `key` | 是 | 变量名：`^[A-Za-z_][A-Za-z0-9_]{0,31}$` |
| `label` | 视来源 | 标准包缺省可用 `key`，拓展组新增字段必填 |
| `kind` | 否 | `text`（默认）、`secret`（密码/Cookie/Ticket，仅本机加密存储、留空沿用旧值）、`url` |
| `required` | 否 | 默认 `true`；必填项均完成才算已配置 |
| `default` | 否 | 默认值；**`kind: "secret"` 禁止非空默认值** |
| `group` | 否 | 表单分组，同组合并；缺省归入「账号配置」 |

- 字段最小化：只要求用户填写必需项；可推断的学期/周次不要暴露给用户。
- **凭据原样传递**：`password`、`cookie` 等秘密值禁止擅自 `trim()`。
- **Cookie 导入辅助**：`key` 或 `label` 含 `cookie`（不区分大小写）的字段，支持内嵌网页的客户端会提供「前往获取」并按域名读取回填，包内无需额外声明。
- **网页登录模式 `webLogin`**：声明 `webLogin` 时，`fields` 须包含必填的 `cookie`（`secret`）与 `baseUrl`（`url`）。客户端以 `baseUrl.default` 为教务请求目录，使用 `prepare[0].check` 验证会话；包内不得读取 `cookie`/`cookies` 或声明 `Cookie` 请求头。完整约束见 [网页登录 `webLogin`](guides/web-login.md)。

## 4. 预请求步骤 `prepare`

同步课表或查询记录前按顺序执行，用于获取 token、当前学期或隐藏参数。

```json
{
  "prepare": [
    {
      "request": { "url": "baseUrl + '/calendar'" },
      "check": "body['ok'] == true && body['term'] != null",
      "error": "未取得当前学期，请核对教务入口。",
      "outputs": [["currentTerm", "str(body['term'])"]]
    }
  ]
}
```

| 字段 | 说明 |
| --- | --- |
| `request` | 必填，见 §6 |
| `check` | 可选表达式；为假时中止并报错。顶层 `prepare` 要求 `check` 或 `outputs` 至少存在一个 |
| `message` | 可选表达式，从响应提取安全提示；为空时回退 `error` |
| `error` | 可选兜底失败文案（不要暴露原始响应） |
| `outputs` | 推荐有序二元组 `[["变量名", "表达式"], ...]`；输出写入后续步骤与能力环境 |

注意：`check` 先于本步 `outputs` 求值；`outputs` 变量名**不要与 `defs` 同名**，避免 `fallback` 重跑时因环境优先而遮蔽新值。

## 5. 自动登录 `login`

命中有效会话缓存时直接复用，否则从干净 Cookie 罐开始执行步骤。

```json
{
  "login": {
    "attempts": 1,
    "steps": [
      {
        "request": {
          "method": "POST",
          "url": "baseUrl + '/login'",
          "body": [["user", "username"], ["password", "password"]]
        }
      }
    ],
    "success": "body['authenticated'] == true",
    "stop": "body['locked'] == true || body['invalidCredentials'] == true",
    "error": "登录失败，请在学校入口核对账号状态。"
  }
}
```

| 字段 | 必填 | 说明 |
| --- | --- | --- |
| `attempts` | 否 | 最大尝试次数，默认 `3`，协议范围 `1–6`。新建骨架填 `1`，大于 4 时工具发出提醒 |
| `steps` | 是 | 步骤数组，结构同 `prepare` |
| `success` | 是 | 在最后一步响应上求值。失败时先检查停止条件和剩余次数 |
| `message` | 否 | 失败时提取提示文案 |
| `stop` | 否 | 为真时立即终止重试（如密码错误、账号锁定） |
| `error` | 否 | 次数用尽时的兜底提示 |
| `sessionTtlMinutes` | 否 | 内存会话缓存时长（分钟），默认 `15`，范围 `1–120`，不落盘 |
| `sessionExpired` | 否 | **只能写在 `login` 内**。判断能力响应是否掉登录（`body` 为原始文本，二进制时为空串）；为真则清缓存、重登一次并重试 |

- Cookie 模式没有 `login`，`sessionExpired` 不会生效。用实际数据节点的 `check` 判断授权，仅在需要自行判断非 2xx 时指定 `acceptHttpError: true`。
- 同一包、版本和配置可以合并并发登录，预请求按查询执行。拓展包按[认证组隔离](integration.md#拓展认证隔离)。

## 6. 通用请求规格 `request`

```json
{
  "method": "POST",
  "url": "trim(baseUrl) + '/course/list'",
  "contentType": "application/x-www-form-urlencoded",
  "vars": [["term", "currentTerm"]],
  "body": [["term", "term"]],
  "raw": false,
  "charset": "",
  "binary": false,
  "manualRedirect": false,
  "acceptHttpError": false
}
```

| 字段 | 必填 | 说明 |
| --- | --- | --- |
| `method` | 否 | 通用声明可用 `GET`（默认）、`POST`、`PUT`、`DELETE`。拓展能力的预请求和直查只接受 GET 或 POST，动态选项只接受 GET。实际操作须只读 |
| `url` | 是 | 表达式，求值结果为完整 URL |
| `vars` | 否 | 有序请求局部变量 `[["k", "expr"], ...]`，供本请求 `url`/`headers`/`body` 使用 |
| `headers` | 否 | 请求头对象，值为表达式；固定值需加引号（如 `"'application/json'"`） |
| `body` | 否 | 表单/查询参数；`GET` 拼查询串，非 GET 按 `contentType` 编码。非 GET 必须提供非空 `body` 或 `bodyJson` |
| `bodyJson` | 否 | 结构化 JSON 请求体（不做逐值字符串化），用于嵌套 JSON；不能与非空 `body` 共存 |
| `contentType` | 否 | 默认 `application/x-www-form-urlencoded` |
| `raw` | 否 | 默认 `false`；`true` 时不解析 JSON，以纯文本返回 `body`（HTML/脚本） |
| `charset` | 否 | 响应与表单编码（如 `gbk`）；为空时自动识别响应前 4 KB 的 `charset=` |
| `binary` | 否 | 默认 `false`；`true` 时以原始字节返回 `body`（如验证码图片） |
| `manualRedirect` | 否 | 运行时统一逐跳处理 301/302/303/307/308（上限 12 跳）：301/302/303 改 GET 去 body，307/308 默认保方法且跨来源不转 body；设为 `true` 时 307/308 也改 GET。拒绝 HTTPS 降级 |
| `acceptHttpError` | 否 | 默认 `false`；`true` 时非 2xx 不直接抛错，交由 `check`/`message` 判断 |

Cookie 行为：按签发来源和路径匹配发送，跨来源跳转不转发原请求头和请求体；请求头/请求体求值时 `cookies` 为目标地址匹配串（无匹配为空串）。

## 7. 验证码模型 `captcha_models`

客户端不内置模型；包内最多声明 8 个模型，用 `captcha(image, '模型名')` 推理（支持 GIF / JPEG / PNG，接受 `binary: true` 字节、`data:image/...;base64,...` 或裸 Base64）。

- `linear_char`：固定字符窗口灰度线性分类（参数：`alphabet`、`char_count`、`margin_x`、`pad`、`top`、`bottom`、`weights_base64`、可选 `weights_dtype` 与 `preprocess`）。
- `cnn_char`：灰度卷积网络（参数：`alphabet`、`char_count`、`input_width`、`input_height`、`layers`、`weights_base64`、可选 `split_slots`、`weights_dtype` 与 `preprocess`）。
  - 支持层：`conv`、`maxpool`、`avgpool`、`global_pool`、`dropout`、`flatten`、`dense`。
  - 支持激活：`linear`、`relu`、`leaky_relu`、`sigmoid`、`tanh`。
  - 预处理顺序：灰度 → `invert` → `auto_contrast` → `threshold`（`0–255` 或 `"otsu"`）→ 归一化。
  - `weights_dtype`：`float32`（默认）或 `float16`（小端半精度，新模型优先选用以控在整包 1 MiB 内）。

以上仅说明已有字段的兼容性。需要用户本人操作时见[验证码与交互登录](guides/captcha.md)。

## 8. 必选能力：课表 `timetable`

```json
{
  "id": "timetable",
  "kind": "timetable",
  "title": "学期课表",
  "action": "同步课表",
  "request": { "method": "GET", "url": "trim(baseUrl) + '/timetable?week=' + str(week)" },
  "once": false,
  "probe": true,
  "mergeAdjacent": false,
  "totalWeeks": "int(body['weeks'])",
  "term": "str(body['term'])",
  "maxSections": "14",
  "days": ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"],
  "row": {
    "name": "trim(str(row['name']))",
    "code": "str(row['code'])",
    "teacher": "str(row['teacher'])",
    "room": "str(row['room'])",
    "sections": "sections(row['period'], '')"
  }
}
```

| 字段 | 必填 | 说明 |
| --- | --- | --- |
| `id` / `kind` | 是 | 固定 `"timetable"` |
| `title` / `action` | 否 | 展示标题 / 操作文案 |
| `request` | 是 | 通用请求规格 |
| `check` / `message` / `error` | 否 | 响应解码后先执行 `check`；为假则中止，**不进入回退**。不可依赖 `row` 或 `maxSections` |
| `once` | 否 | 默认 `false`；`true` 为整学期一次返回（必须同时提供 `rows` 与 `row.weeks`） |
| `probe` | 否 | 默认 `true`；首请求据此决定 `week` 为 `null` 或 `1`（两种模式均遵循该行为） |
| `mergeAdjacent` | 否 | 默认 `false`；合并同天同课相邻节次，并对同课程/教师/教室/星期/节次合并周次并集 |
| `fallback` | 否 | 仅 `once: true`：`{ "candidates": 表达式, "maxTries": 4 }`；主请求为空时按最近优先顺序覆盖学期变量并重跑 `prepare` 与课表请求（禁止覆盖凭据与登录输出） |
| `totalWeeks` | 否 | 总周数（1–30）；按周模式必填，`once` 可省略 |
| `weekNumber` | 否 | 响应周次回显校验（仅接口确有回显时填写） |
| `term` | 是 | 学期标识 |
| `maxSections` | 是 | 最大节数（1–30），过滤超限课程并暴露为变量 `maxSections` |
| `startDate` | 否 | 开学日期 `YYYY-MM-DD` |
| `timeSlots` | 否 | 作息数组：`["08:00-08:45", ...]` 或 `{number, start, end}` / `{number, startTime, endTime}`；字符串时段用 `HH:mm`，对象起止值也可用 `clockTime` 支持的紧凑格式，须 `end > start` |
| `days` / `rows` | 二选一 | 互斥：`days` 为周一到周日键名数组；`rows` 为返回平铺行数组的表达式 |
| `row` | 是 | 行字段映射，见下表 |

> **空响应语义**：正常空课表应返回 `[]`。仅按周平铺且整个响应体与 `rows` 均为 JSON `null` 时按该周无课处理（兼容强智类接口）；对象缺字段导致的 `null`、整学期和记录的 `null` 均按格式错误处理。

### `row` 行映射

| 字段 | 必填 | 说明 |
| --- | --- | --- |
| `name` | 是 | 课程名称 |
| `code` | 是 | 课程代码 / 课序号（可 `''`） |
| `group` / `teacher` / `room` / `note` | 否 | 教学班 / 教师 / 教室 / 备注，默认 `''` |
| `sections` | 是 | `[起, 止]`；返回 `null` 跳过该行 |
| `day` | 平铺必填 | 星期 `1–7` |
| `weeks` | `once` 必填 | 正整数周次数组（如 `weekRanges(...)`） |
| `startTime` / `endTime` | 否 | 单课真实起止时刻 `HH:mm`（须成对出现且 `endTime > startTime`，用于同节次多套时刻） |

## 9. 可选能力：记录查询 `records`

标准包可提供成绩、考试、学分要求和自定义记录。`classrooms`、`water`、`electricity`、`utilities` 只在拓展包声明。两类直查都使用 `kind: "records"`。

| 字段 | 必填 | 说明 |
| --- | --- | --- |
| `id` / `kind` | 是 | `grades`、`exams`、`credits` 或自定义唯一 `id`；`kind` 固定 `"records"` |
| `title` / `action` | 视来源 | 标准包可选，拓展能力必填 `title` |
| `auth` | 仅拓展直查必填 | 绑定本拓展的一个认证组 |
| `parameters` | 仅拓展直查可选 | 至多 12 个参数，用 `query['参数名']` 读取，见[查询](guides/services.md#查询) |
| `request` | 是 | 通用请求规格 |
| `rows` | 是 | 响应 → 行数组 |
| `rowTitle` | 是 | 单行 → 标题文本表达式（**`title` 不能代替 `rowTitle`**） |
| `columns` | 是 | 列数组 `{ "label"?, "expr", "key"? }` |
| `prepare` | 否 | 仅作用于当前能力的预请求步骤 |
| `check` / `message` / `error` | 否 | 正常响应判定与错误提示 |
| `pagination` | 否 | `{ "size": 100, "total": 可选表达式, "maxPages": 20 }`；请求阶段注入 `page`（从 1 起）与 `pageSize`。已知总数时须取齐，未知总数以短页结束。中途异常空页、重复页或满页触顶且无法确认完整时放弃本次结果 |

### 标准列语义键 `columns[].key`

| 能力 `id` | `key` | 含义 |
| --- | --- | --- |
| `grades` | `score` | 成绩（数字或等级文本） |
| `grades` | `credits` | 学分（缺失勿填 0） |
| `grades` | `term` | 学期 |
| `grades` | `type` / `category` | 课程性质 / 课程归属（供学分匹配） |
| `exams` | `time` | 完整日期与起止时间（如 `2026-01-10 09:00-11:00`）；未排考请置空 |
| `exams` | `location` / `seat` / `examName` | 地点 / 座位 / 考试名称或类型 |
| `grades` / `exams` | `summary` / `note` | 摘要与补充说明 |
| `credits` | `required` | 要求学分（需同时声明 `grades` 能力） |
| `credits` | `done` | 教务直接返回的总已修/实修学分（无法逐门匹配汇总时使用） |
| `credits` | `group` | 默认“毕业学分要求”。总览优先此组，其次为“公选课学分要求”，再取首组 |
| `credits` | `match` | 匹配 `type`、`category` 或 `title`。省略时分组含“公选”默认取 `category`，其余取 `type` |

[公选课样例](../../campus-packs/cases/fafu/credits.json)中总要求和分类要求属于不同分组。总览展示总要求，分类展示各自约束，不能把子项再次累加。分组及匹配说明见[记录能力](guides/parsing.md#记录能力)。

## 10. 拓展包 `extension.json`

| 顶层字段 | 约束 |
| --- | --- |
| `protocol_version`、`id`、`version` | 整数 2、同目录标准包 id 和拓展独立版本 |
| `authProfiles` | 认证组映射。每组至少被一个直查能力引用，纯网页或应用包可省略 |
| `capabilities` | 非空数组。服务 id 已登记且不重复。合账 `utilities` 与分账 `water`、`electricity` 互斥 |

拓展不复写学校信息。每个直查能力按 `auth` 选择 `standard` 或 `independent` 组，禁止在顶层混放认证字段。`web`、`app` 只声明固定入口，不绑定凭据。完整约束见[拓展服务](guides/services.md)，示例见[强智](../../campus-packs/packs/qiangzhi/extension.json)和[西南大学](../../campus-packs/packs/swu/extension.json)。

## 11. 运行时安全与同步约定

- **单包与索引上限**：各 1 MiB；响应大小按客户端限制；总周数 1–30；手动/自动跳转上限 12 跳。
- **数据归属与覆盖保护**：客户端按完整包 `id` 精确识别课程/考试归属（防止 `fafu`/`fafu_jsxy`、`kingosoft`/`kingosoft_web` 等前缀误删）；首次同步到非空课表须提示用户确认；解析失败、认证失效、结果不完整均不得静默覆盖旧数据。
