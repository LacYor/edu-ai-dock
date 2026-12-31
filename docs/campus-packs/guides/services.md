# 校园拓展服务

先按[适配主流程](../workflow.md)确认学校和包 id。下文命令在 `campus-packs/` 执行，`$id` 代表已有标准包的目录名。应用预览、认证隔离及发布见 [集成维护](../integration.md)。

## 从哪份文件开始

每个学校或通用系统只维护一个目录。标准包独立安装和验证。拓展可独立升版、暂时失效或撤下，不改变学校 id，不要求用户重新建课表。

```text
packs/<id>/
  standard.json      必需。课表，以及可选的成绩、考试和学分
  extension.json     可选。空教室查询和水电管理
cases/<id>/
  *.json             合成响应。拓展用例指定 "package": "extension"
```

- 已有实例见 [强智标准包](../../../campus-packs/packs/qiangzhi/standard.json)、[强智拓展](../../../campus-packs/packs/qiangzhi/extension.json) 和 [空教室样例](../../../campus-packs/cases/qiangzhi/classrooms.json)。
- [西南大学拓展](../../../campus-packs/packs/swu/extension.json) 演示校区、教学楼、楼层、节次筛选和 JSON 分页。[空教室与电费双认证示例](../../../campus-packs/examples/example_u/extension.json) 使用虚构的独立生活服务，演示房间号和余额映射。示例不进入索引，不能据此认定学校已开通电费查询。
- 拓展能力不重复写入标准包。登录、接口、列、校验、分页和表达式沿用 [v2 协议](../protocol.md)。标准包与拓展包分别不超过 1 MiB。

## 学校应用入口

`kind: "app"` 只声明 `packageName`、`appName` 和 `guide`，并可成对提供 `webTitle`、`webAlternative`。备用地址限固定 HTTPS 页面，不带查询参数和片段。Android 只通过普通启动器打开应用，不携带教务凭据、短信验证码或定位数据。需要预先查询安装状态时，由客户端按目标平台核对包可见性。其他平台展示操作说明和可用的网页链接。纯应用入口不用额外账号配置，首次授权和统一登录由学生在官方应用中自行完成。

## 适配步骤

1. 查找已验证的学校脚本和当前标准包，确认用户授权的服务范围。确认服务归属、身份来源、真实响应和学校官方网页。真实缴费、提交申请均不得作为自动测试。
2. 在 `campus-packs` 执行 `python3 pack.py extend "$id" --service classrooms` 或 `python3 pack.py extend "$id" --service electricity`。只给已有标准包新增文件，已有拓展时在同一份 `capabilities` 数组追加。默认模板是固定网页入口，直查时改为 `records`，删除顶层能力的 `url`，使用 `request.url` 表达式。
3. 在 `authProfiles` 中按身份配置认证组。每个直查能力用 `auth` 指定组名。用 `fields` 声明该组的额外配置，用 `parameters` 收集当前查询的日期、教学楼、房间等参数。网页和应用入口不绑定账号。
4. 直查能力补下方的离线样例。网页或应用入口核对官方地址或包名。在 [接入手册](../authoring.md) 完成升版、校验和 PR 说明。删除拓展须单独审核。

## 多认证与表单

同一个拓展可以同时使用教务账号和多套独立账号。每个直查能力只选一组，多个能力可以共用一组。例如[双认证示例](../../../campus-packs/examples/example_u/extension.json)中，空教室使用 `academic`，电费使用 `living`。如果水费和电费属于相同的生活服务系统，两者都填 `"auth": "living"`。水费另有账号时，新增一个独立组并只修改水费的绑定。

| 位置 | 约定 |
|---|---|
| 顶层 `protocol_version`、`id`、`version` | 分别为整数 2、与学校目录一致的标识、拓展独立版本 |
| 顶层 `authProfiles` | 对象，键为稳定组名，格式与包 id 相同。每组都要被直查能力引用。纯网页或应用包省略该对象 |
| 组内 `mode: "standard"` | 复用标准包的字段、登录、预请求、定义和验证码模型。只允许增加不同名的表单字段，禁止重写认证流程。仅限同一受信系统 |
| 组内 `mode: "independent"` | 仅使用本组的 `fields`、`login`、`prepare`、`defs`、`captcha_models`。可按需省略。不同组可使用相同字段名、输出名、定义名和模型名 |
| 组内 `label` | 可选的组标题，支持多语言。省略时可用该组的服务标题展示 |
| 组内 `fields` | 可选，各项需有标签。密码、票据用 `kind: "secret"`，禁止预填。新增字段时该组需有有效的 `login.success` 或带 `check` 的组级 `prepare`，不得用其他组的成功判定代替 |
| `capabilities[].auth` | `records` 必填，值为已声明组名。缺失或未知时拒绝，不能回落到教务身份。`web` 和 `app` 禁止填写 |

### 从单认证迁移

将原拓展顶层 `auth` 的值移到 `authProfiles.<组名>.mode`，把顶层的 `fields`、`login`、`prepare`、`defs`、`captcha_models` 一并移入该组。每个 `records` 填写 `auth` 引用，能力级 `prepare` 保留原位。纯网页或应用包删除原顶层 `auth` 即可。工具只接受新结构。用 `python3 pack.py inspect "$id"` 查看认证组与服务的对应关系。

索引仍只列拓展版本、路径和能力 id，不存表单、组名或凭据。先由客户端实现并验收新结构，再发布迁移后的拓展文件。旧客户端无法解析时应停用该拓展，保留标准包。

## 能力选择

| id | 使用方式 | 首页 |
|---|---|---|
| `classrooms` | `records`、`web` 或 `app`。建议列键 `campus/building/capacity/slots`，建议标题为教室号 | 空教室查询 |
| `water` | 水费账单或余额 | 水电管理 |
| `electricity` | 电费账单或余额 | 水电管理 |
| `utilities` | 学校只提供一笔合并账单 | 水电管理 |

水费、电费可各自单独存在，也可同时存在，后者先显示两个选择。合账和分账互斥。水电的 `records` 可按学校实际数据给余额、单位、房间、账期、用量、更新时间等列。直接保存学校返回的显示精度。涉及支付时只能交给学校官方网页。不要把余额不足和缴费成功混为一谈。

这四个 id 只在 `extension.json` 声明。它们共用 `records`、`web`、`app` 三种入口。索引中的 `extension.capabilities` 仅列 id，入口类型、显示标题、表单和表达式从拓展文件读取。其他自定义记录仍可使用标准包的 `records`。

建议用房间号或账期作电费记录标题。余额、用量、更新时间可分别用 `balance`、`usage`、`updatedAt`，单位在列标签或单独的 `unit` 列说明。这些是展示约定，不触发金额计算。保留学校返回的字符串精度，如 `"8.20"`，数值型响应无法保证保留尾零。零余额和负余额都要正常显示，缺失余额不能补成零。仅有电量的接口应标明 kWh，不能标为元。

### 查询

直查使用 `kind: "records"`。省略 `parameters` 时打开即查，否则用户填写表单后提交。每个能力最多 12 个参数，每项声明唯一的 `key`、非空 `label`。可选 `default` 为字符串，`required` 默认 true。只在当前能力中读取 `query['参数名']`。应用提交去除首尾空格的字符串。

| `widget` | 包内声明 | 提交值 |
|---|---|---|
| `text`（默认） | 文本输入 | 输入内容 |
| `date` | 本周和下周，未指定默认值时取本地当天 | `YYYY-MM-DD` |
| `range` | 整数 `min` 和 `max`，跨度至多 200，默认值两端均在范围内 | `开始-结束` |
| `time` | 仅共享标准认证，标准课表须有 `timeSlots`，默认节次范围为 1–30 以内 | `开始节次-结束节次`，具体时刻由应用按重叠区间换算 |
| `dropdown`、`dialog` | 静态 `options`、动态 `optionsSource` 或两者 | 选项的 `value` |

范围和时间的非空默认值须使用提交格式。静态选项写 `value`、`label`，可加 `when` 按其他参数的值过滤。选项依赖不能成环。用户改动上游参数后，应用依次清理失效选择。

动态选项只允许只读 GET。`dependsOn` 列出影响选项的参数，表达式只读取这些依赖项，依赖变化时重新加载。不能接收二进制响应。请求使用 `url`、`headers`、`body`，由应用编码查询参数。响应先执行可选 `check`，再由 `rows` 取数组。`value` 和 `label` 默认读取 `row['value']`、`row['label']`，字段不同时覆盖。动态项追加在静态项后，按值去重。失败时保留静态项并提供重试。

示例中[西南大学](../../../campus-packs/packs/swu/extension.json)的校区变化会触发教学楼和楼层重载。教学楼变化只影响楼层。下游选择失效时清空旧值，避免把旧校区楼号带入新查询。

- 参数名使用字母或下划线开头的 ASCII 标识符，最长 32 字符。`query` 是保留名，字段、定义、请求变量和步骤输出不得覆盖。登录和组级预请求不能读取查询表单。校验器会按能力核对 `query['room']` 等直接索引的字符串键，包括经 `defs` 间接使用的键。动态拼接的键仍需样例核对。
- 能力级预请求和查询只使用 GET 或 POST。逐项确认实际行为只读，尤其是 POST。自动重试、翻页都不能扣费、写入或提交申请。
- 用 `check` 区分业务成功、授权失效和错误响应，再对成功响应求 `rows`。正常无数据返回空数组。强智样例接受空数组、带教室名的单对象或教室列表，未知空结构需核实后再扩展。西南大学按业务码和列表节点判断。

### 离线验收

在 `cases/<id>/` 添加 `"package": "extension"` 样例。正常结果与合法空表用 `stage: "rows"`，授权过期和失败用 `stage: "check"` 并期望 `false`。拓展的行回放会先执行已声明的 `check`。用 `"context": {"query": {"room": "A101"}}` 提供合成参数，省略的参数取声明的默认值，必填项不能留空。由能力 id 自动选择认证组，`context` 只可补本组登录和预请求输出、本能力预请求输出、查询参数及已启用的分页变量。不要在样例中填写凭据。

运行 `python3 -m unittest discover -s tests` 验证[电费示例与组合测试](../../../campus-packs/tests/test_services.py)，再运行 `python3 pack.py check --all` 回放正式包样例。组合测试只核对声明能否在不同标准包环境下解析。上线前仍需核对校方授权、请求、总条数、精度和异常提示，由集成方验收客户端的入口、身份隔离、切校、更新与下架。

### 官方网页

```json
{
  "protocol_version": 2,
  "id": "example_u",
  "version": "1.0.0",
  "capabilities": [
    {"id":"classrooms","kind":"web","title":"空教室查询","url":"https://school.example.invalid/rooms"}
  ]
}
```

`url` 是固定 HTTPS 字符串。点击后交给系统浏览器，学校完成登录、权限申请和验证，不转交客户端密码或 Cookie。纯网页包不收集账号。
