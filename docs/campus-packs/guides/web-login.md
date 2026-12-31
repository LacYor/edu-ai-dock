# 网页登录 `webLogin`

部分学校需要用户在门户中完成扫码或企业微信认证。门户入口和教务查询目录可以分属同一学校的不同主机。此扩展将认证交互交给客户端，功能包声明入口、提示和会话验证条件。

## 声明

以下为清单片段。未声明 `webLogin` 的包沿用原有登录方式。

```json
{
  "webLogin": {
    "entry": "https://portal.example.edu.cn/",
    "guide": "登录门户后进入教务系统。"
  },
  "fields": [
    { "key": "cookie", "kind": "secret", "required": true },
    { "key": "baseUrl", "kind": "url", "required": true, "default": "https://jw.example.edu.cn/gateway/jwglxt/" }
  ]
}
```

- `webLogin` 仅含 `entry` 和 `guide`，两者必填。`guide` 为非空文案或多语言对象。不可同时声明 `login`。
- 默认要求 `entry` 和 `baseUrl.default` 都符合 `https://<主机>.<学校>.edu.cn/<目录>/`，学校部分相同。主机与学校各为一段小写字母、数字或连字符。路径可以是根目录，也可以包含多段字母、数字、下划线或连字符。目录以斜杠结尾，不带端口、查询串或片段。
- `cookie` 不得预填。客户端验证时仅执行首个预请求，故 `prepare[0].check` 必须能独立识别已登录的教务页面。登录页或错误页也可能返回 HTTP 200，应同时检查业务数据。

## 使用独立 .cn 域名的学校

对于 `https://<主机>.<学校>.cn/<目录>/`，维护者核对校方公开入口及教务目录后，在 `catalog.json` 顶层按包 id 登记完整地址对。两个主机须在同一个学校域下，主机和学校均为有效的小写 DNS 标签，学校域不得是 `com.cn` 等公共后缀。路径限制与默认规则一致。

```json
{
  "webLoginApprovals": {
    "demo": {
      "entry": "https://portal.example.cn/",
      "target": "https://jw.example.cn/academic/"
    }
  }
}
```

1. 维护者执行 `python3 pack.py index --write` 并复核生成的 `index.json`。可先登记供调试使用，登记本身不会生成学校条目。
2. 标准包仍只填写 `webLogin.entry`、`webLogin.guide` 及原有字段。包 id、入口和 `baseUrl.default` 必须分别与索引中的键、`entry`、`target` 完全相同。包内不能自行授予权限。
3. 客户端从仓库索引读取登记。调试前先刷新索引，离线时使用本地有效索引。缺少登记或地址不符时拒绝加载该包。撤回登记后，已缓存的包在下次读取时也应复核。
4. 先发布兼容客户端，再分发依赖该能力的标准包。更换地址时同步更新登记和标准包版本，重新验证登录。

## 会话范围

1. 客户端打开 `entry`，显示 `guide`。用户完成认证后，客户端按教务目录取得会话，验证通过后才保存到本机。
2. 实际 `baseUrl` 必须等于声明的默认值。需要其他网关或子目录时，由包维护者更新默认值并重新验证。客户端拒绝将已保存的会话转发到用户临时输入的地址。
3. 请求路径限于该 HTTPS 目录内，路径不得含反斜杠、百分号或单独的 `.`、`..` 段。客户端负责发送和续期会话。表达式不可依赖 `cookie`、`cookies`，请求头不得声明 `Cookie`。
4. 教务请求返回重定向、401 或 403 时停止并提示重新登录。其他错误按 [通用请求与校验规则](../protocol.md) 处理。

## 客户端支持和发布

[NexioSchedule 的实现](https://github.com/HaoZai000/NexioSchedule/commit/be9cbc2b8fbdbd43c6651729d14b89dc4f3a0607)使用此声明。早期草案中的 `webSession` 与 `weComPortal` 不属于本提案。协议版本仍为 2，旧客户端可能忽略可选字段。依赖该能力的包应在目标客户端发布支持后再分发，暂不支持的消费端应提示用户升级或跳过该包。
