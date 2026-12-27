# 登录与多跳认证扩展

仅当登录涉及密码加密、统一认证、WebVPN、CAS 或多跳 302 时阅读。`login` / `prepare` 字段定义见 [protocol.md 2.3/2.4](../protocol.md#23-预请求步骤-prepare)。

## 侦察必须记录

1. 用真实浏览器工具实际登录，记录最终地址、每跳 302/`Set-Cookie`、表单字段（含隐藏字段）、提交方式。
2. 重新登录一次抓全登录链：每段 method / URL / 必要请求头 / 请求体字段；密码加密算法与 key/iv/salt 来源（隐藏字段、`generateKey`/`auth/policy` 等接口、JS 常量）及输出编码；响应类型、`Location`、成功标志、失败文案、gzip；登录后会话（Cookie、URL 路径会话 `/(S(xxx))/`、token）。
3. 登录后接口需要的 token / 当前学期 / 隐藏字段，在 `prepare` 或 `login.steps` 先请求并 `outputs`。
4. 成功判定用登录后页面/响应特征；失败提示能识别「密码错误/账号锁定」。

## 常见形态与写法

| 观察到的登录方式 | 采用方案 |
|---|---|
| 表单/接口 POST，密码明文或 md5/sha1/sha256 | `login` 自动登录（`md5`/`sha1`/`sha256` 输出小写 hex） |
| AES-CBC/ECB、DES/3DES 加密（key/iv 来自动态接口或隐藏字段，或「随机前缀+密码」再加密，如正方 CAS `pwdEncryptSalt`、WebVPN enclient） | `aesCbcEncrypt`/`aesEcbEncrypt`/`desCbcEncrypt`/`tripleDesCbcEncrypt` + `base64Encode`/`hexEncode`/`randomString` 组合；动态密钥为 Base64/Hex 时先用 `base64DecodeBytes`/`hexDecodeBytes` 解成原始字节再传入 key/iv（不再需要按编码方式新增专用加密函数） |
| RSA 加密（公钥可从登录页/接口取得，如派拉 esc-sso RSA-1024） | `rsaEncrypt(text, publicKeyBase64)`；`keyId`/`publicKeyId` 必须取自下发公钥的同一次响应；嵌套 JSON 请求体用 `bodyJson` |
| 多跳：门户/WebVPN → SSO → CAS → 教务，每跳 302 且中间 `Set-Cookie` 必须携带 | 运行时按签发来源与路径逐跳匹配 Cookie，不能假设兄弟域共享。仅需将 307/308 也转为 GET 时设置 `"manualRedirect": true`；跨段用 `login.steps` 或 `login`+`prepare`；失败页用 `acceptHttpError: true` 读取；成功判定用登录后页面特征 |
| 图形验证码 | 见 [captcha.md](captcha.md)：能建模则 `captcha_models` + `captcha()`，否则 Cookie 模式 |
| 登录后接口需要 token / 当前学期 / 隐藏字段 | 在 `prepare` 或 `login.steps` 先请求并 `outputs` |
| 无验证码但账号无密码/仅 Cookie 的页面 | Cookie 模式或直接会话请求 |

## WebVPN / 网关类坑

- `baseUrl` 必须是地址栏里真正可用的入口（含 WebVPN 前缀与哈希）；去掉前缀未登录常是 302 → 404。
- 网关 / SSO / CAS / 教务可能不同主机，注意 `sso/jziotlogin`、`sso/xiyoulogin` 等跳转拼法；CAS 票根常需在下一跳作为查询参数或 Cookie 携带。
- 网关登录后可能只需 WebVPN 票据 Cookie，上游教务会话由网关按票据缓存；需确认是否必须再进入一次教务 SSO 页面。
- 响应协商 gzip 但未带 `Content-Encoding` 时确认引擎/平台能解压，否则二进制会被误判登录失败。
- 学生端与管理端接口不同（如 `cjcx_cxXsgrcj.html` vs `cjcx_cxDgXscj.html`），以学生账号实际触发的请求为准。
- URL 路径会话在 `outputs` 提取 `sBase` 拼后续 URL；`__VIEWSTATE` / `execution` / `pwdEncryptSalt` 等隐藏字段先 GET `raw: true` 再 `regexFirst` 提取。

## 重试与会话控制

- `login.attempts`（协议允许 1–6，建议 ≤4；超过 4 次 `validate_pack.py` 会输出风控提醒）用于验证码识别失败等可重试场景；每次尝试从干净 Cookie 罐开始并重跑步骤，重新获取验证码。
- `login.stop` 命中密码错误、账号锁定/冻结时立即停止，不再重试；确认该表达式在失败步骤响应上可求值。
- `sessionTtlMinutes` 控制会话缓存；`sessionExpired` 判断响应已掉登录（401、跳回登录页、被重定向到 CAS 等）。
- 侦察期登录总次数 ≤4，失败最多 2 轮即熔断；收到「密码错误/账号锁定」立即停手。

## 降级 Cookie 模式

无法自动登录或识别不可靠时：

- `fields` 加 `{ "key": "cookie", "label": "登录后的 Cookie", "kind": "secret", "required": true }`；
- 不写 `login`，所有能力请求头加 `"Cookie": "trim(cookie)"`；
- `prepare` 先请求页面校验登录特征，失败时提示用户重新登录并导入 Cookie；
- 仍可交付 `timetable`；回复中说明需要手动获取 Cookie 的步骤与限制。
- 滑块/点选/短信、SM2/SM4、多轮混淆 JS 不反复尝试，直接降级 Cookie。

## 审核高频坑（提交前自查）

- **`sessionExpired` 只在 `login` 下**：顶层写 `sessionExpired` 会被客户端忽略；Cookie 模式没有 `login`，无法用它重登。Cookie 模式的失效提示用 `acceptHttpError: true` + `check`/`message`，且 `check` 必须验证真实数据节点/类型，不能只 `contains` 一个字段名（`{"datas":null}` 也会通过）。
- **不要只凭全站隐藏域判断掉登录**：`contains(body, 'id="csrftoken"')` 在已登录页面也可能成立，曾导致 HBPU 登录后 sync 被误判失效并清缓存重登。应结合 `httpStatus == 401`、`finalUrl` 跳登录页，或同时出现登录表单专属特征（如 `id="yhm"` + `id="csrftoken"`）。
- **`manualRedirect` 的 `finalUrl` 是最终落点**：CAS/SSO 中间跳 `Location` 里的 `ticket=` 可能被后续 302 消费后不再出现在 `finalUrl`；不要把票据提取只押在最终 URL 上，并且登录链每一跳（尤其密码 POST）都要用真实账号实测。
- **跨协议 302 与 Secure Cookie**：OkHttp 不会把 `Secure` Cookie 发往 `http://`；避免 `https` 页面 302 到 `http://` 的统一认证域。若必须跨跳，先用客户端引擎实测，或把 `service`/入口改成 https。
- **显式 Cookie 多跳要实测**：只给首跳写 `Cookie: trim(cookie)` 时，跨域 CAS 仍依赖 `manualRedirect` 吸收 `Set-Cookie`；后续能力步骤重复显式发送原始 Cookie 可能覆盖已建立的教务会话，需按实际链路确认。
- **输出变量不要与 `defs` 同名**：fallback 会基于已带上一候选输出的环境重跑 `prepare`，同名输出引用自身时环境变量优先，会沿用旧值。改用不同变量名或直接展开表达式。
- **默认 `baseUrl` 必须是实测可用入口**：WebVPN 常是路径前缀（如 `/https/<token>/...`），不存在或只写子域默认值会让「前往获取」与 `prepare` 全部不可用；必要时改为必填并说明获取方式。
- **HTML 匹配容空格/引号**：`contains(body, 'id="..."')` 对空格、属性顺序、单双引号敏感，优先 `regexFirst`/`regexReplace` 容空格写法。
