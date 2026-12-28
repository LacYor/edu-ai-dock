# 功能包协议 v2

新增学校先读 [AI 指引](../AGENTS.md) 和 [接入手册](authoring.md)。本页按字段查询。可直接校验的完整文件见 [示例大学](../examples/demo_school/standard.json)，下文其余片段分别演示可选配置。

## 1. 目录索引 index.json

目录由 `pack.py finish` 生成。`catalog.json` 仅供作者使用。包文件和索引各自上限为 1,048,576 字节。下例为示例大学单独生成的索引。

```json
{
  "protocol_version": 2,
  "packs": [
    {
      "id": "demo_school",
      "name": "示例大学",
      "description": "同步公开的学期课表",
      "version": "1.0.0",
      "maintainer": "示例维护者",
      "category": "school",
      "capabilities": [
        { "id": "timetable", "title": "学期课表" }
      ],
      "path": "packs/demo_school/standard.json"
    }
  ]
}
```

| 字段 | 必填 | 说明 |
|---|---|---|
| `protocol_version` | 是 | 固定 `2`；高于客户端支持的版本时整体忽略 |
| `packs[].id` | 是 | 1–64 位小写字母、数字、`-`、`_`，以字母或数字开头，与包内 `id` 一致 |
| `packs[].name` | 是 | 列表展示名称（字符串或多语言对象） |
| `packs[].description` | 否 | 列表简介 |
| `packs[].version` | 是 | 版本号，更新内容时递增 |
| `packs[].maintainer` | 否 | 维护者 |
| `packs[].category` | 否 | `school`（默认）或 `tool` |
| `packs[].capabilities` | 否 | 能力摘要列表，每项 `{ "id", "title" }` |
| `packs[].path` | 是 | 必须为 `packs/<id>/standard.json` |

可选 `packs[].extension` 为 `{ "version": "1.0.0", "path": "packs/<id>/extension.json", "capabilities": ["classrooms"] }`。由工具从同目录拓展包生成。拓展包用 `authProfiles` 按组声明身份，直查能力通过 `auth` 绑定一组。组内登录与预请求沿用 2.3、2.4，独立组的会话、字段和输出必须分组隔离。详见[多认证与表单](extensions/services.md#多认证与表单)。

## 2. 标准包清单

### 2.1 顶层字段

| 字段 | 必填 | 说明 |
|---|---|---|
| `protocol_version` | 是 | 固定 `2` |
| `id` | 是 | 包唯一标识，与目录名、索引一致 |
| `name` | 是 | 展示名称（字符串或多语言对象） |
| `description` | 是 | 展示简介 |
| `version` | 是 | 版本号，如 `1.0.0` |
| `maintainer` | 是 | 维护者 |
| `category` | 是 | `school`或 `tool` |
| `fields` | 是 | 账号配置表单，见 2.2 |
| `prepare` | 否 | 同步/查询前预请求步骤，见 2.3 |
| `login` | 否 | 自动登录流程，见 2.4 |
| `webLogin` | 否 | 网页认证入口 `entry` 与操作提示 `guide`。与 `login` 互斥，见[网页登录提案](extensions/web-login.md) |
| `defs` | 否 | 包内复用函数：`{ "函数名": "表达式" }`，如 `"fn(s) { trim(stripTags(s)) }"` |
| `captcha_models` | 否 | 验证码识别模型，见 2.5 |
| `capabilities` | 是 | 能力列表，恰好包含一个 `timetable` 能力 |

展示文案（`name`、`description`、`title`、`action`、`label`、`group`、`error` 等）可写纯字符串或多语言对象，如 `{ "zh-CN": "学号", "en": "Student ID" }`；缺省回退到 `zh-CN`，再取第一个非空值。

### 2.2 账号配置 `fields`

```json
"fields": [
  { "key": "username", "label": "学号", "kind": "text", "required": true, "group": "账号配置" },
  { "key": "password", "label": "教务密码", "kind": "secret", "required": true, "group": "账号配置" },
  { "key": "baseUrl", "label": "教务地址", "kind": "url", "required": true,
    "default": "https://demo.example.invalid", "group": "教务设置" }
]
```

| 字段 | 必填 | 说明 |
|---|---|---|
| `key` | 是 | 变量名（字母/下划线开头，仅字母数字下划线，≤32 字符） |
| `label` | 否 | 表单项标题，缺省用 `key` |
| `kind` | 否 | `text`（默认）、`secret`（密码/Cookie/Ticket，仅存本机，已保存时留空沿用旧值）、`url` |
| `required` | 否 | 默认 `true`；必填项填完才算已配置 |
| `default` | 否 | 默认值 |
| `group` | 否 | 表单分组，同组合并为一张卡片；缺省归入「账号配置」 |

字段值注入表达式环境。密码逐字符原样传入，密钥禁止非空默认值。请求头和请求体求值时 `cookies` 为目标地址对应的会话串，无匹配项为空串。请求局部变量和 URL 求值时为空串。

> **Cookie 字段免手动复制（参考客户端能力）**：`key` 或 `label` 含 `cookie`（不区分大小写）的字段，界面会显示「前往获取」；用户在内嵌网页登录后点「导入」，客户端按该地址域名读取 WebView Cookie 并自动回填。功能包无需额外声明。

**网页登录模式**。声明 `webLogin` 时，`fields` 须包含必填的 `cookie`（`secret`）与 `baseUrl`（`url`）。客户端以 `baseUrl.default` 为教务请求目录，使用 `prepare[0].check` 验证会话。包内不得自行读取或拼接会话，也不得设置 `Cookie` 请求头。完整约束见[网页登录提案](extensions/web-login.md)。

### 2.3 预请求步骤 `prepare`

登录后、同步课表或查询记录前执行。每步先求 `check`，通过后再按顺序生成 `outputs`。同一步的检查不能读取本步新输出。

```json
"prepare": [
  {
    "request": { "url": "trim(baseUrl) + '/calendar'" },
    "check": "body['ok'] == true && body['term'] != null && body['weeks'] != null",
    "error": "无法读取校历",
    "outputs": [["currentTerm", "body['term']"], ["termWeeks", "int(body['weeks'])"]]
  }
]
```

| 字段 | 说明 |
|---|---|
| `request` | 必填，通用请求规格，见 2.6 |
| `check` | 可选表达式；为假时中止并报错；顶层 `prepare` 步骤要求 `outputs` 或 `check` 至少有一个 |
| `message` | 可选表达式，从响应提取服务端错误文案；为空时用 `error` |
| `error` | 可选失败兜底文案 |
| `outputs` | `[["变量名", "表达式"], ...]` 或对象写法；结果写入后续所有请求的环境 |

### 2.4 自动登录 `login`

命中有效缓存时复用会话，否则在同步或查询前执行。每轮尝试都从干净 Cookie 罐开始。

```json
"login": {
  "attempts": 1,
  "steps": [
    {
      "request": {
        "method": "POST",
        "url": "trim(baseUrl) + '/login'",
        "body": [["username", "trim(username)"], ["password", "password"]]
      }
    }
  ],
  "success": "httpStatus == 200 && body['authenticated'] == true",
  "stop": "body['code'] == 'INVALID_PASSWORD' || body['code'] == 'LOCKED'",
  "error": "登录失败，请在学校官方入口确认账号状态"
}
```

| 字段 | 必填 | 说明 |
|---|---|---|
| `attempts` | 否 | 最大尝试次数，默认 3，范围 1–6 |
| `steps` | 是 | 登录步骤，结构同 `prepare` 步骤 |
| `success` | 是 | 在最后一步响应上求值；为真则成功，否则重试，次数用尽抛 `error` |
| `message` | 否 | 失败时从响应提取提示文案 |
| `stop` | 否 | 失败后是否立即停止重试（如密码错误、账号锁定） |
| `error` | 否 | 最终失败文案 |
| `sessionTtlMinutes` | 否 | 登录会话内存缓存时长（分钟），默认 `15`，范围 1–120；仅引擎进程内存，不落盘 |
| `sessionExpired` | 否 | 表达式：判断能力响应是否已掉登录，环境有 `httpStatus`、`finalUrl`、`body`（原始响应文本）；为真则清缓存、重登一次并重试。**只能写在 `login` 内**；Cookie 模式无 `login` 时不会生效，应改用 `acceptHttpError` + `check`/`message` |

- 任一步骤的 `check` 为假时，本轮提前中止并重试下一轮。
- 登录成功后，步骤 `outputs` 会保留给 `prepare` 与所有能力请求。
- 同一次会话里 `Set-Cookie` 进入内存 Cookie 罐，仅匹配签发来源和路径时发送，跨来源跳转不继承显式凭据头；显式写了 `Cookie` 请求头时以声明为准。
- 同一包、版本与配置复用登录会话。超时、配置或版本变更后重新登录。并发调用共享一次登录结果，每次查询仍执行预请求。拓展认证组按 [身份隔离规则](integration.md#拓展认证隔离) 处理。
- 重定向、非 2xx 响应和请求体格式见 [请求规格](#26-通用请求规格-request)。登录方式与失效处理见 [认证指引](extensions/login.md)。

### 2.5 验证码模型 `captcha_models`

新校涉及交互验证时先读 [验证方式](extensions/captcha.md)。以下是已有模型的兼容性参考。客户端不内置验证码模型。需要验证码的包在顶层声明 `captcha_models`，用 `captcha(图片, '模型名')` 识别；第一个参数可以是 `binary: true` 请求返回的图片字节，也可以是图片的 data URI / 裸 Base64 字符串（如 `data:image/jpeg;base64,...`）。支持 GIF / JPEG / PNG 图像解码。

`linear_char`（固定字符窗口灰度线性分类）：

```json
"captcha_models": {
  "zf": {
    "type": "linear_char",
    "alphabet": "0123456789abcdefghijklmnpqrstuvwxy",
    "char_count": 4,
    "margin_x": 22,
    "pad": 2,
    "top": 1,
    "bottom": 5,
    "weights_base64": "<float32 小端权重矩阵的 Base64>"
  }
}
```

`cnn_char`（整图灰度卷积网络，适用于旋转/粘连/噪点验证码）：

```json
"captcha_models": {
  "gdust": {
    "type": "cnn_char",
    "alphabet": "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ",
    "char_count": 4,
    "input_width": 111,
    "input_height": 36,
    "layers": [
      { "op": "conv", "out_channels": 16, "kernel": 5, "stride": 2, "padding": 2, "activation": "relu" },
      { "op": "maxpool", "size": 2, "stride": 2 },
      { "op": "conv", "out_channels": 24, "kernel": 3, "stride": 2, "padding": 1, "activation": "relu" },
      { "op": "maxpool", "size": 2, "stride": 2 },
      { "op": "flatten" },
      { "op": "dense", "out_size": 64, "activation": "relu" },
      { "op": "dense", "out_size": 144, "activation": "linear" }
    ],
    "weights_base64": "<按层顺序排列的小端 float32 权重与偏置>"
  }
}
```

| 字段 | 说明 |
|---|---|
| `type` | 支持 `linear_char`（按字符窗口灰度特征做线性分类）与 `cnn_char`（灰度卷积网络） |
| `alphabet` | 类别表，按权重类别顺序排列，不可重复 |
| `char_count` | 验证码字符数（1–8） |
| `margin_x` / `pad` / `top` / `bottom` | 仅 `linear_char`：切字参数：`piece = (width - margin_x) / (2 * char_count)`，单字符窗口宽 `2*piece + 2*pad`，采样行 `top .. height-bottom-1` |
| `weights_base64` | `linear_char`：`alphabet.length × feature_count` 个权重；`feature_count = 1 + (2*piece + 2*pad) * (height - top - bottom)`。`cnn_char`：按 `layers` 顺序连续存放的各层权重与偏置（conv 为 `[out][in][kernel][kernel]` 后接 `[out]` 偏置；dense 为 `[out][in]` 后接 `[out]` 偏置）；建议单包下载总大小控制在 **1 MB** 以内（新模型优先使用 `float16`；单模型权重硬上限 4 MB） |
| `weights_dtype` | 可选，权重精度：`float32`（默认）或 `float16`（小端半精度，体积减半）；`float16` 按 2 字节/权重存储 |
| `input_width` / `input_height` | 仅 `cnn_char`：模型输入灰度图尺寸（8–512）；输入图尺寸不同时先做双线性缩放 |
| `split_slots` | 仅 `cnn_char`，可选布尔值，默认 `false`。为 `true` 时按字符槽横向切成 `char_count` 个宽 `input_width` 的重叠裁剪（窗口起点 `k * (宽 - input_width) / (char_count - 1)`，高 `input_height`），共享同一套权重逐槽推理，每槽输出 `alphabet.length` 个 logits；此时模型最后一层输出维度应为 `alphabet.length` |
| `layers` | 仅 `cnn_char`：顺序网络层，支持 `conv`（`out_channels` / `kernel` / `stride` / `padding` / `activation`）、`maxpool` / `avgpool`（`size` / 可选 `stride`）、`global_pool`（`mode`: `avg` / `max`）、`dropout`（推理忽略）、`flatten`、`dense`（`out_size` / `activation`）；`activation` 支持 `linear` / `relu` / `leaky_relu` / `sigmoid` / `tanh`；未启用 `split_slots` 时最后一层输出维度必须等于 `char_count × alphabet.length`，启用时等于 `alphabet.length` |
| `preprocess` | 可选对象（`linear_char` / `cnn_char` 均生效）：`invert`（布尔，反色）、`auto_contrast`（布尔，按图像最小/最大值拉伸对比度）、`threshold`（`0-255` 固定阈值或 `"otsu"` 自动阈值；映射为 `value <= threshold ? 0 : 1`，亮=1） |

- 灰度统一按 `(30R + 59G + 11B + 50) / 100 / 255` 计算；预处理顺序：灰度 → `invert` → `auto_contrast` → `threshold` → 归一化。
- `linear_char` 每个字符位取窗口内灰度（越界补 0）加 1 维偏置组成特征，与各类别权重做点积取最大值。
- `cnn_char` 对每个字符位置在对应 `alphabet.length` 个 logits 中取最大值。
- 识别返回空串时，用登录 `check` 判长度触发重试；模型名未声明则表达式求值报错。
- 模型在解析包时校验，缺字段、非法 Base64、层结构错误或权重长度不匹配会导致整包解析失败。
- 最多声明 8 个模型。

### 2.6 通用请求规格 `request`

```json
{
  "method": "POST",
  "url": "trim(baseUrl) + '/course/list'",
  "contentType": "application/x-www-form-urlencoded",
  "vars": [["term", "str(currentTerm)"]],
  "headers": { "Accept": "'application/json'" },
  "body": [["term", "term"]],
  "raw": false,
  "charset": "",
  "binary": false,
  "manualRedirect": false,
  "acceptHttpError": false
}
```

| 字段 | 必填 | 说明 |
|---|---|---|
| `method` | 否 | `GET`（默认）/ `POST` / `PUT` / `DELETE` |
| `url` | 是 | 表达式，求值后为完整 URL |
| `vars` | 否 | 请求内顺序求值的局部变量，供 `url`/`headers`/`body` 引用 |
| `headers` | 否 | 请求头，值是表达式；固定值写成带引号的字符串字面量 |
| `body` | 否 | 请求参数，值是表达式；`GET` 拼查询串，其余按 `contentType` 编码为表单或 JSON。**POST/PUT/DELETE 必须提供非空 `body` 或 `bodyJson`**（客户端 OkHttp 不接受无请求体的 POST；无参数表单可用 `[["_", "'1'"]]`） |
| `bodyJson` | 否 | 整个请求体的结构化表达式（对象/数组字面量或 `toMap`），直接序列化为 JSON 发送，**不做逐值字符串化**，用于嵌套 JSON 接口（如派拉 esc-sso `doLogin` 的 `dataField` 子对象）。不能同时提供非空 `body`；仅非 GET 且 `contentType` 含 json 时生效 |
| `contentType` | 否 | 默认 `application/x-www-form-urlencoded` |
| `raw` | 否 | 默认 `false`；`true` 时响应不解析 JSON，直接作为纯文本 `body`（用于 HTML 页面） |
| `charset` | 否 | 响应字符集（如 `gbk`）；为空时自动从响应前 4 KB 的 `charset=…` 识别；表单请求也用该字符集做中文百分号编码 |
| `binary` | 否 | 默认 `false`；`true` 时响应以原始字节 `ByteArray` 返回（验证码图片） |
| `manualRedirect` | 否 | 默认 `false`。运行时统一逐跳处理 301/302/303/307/308，最多 12 跳。301/302/303 改 GET 并去掉请求体。307/308 默认保留方法，跨来源不转发请求体；设为 `true` 则也改 GET。拒绝 HTTPS 降级跳转 |
| `acceptHttpError` | 否 | 默认 `false`；`true` 时非 2xx 响应不直接抛错，响应体照常交给步骤的 `check`/`message` 判断（如统一认证失败返回 401 且页面带错误提示） |

请求环境：账号字段、`prepare`/`login` 输出、当前 `cookies`、请求级 `vars`；步骤求值时另有 `finalUrl`、`body` 与 `httpStatus`（HTTP 状态码）。

## 3. 必选能力：课表自动更新 `timetable`

在 `capabilities` 中声明 `kind: "timetable"`，用表达式写出请求、周次/学期信息和每行课程字段映射。客户端按周或整学期请求并归并课程，全程纯 HTTP，不依赖 WebView。

### 3.1 `timetable` 字段

```json
{
  "id": "timetable",
  "kind": "timetable",
  "title": "学期课表",
  "action": "同步课表",
  "request": {
    "method": "GET",
    "url": "trim(baseUrl) + '/timetable'",
    "body": [["term", "currentTerm"], ["week", "str(week)"]]
  },
  "once": false,
  "probe": false,
  "check": "body['ok'] == true && body['week'] != null",
  "mergeAdjacent": false,
  "totalWeeks": "termWeeks",
  "weekNumber": "int(body['week'])",
  "term": "currentTerm",
  "maxSections": "14",
  "days": ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"],
  "row": {
    "name": "trim(str(row['name']))",
    "code": "str(row['code'])",
    "group": "''",
    "teacher": "str(row['teacher'])",
    "room": "str(row['room'])",
    "sections": "sections(row['period'], '')",
    "note": "''"
  }
}
```

| 字段 | 必填 | 说明 |
|---|---|---|
| `id` / `kind` | 是 | 固定 `timetable` / `timetable` |
| `title` / `action` | 否 | 展示标题 / 按钮文案 |
| `request` | 是 | 通用请求规格 |
| `check` / `message` / `error` | 否 | 探测、每个候选与各周实际响应解码后先执行 check。为假则按 message 表达式或 error 文案失败，不进入空课表回退。不能依赖 row 或 maxSections |
| `once` | 否 | 默认 `false`；`true` 为整学期一次返回，按 `row.weeks` 展开，首请求仍按 `probe` 决定 `week` 是 null 还是 1，且必须同时声明 `rows` 和 `row.weeks` |
| `probe` | 否 | 默认 `true`；按周模式下先不带 `week` 探测总周数；接口不依赖 `week` 时设 `false` |
| `mergeAdjacent` | 否 | 默认 `false`；把同一天同一课程首尾相接的节次合并（如单节返回接口的 1、2 节 → 1-2 节），并对同课程/教师/教室/星期/起止节次的行合并周次并集 |
| `fallback` | 否 | 仅 `once: true`；主请求解析不到课程时按候选学期顺序重试：`{ "candidates": 表达式(返回变量对象数组), "maxTries": 4 }`，每项基于登录后、预请求前的上下文覆盖学期变量，禁止覆盖凭据和登录输出，再执行 `prepare` 与课表请求，取首个非空结果。候选建议最近学期优先；`prepare` 输出不要与 `defs` 同名，避免重跑时环境优先沿用上一候选旧值 |
| `totalWeeks` | 否 | 总周数；按周模式必填，`once` 模式可省略并按课程周次推断最大周次 |
| `weekNumber` | 否 | 响应周次回显校验，可省略 |
| `term` | 是 | 学期标识（用于课程归组） |
| `maxSections` | 是 | 节次上限（1–30）；运行时过滤超限课程，并暴露为 `maxSections` 变量 |
| `startDate` | 否 | 开学日期 `YYYY-MM-DD`，同步后写入目标课表 |
| `timeSlots` | 否 | 作息列表，支持 `["08:00-08:45", ...]` 或 `{number, start, end}` / `{number, startTime, endTime}`；字符串时段用 `HH:mm`，对象中的起止值也支持 `clockTime` 的紧凑格式。须满足 `end > start`，否则该节次会被客户端丢弃 |
| `days` | 二选一 | 7 个天桶在响应里的键名数组（周一到周日，可少于 7 项）；与 `rows` 互斥 |
| `rows` | 二选一 | 表达式：响应体 → 平铺行数组；与 `days` 互斥 |
| `row` | 是 | 行字段映射，见 3.2 |

**两种数据形态：**

- **按天分桶 `days`**：响应按周一到周日给出各自的课程数组，行内不带星期。
- **平铺行 `rows`**：响应是行数组，每行用 `row.day` 表示星期（1=周一 … 7=周日）。按周模式下每行属于当前 `week`；`once: true` 时用 `row.weeks` 返回周次数组（如 `weekRanges(row['weeks'])`）。
  - 正常空结果请显式返回 `[]`。仅为兼容强智类接口，按周平铺且整个响应体和 `rows` 均为 JSON `null` 时按该周无课处理。对象缺少列表导致的 `null`、整学期和记录的 `null` 均视为格式错误，不能作为空列表继续写入。

### 3.2 `row` 行映射

| 字段 | 必填 | 说明 |
|---|---|---|
| `name` | 是 | 课程名称 |
| `code` | 是 | 课程代码/课序号（可空串） |
| `group` | 否 | 教学班/分组，默认空串 |
| `teacher` | 否 | 教师，默认空串 |
| `room` | 否 | 教室，默认空串 |
| `sections` | 是 | `[起始节, 结束节]`；返回 `null` 则跳过该行；可用 `sections(parts, range)` 解析 `1,2` 或 `1-2`，带“第”“节”的文本先去掉这些字 |
| `note` | 否 | 备注，默认空串 |
| `day` | 平铺必填 | 星期几（1–7） |
| `weeks` | once 必填 | 周次数组（通常用 `weekRanges(...)`） |
| `startTime` | 否 | 单课真实开始时间 `HH:mm`（可选；用于无课间实验课、午间加课等同节次多套时刻的场景，旧消费端会忽略该字段） |
| `endTime` | 否 | 单课真实结束时间 `HH:mm`（可选；需与 `startTime` 成对出现且 `endTime > startTime`） |

行映射可用账号字段、登录与预请求输出、响应和当前 `row`。`rows` 和逐行均提供 `maxSections`，整学期逐行没有 `week`。总周数范围 1–30。

### 3.3 客户端同步行为

- 并发按周请求（或 `once` 单次请求），校验 `weekNumber`/`totalWeeks`/`term`，按「学期 + 课程 + 时段」归并周次。
- 课程 id 以 `cp_<包id>_` 开头；首次同步成功后整表覆盖，目标非空时先提示并取得用户确认。后续同步精确替换本包的课程，保留手工课与其他包导入课程。
- 解析/同步失败展示错误提示，不写入半截数据。

## 4. 可选能力：成绩 / 考试 / 学分要求 `records`

三类可选能力都使用 `kind: "records"`，通过 `id` 接入客户端专属入口：

| 能力 | `id` | 作用 | 语义键 |
|---|---|---|---|
| 成绩查询 | `grades` | 成绩页；参与学分进度计算 | `score`、`credits`、`term`、`type`/`category`、`summary`、`note` |
| 考试安排 | `exams` | 考试页；可同步为考试日程 | `time`、`location`、`seat`、`examName`、`summary`、`note` |
| 学分要求 | `credits` | 学分要求进度（需同时有 `grades`） | `required`、`group`、`match` |

### 4.1 `records` 字段

```json
{
  "id": "grades",
  "kind": "records",
  "title": "成绩查询",
  "action": "查询成绩",
  "request": {
    "method": "GET",
    "url": "trim(baseUrl) + '/grades'"
  },
  "rows": "body['rows']",
  "rowTitle": "str(row['course'])",
  "columns": [
    { "label": "学期", "expr": "str(row['term'])", "key": "term" },
    { "label": "课程", "expr": "str(row['course'])" },
    { "label": "成绩", "expr": "str(row['score'])", "key": "score" },
    { "label": "学分", "expr": "str(row['credit'])", "key": "credits" },
    { "label": "性质", "expr": "str(row['type'])", "key": "type" }
  ],
  "check": "body['ok'] == true && body['rows'] != null",
  "error": "查询失败，请稍后重试"
}
```

| 字段 | 必填 | 说明 |
|---|---|---|
| `id` / `kind` | 是 | 标准包用 `grades` / `exams` / `credits` 或自定义 id。`classrooms` / `water` / `electricity` / `utilities` 保留给[拓展服务](extensions/services.md)。直查时 `kind` 固定 `records` |
| `title` / `action` | 否 | 展示标题 / 按钮文案 |
| `request` | 是 | 通用请求规格 |
| `rows` | 是 | 响应 → 原始行数组（常用 `largestRows(body)` 或 `body['rows']`） |
| `rowTitle` | 是 | 一行 → 标题文本 |
| `columns` | 是 | 列数组，每项 `{ "label"?, "expr", "key"? }`；`expr` 从 `row` 取值，空值自动省略 |
| `prepare` | 否 | 能力专属预请求步骤，结构同 2.3 |
| `auth` | 拓展直查必填 | 引用本拓展 `authProfiles` 中的组名。标准包及网页、应用入口不使用此字段 |
| `parameters` | 否 | 仅拓展包的 `records` 可声明。最多 12 个文本参数，通过 `query['参数名']` 在当前能力内读取，见[拓展查询](extensions/services.md#查询) |
| `check` | 否 | 响应是否为正常页面；为假时用 `message` 抛错，避免把提示页当「暂无数据」 |
| `message` / `error` | 否 | 服务端错误文案 / 兜底错误文案 |
| `pagination` | 否 | 分页查询：`{ "size": 100, "total": 可选表达式, "maxPages": 20 }`；启用后引擎逐页请求并把请求环境变量 `page`（从 1 起）与 `pageSize` 写入 `request.body` 可用；`total` 从当页响应取总数（如 `int(pick(body, ['totalResult']))`），取满即停；无 `total` 时当页不足 `size` 行停止；每页按当页响应解析 `columns`，全部成功后统一返回 |

行/列表达式环境：账号字段、全局与能力 `prepare` 输出、响应 `body`、当前行 `row`；启用 `pagination` 时请求表达式另有 `page`、`pageSize`。

### 4.2 列语义键 `columns[].key`

所有列都会展示在记录详情行；带语义键的列还会用于计算、日程同步和学分进度。

| 能力 | `key` | 含义 |
|---|---|---|
| grades | `score` | 成绩（数字，或 `优/良/中/及格/不及格` 等文本） |
| grades | `credits` | 学分 |
| grades | `term` | 学期（可选；省略时客户端从详情行「学期/学年学期/Term」等常见列名解析） |
| grades | `type` / `category` | 课程性质 / 课程归属（用于学分要求匹配） |
| grades | `summary` | 可选：卡片第一行摘要；省略时由未排除的详情列自动拼接 |
| grades | `note` | 可选：卡片第二行备注（默认 `primary` 色显示） |
| exams | `time` | 考试时间文本；客户端内置常见日期时间解析，如 `2026-01-10 09:00`、`2026年1月10日 09:00-11:00` |
| exams | `location` | 考试地点 |
| exams | `seat` | 座位号 |
| exams | `examName` | 考试名称/类型，会写进日程备注 |
| exams | `summary` | 可选：卡片第一行摘要；省略时用「地点 ｜ 座位」拼接 |
| exams | `note` | 卡片第二行备注（默认 `primary` 色显示） |
| credits | `required` | 要求学分 |
| credits | `done` | 已修/实修学分（可选；用于教务直接返回培养方案总已修学分且无法按课程性质逐门匹配汇总的场景） |
| credits | `group` | 要求分组（默认「毕业学分要求」；总览优先展示「毕业学分要求」，其次「公选课学分要求」，其他展示第一组） |
| credits | `match` | 与成绩哪列匹配：`type` / `category` / `title`；省略时分组含「公选」按 `category`，否则按 `type` |

> 通用简易解析在客户端内置：成绩/学分字段也支持从详情行的「成绩/学分/Grade/Credits」等常见列名回退读取。功能包优先给出语义键，不需要为这些通用逻辑重复写包内表达式。

分页结果不完整时停止提交。总数为正且未取齐、中途空页、重复页或满页触顶均需排查，不可当作成功。未知总数时以短页作为结束依据。

## 5. 表达式语言

请求参数、响应提取、列与行映射使用同一套 JS 子集表达式，无副作用，有步数与嵌套深度上限。

- 字面量：字符串 `"…"` / `'…'`（支持 `\n \t \r \\ \" \' \uXXXX`）、整数、`true`/`false`/`null`、数组、对象
- 运算：`+ - * / %`、`== != < <= > >=`、`&& || !`、三元 `cond ? a : b`；`+` 任一侧为字符串即拼接
- 变量与索引：`x`、`obj["key"]`、`list[i]`、`s[i]`（越界返回 `null`）
- 函数：`fn(a, b) { 表达式 }`；支持 `let x = expr; ...; 结果` 与块 `{ 语句; 结果 }`；无 `if`，条件用三元
- 正则转义：JSON 字符串里写 `\\d`、`\\s`
- 内置函数：
  - 基础：`len` `str` `int` `trim` `replace(s, from, to)` `range(n)` / `range(start, end)` `map` `filter` `flatMap` `join` `has(list, item)`（仅判数组成员，不支持对象键检查，判对象键用 `obj['k'] != null`） `max(a, b)` / `min(a, b)`（仅收两个整数参数，不支持直接传数组） `pick(obj, keys[])`
  - 字符串：`charAt` `charCodeAt` `substring(s, start[, end])` `padStart(s, width, pad)` `takeLast(s, n)` `chunk(s, n)` `split` `contains` `indexOf` `stripTags(html)`
  - 正则：`regexFirst(text, pattern[, group])` `regexAll(...)` `regexReplace(text, pattern, replacement)`（默认取第 1 个捕获组，无捕获组取整段）
  - 页面/表格：`htmlGrid(html[, selector])`（展开 HTML 表格，处理 `rowspan`/`colspan`，返回 `{ row, col, text, html }`）`htmlGrids(html)` `largestRows(body)`
  - 教务：`sections(parts, range)` `weekRanges(text)`（解析 `1-8,10周`、`1-16(周)`、`1-15单,2-16双` 等，无法识别的分段跳过、保留其余有效周次）`md5` `base36` `urlEncode(text[, charset])` `toMap` `today()`
  - 编码/加密：`reverse(text)`（仅反转字符串，不支持反转数组；反转数组可用 `map(range(0, len(arr)), fn(i) { arr[len(arr) - 1 - i] })`） `base64Encode` `base64Decode` `base64DecodeBytes` `hexEncode` `hexDecode` `hexDecodeBytes` `aesCbcEncrypt(text, key, iv)`（AES-128/192/256 CBC + PKCS7，key/iv 可为 UTF-8 文本或原始字节、iv 须 16 字节，输出 Base64）`aesCbcDecrypt(base64 或字节, key, iv)` `rsaEncrypt(text, publicKeyBase64 或字节)`（RSA PKCS#1 v1.5，输出 Base64；公钥为 Base64 DER 或原始 DER，接受 X.509 SubjectPublicKeyInfo 或裸 PKCS#1 RSAPublicKey，支持 1024–4096 位模数；用于登录页动态下发公钥加密密码，如派拉 esc-sso `doLogin`）`randomString(chars, length)`
  - 字节原语：表达式没有独立的 byte 字面量，但 `base64DecodeBytes(text)` / `hexDecodeBytes(text)` 返回原始字节（`binary: true` 的响应本身也是字节）；`base64Encode` / `hexEncode` / `md5` / `sha1` / `sha256` 与 AES/DES/3DES/RSA 的明文、密钥、IV 参数既接受 UTF-8 字符串也接受原始字节，`*Decrypt` 密文参数可为 Base64 字符串或原始字节。动态下发的 Base64/Hex 密钥无需客户端新增专用函数，直接组合即可，如 `aesEcbEncrypt(password, base64DecodeBytes(croypto))`。
  - 哈希：`sha1(text)` `sha256(text)`（输出小写 hex；`md5` 见「教务」行）
  - AES-ECB：`aesEcbEncrypt(text, key)` `aesEcbDecrypt(base64 或字节, key)`（AES-128/192/256 ECB + PKCS7，key 可为 UTF-8 文本或原始字节 16/24/32 字节，输出 Base64）
  - DES / 3DES：`desEcbEncrypt(text, key)` `desEcbDecrypt(base64 或字节, key)` `desCbcEncrypt(text, key, iv)` `desCbcDecrypt(base64 或字节, key, iv)` `tripleDesEcbEncrypt(text, key)` `tripleDesEcbDecrypt(base64 或字节, key)` `tripleDesCbcEncrypt(text, key, iv)` `tripleDesCbcDecrypt(base64 或字节, key, iv)`（PKCS7；DES key 8 字节、3DES key 16/24 字节（16 字节为 K1K2K1）、CBC iv 8 字节，可为 UTF-8 文本或原始字节，输出 Base64；3DES 为 EDE 顺序）
  - 验证码：`captcha(imageBytes 或 data URI/Base64 字符串, modelName)`

### 5.1 日期、学期和选项

日期用本地公历 `YYYY-MM-DD`。优先使用学校返回的当前学期与校历。需要日期推算时，由学校指定月份、学期编码和回退顺序。

| 表达式 | 结果 |
|---|---|
| `academicTerm(date[, offset, spring, autumn])` | 两学期制，默认偏移 0、春季 2 月、秋季 8 月。偏移范围 −100 至 100，月份满足 `1 ≤ spring < autumn ≤ 12`。秋季为第 1 学期，春季为第 2 学期 |
| `daysBetween(start, end)` | 结束日减开始日的天数，可为负数 |
| `addDays(date, days)` | 按自然日偏移，返回日期字符串 |
| `clockTime(value)` | 将 `830`、`0830`、`8:30` 或 `08:30` 规范为 `08:30`，无效值返回空串 |
| `htmlOptionValues(html, id)` | 取首个 id 匹配的 select 中所有非空 value，去首尾空格，保留顺序和重复项。无匹配返回空数组 |

`academicTerm('2027-01-31')` 返回 `{"year":2026,"number":1,"schoolYear":"2026-2027","id":"2026-2027-1"}`。1 月切换春季的学校用 `academicTerm(today(), 0, 1)`。候选学期按学校指定的偏移顺序生成，例如 `map([-1, -2, 1], fn(n) { {termId: academicTerm(today(), n)['id']} })`。

[共用样例](../examples/expressions.json) 由客户端和仓库工具分别求值。依赖这些函数或动态选项默认映射的包需要配套客户端，先升级应用再发布包。
