# AGENTS.md — 校园功能包 AI 入口

完整规范已统一收口至仓库根目录 [`docs/`](../docs/README.md)，本文件仅保留导航与不可违反的底线。

## 开始前必读顺序

1. [隐私与安全边界](../docs/privacy-and-security.md)（凭据零留存、原样传递、合成样例、侦察上限、清理）
2. [适配主流程](../docs/campus-packs/workflow.md)（查参考、授权核对、选择能力和交付）
3. 按需查阅：
   - [维护手册](../docs/campus-packs/authoring.md)（`pack.py`、`catalog.json`、`cases/`、诊断码）
   - [v2 协议](../docs/campus-packs/protocol.md)（字段、能力、`timetable`/`records` 契约）
   - [表达式速查](../docs/campus-packs/expressions.md)（作用域、学期日期、选项与共享用例）
   - [登录与认证](../docs/campus-packs/guides/login-and-auth.md) · [网页登录 `webLogin`](../docs/campus-packs/guides/web-login.md) · [验证码](../docs/campus-packs/guides/captcha.md) · [解析与排障](../docs/campus-packs/guides/parsing.md) · [页面核对](../docs/campus-packs/guides/browser-recon.md)
   - [拓展服务](../docs/campus-packs/guides/services.md)（认证组、查询参数与只读入口）
   - [集成维护](../docs/campus-packs/integration.md)（通用能力、验收与发布）

## 核心铁律速记

- 每个目录有一个 `packs/<id>/standard.json`。空教室、水电使用可选的 `extension.json`，只升变更文件的版本。补齐 `cases/<id>/` 合成样例，用 `pack.py finish <id>` 生成 `index.json`。
- 第一步先查本仓库 `resources/` 与拾光 `shiguang_warehouse`，有已验证脚本就复用其解析语义，但请求仍须真实实测。
- 密码/Cookie/学号/票据严禁入库或写入回复；凭据逐字符原样传递，禁止 `trim`。
- 单校任务不改 `campus_expr.py`、校验器和客户端。缺少原语时给出合成输入、预期结果与受阻步骤。禁止手改 `index.json`。
- 优先复用用户已授权的会话。本人验证交由用户在校方入口完成。查询必须只读，禁止扣费或提交申请。
- 实测登录总次数 ≤ 4、失败 ≤ 2 轮熔断；按 [PR 模板](../.github/PULL_REQUEST_TEMPLATE/campus-pack.md) 区分静态校验、合成样例、真实 HTTP 实测、待客户端验收。
