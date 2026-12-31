# 表达式语言与内置函数速查

所有请求参数、判定、行映射与列取值共用同一套**无副作用 JS 子集表达式**（有步数与嵌套深度上限）。

> 实际求值与内置函数以 `campus-packs/campus_expr.py` 为准（客户端引擎镜像，作者只读，不要修改）。

## 1. 基础语法

- **字面量**：字符串 `"..."` / `'...'`（支持 `\n \t \r \\ \" \' \uXXXX`）、整数、`true` / `false` / `null`、数组 `[...]`、对象 `{...}`。
- **运算**：`+ - * / %`、`== != < <= > >=`、`&& || !`、三元 `cond ? a : b`。`+` 任一侧为字符串即拼接。
- **访问**：`x`、`obj['key']`、`list[i]`、`s[i]`（越界返回 `null`）。
- **函数与局部绑定**：`fn(a, b) { 表达式 }`；支持 `let x = expr; ...; 结果` 与块 `{ 语句; 结果 }`。**没有 `if` 语句**，条件一律用三元。
- **JSON 中的正则**：字符串里的反斜杠须双重转义，例如 `\\d`、`\\s`。
- **本地单条求值调试**（在 `campus-packs/` 下）：
  ```bash
  python3 campus_expr.py "weekRanges(pick(row,['zcd']))" --env '{"row":{"zcd":"1-8,10"}}'
  ```

## 2. 分阶段可见变量（作用域白名单）

`validate_pack.py` 会从每个引用点递归展开 `defs` 并检查自由变量；不可依赖尚未产生的变量。

| 阶段 | 可读变量 | 禁止 / 易错点 |
| --- | --- | --- |
| 请求（`url`/`headers`/`body`/`bodyJson`） | 账号 `fields`、此前步骤 `outputs`、当前阶段变量、按顺序已定义的 `vars`、`cookies` | `cookies` 仅在请求头/体求值时带目标匹配串（URL 与局部变量为空串）；不能引用本步 `body` |
| 步骤 `check` / `message` | 此前环境 + 本次 `body`、`finalUrl`、`httpStatus` | 不可读取本步尚未求值的 `outputs` 或请求 `vars` |
| 步骤 `outputs` | 此前环境 + `body`、`finalUrl`、`httpStatus` + 本步更早的 `outputs` | 避免与 `defs` 同名 |
| `login.success` | 最后一步响应与已产出的登录 `outputs` | `stop` / `message` 不可假设后续步骤完成 |
| `login.sessionExpired` | `httpStatus`、`finalUrl`、`body`（原始文本，二进制时为空串） | 只能写在 `login` 内 |
| 课表首响应 / `check` | 账号、登录与预请求输出、`body`/`finalUrl`/`httpStatus`、`week` | 探测时 `week` 可能为 `null`；**不可依赖 `row` 或 `maxSections`** |
| 课表 `rows` / `row` | 上述环境 + `maxSections` + 当前 `row`（仅 `row.*`） | 整学期逐行没有 `week`；分桶星期由桶索引决定 |
| 记录 `records` | 账号、全局及该能力专属 `prepare` 输出、响应、`row`（行/列） | 启用分页后才提供 `page` / `pageSize`，不在预请求中使用 |
| 拓展直查 | 所选组字段、登录与预请求输出、本能力 `query`、能力级预请求输出 | `query` 是保留名。登录和组级预请求无查询表单，禁止引用其他组的变量 |
| 动态选项 `optionsSource` | `dependsOn` 声明的参数及该请求环境，`value` / `label` 可用 `row` | 只读 GET。`defs` 间接引用也受声明约束，依赖不得成环 |

## 3. 内置函数总览

清单以 [`BUILTIN_NAMES`](../../campus-packs/campus_expr.py) 为准。新增函数的跨端输入、返回类型与边界用例见[共享表达式样例](../../campus-packs/examples/expressions.json)。

### 日期、学期和选项

日期参数须为有效的 `YYYY-MM-DD`。无效日期或分界月份会导致求值失败。学校专用的学期编码和短学期规则由包映射。

| 函数 | 行为与例子 |
| --- | --- |
| `academicTerm(date[, offset, spring, autumn])` | 默认偏移 0、春季 2 月、秋季 8 月。春季为第 2 学期，秋季为第 1 学期。偏移按学期计算，范围 −100 到 100，且 `1 ≤ spring < autumn ≤ 12` |
| `daysBetween(start, end)` | 后者减前者的自然日数，可为负。`daysBetween('2024-02-28', '2024-03-01')` 返回 `2` |
| `addDays(date, days)` | 返回偏移后的日期。`addDays('2024-03-01', -1)` 返回 `'2024-02-29'` |
| `clockTime(value)` | `830`、`'0830'`、`'8:30'` 统一为 `'08:30'`。无效时间如 `'24:01'` 返回空串 |
| `htmlOptionValues(html, id)` | 取首个 id 精确匹配的 select 中所有非空 option value，去掉首尾空白，保留顺序、重复值和前导零。无匹配返回 `[]` |

`academicTerm('2027-01-31')` 返回 `{"year":2026,"number":1,"schoolYear":"2026-2027","id":"2026-2027-1"}`。默认分界下，`academicTerm('2027-02-01')['id']` 和 `academicTerm('2027-08-01', -1)['id']` 均为 `'2026-2027-2'`。

### 基础与集合

| 函数 | 说明 |
| --- | --- |
| `len(x)` | 字符串、数组或对象长度 |
| `str(x)` | 转为字符串 |
| `int(x)` | 转为整数（**先校验非空与格式，防坏行抛错**） |
| `trim(s)` | 去除首尾空白（**禁止用于密码/Cookie 等 `secret`**） |
| `replace(s, from, to)` | 字面量字符串替换 |
| `range(n)` / `range(start, end)` | 生成左闭右开的整数序列 |
| `map(list, fn)` | 映射数组元素 |
| `filter(list, fn)` | 过滤数组元素 |
| `flatMap(list, fn)` | 映射并展开一层 |
| `join(list, sep)` | 以分隔符拼接数组 |
| `has(list, item)` | **仅判数组成员**（判对象键存在用 `obj['k'] != null`） |
| `max(a, b)` / `min(a, b)` | **仅收两个整数参数**（不可传数组） |
| `pick(obj, keys[])` | 按候选键名取首个非空文本值（**不要用于提取列表字段**） |

### 字符串与正则

| 函数 | 说明 |
| --- | --- |
| `charAt(s, i)` | 取第 `i` 个字符 |
| `charCodeAt(s, i)` | 取字符编码 |
| `substring(s, start[, end])` | 截取子串 |
| `padStart(s, width, pad)` | 左侧填充 |
| `takeLast(s, n)` | 取末尾 `n` 个字符 |
| `chunk(s, n)` | 按长度切分字符串 |
| `split(s, sep)` | 按分隔符拆分 |
| `contains(s, sub)` | 子串包含判定（HTML 片段请改用容空格正则） |
| `indexOf(s, sub)` | 查找子串索引（未找到 `-1`） |
| `stripTags(html)` | 去除 HTML 标签 |
| `regexFirst(text, pattern[, group])` | 首个正则匹配（默认第 1 捕获组，无分组取整段） |
| `regexAll(text, pattern[, group])` | 全部正则匹配数组 |
| `regexReplace(text, pattern, replacement)` | 正则替换 |

### 页面解析与教务专用

| 函数 | 说明 |
| --- | --- |
| `htmlGrid(html[, selector])` | 展开 HTML 表格（处理 `rowspan`/`colspan`），返回 `{ row, col, text, html }` |
| `htmlGrids(html)` | 展开页面内全部 HTML 表格 |
| `largestRows(body)` | 自动挑选响应体中最大的行数组 |
| `sections(parts, range)` | 解析 `1,2` 或 `1-2` 为 `[起, 止]`。先去掉“第”和“节”，无效范围返回 `null` |
| `weekRanges(text)` | 解析 `1-8,10周`、`1-15单,2-16双` 等，跳过坏段并保留有效周次 |
| `base36(n)` | 36 进制编码 |
| `urlEncode(text[, charset])` | URL 百分号编码 |
| `toMap(pairs)` | 将二元组数组转为对象 |
| `today()` | 当前日期 |
| `randomString(chars, length)` | 从字符集生成随机字符串（如 AES 随机前缀） |

### 编码、字节与哈希

| 函数 | 说明 |
| --- | --- |
| `reverse(text)` | **仅反转字符串**（反转数组请用 `map(range(0, len(arr)), fn(i) { arr[len(arr) - 1 - i] })`） |
| `base64Encode(data)` | Base64 编码（接受 UTF-8 文本或原始字节） |
| `base64Decode(text)` | Base64 解码为文本 |
| `base64DecodeBytes(text)` | Base64 解码为原始字节（用于动态密钥/IV） |
| `hexEncode(data)` | 小写十六进制编码 |
| `hexDecode(text)` | 十六进制解码为文本 |
| `hexDecodeBytes(text)` | 十六进制解码为原始字节 |
| `md5(data)` | MD5 小写 hex |
| `sha1(data)` | SHA-1 小写 hex |
| `sha256(data)` | SHA-256 小写 hex |

### 对称/非对称加密与验证码

| 函数 | 说明 |
| --- | --- |
| `aesCbcEncrypt(text, key, iv)` / `aesCbcDecrypt(data, key, iv)` | AES-128/192/256 CBC + PKCS7（`iv` 16 字节），输出 Base64 |
| `aesEcbEncrypt(text, key)` / `aesEcbDecrypt(data, key)` | AES-128/192/256 ECB + PKCS7，输出 Base64 |
| `desEcbEncrypt(text, key)` / `desEcbDecrypt(data, key)` | DES ECB + PKCS7（`key` 8 字节），输出 Base64 |
| `desCbcEncrypt(text, key, iv)` / `desCbcDecrypt(data, key, iv)` | DES CBC + PKCS7（`key`/`iv` 8 字节），输出 Base64 |
| `tripleDesEcbEncrypt(text, key)` / `tripleDesEcbDecrypt(data, key)` | 3DES EDE ECB + PKCS7（`key` 16/24 字节），输出 Base64 |
| `tripleDesCbcEncrypt(text, key, iv)` / `tripleDesCbcDecrypt(data, key, iv)` | 3DES EDE CBC + PKCS7（`key` 16/24、`iv` 8 字节），输出 Base64 |
| `rsaEncrypt(text, publicKey)` | RSA PKCS#1 v1.5（1024–4096 位，接受 Base64/原始 DER，SPKI 或 PKCS#1），输出 Base64 |
| `captcha(image[, modelName])` | 调用包内 `captcha_models.<modelName>` 识别字节/data URI/Base64 图片 |

> 加密与哈希函数的明文、密钥、IV 接受 UTF-8 文本或原始字节。解密函数接受 Base64 或原始密文。核对现有声明时以合成用例为准，不在样例中放入真实凭据。

## 4. 高频误区清单

1. **直接 `int(pick(...))` 遇到坏行报错**：必须先判空与数字格式（如 `regexFirst(trim(str(...)), '^[0-9]+$', 0) != ''`），再转整数。
2. **用 `pick` 取列表**：`pick` 会把数组字符串化；列表字段直接写 `row['weeks']`。
3. **`has(obj, 'key')`**：`has` 只判数组成员；对象判键用 `obj['key'] != null`。
4. **`max(arr)` / `reverse(arr)`**：前者只收两个整数，后者只收字符串。
5. **用无空格字面量 `contains` 匹配 HTML**：网页空格/换行/属性顺序易变，请用容空格正则。
6. **在 `check` 里只判断键名文本**：`{"datas": null}` 也会通过；应校验真实数据节点与类型。
