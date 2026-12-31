# AGENTS.md — edu-ai-dock AI 协作总入口

先判断任务线，再读对应文档；**不要跨线修改**。

## 1. 任务分流

| 用户诉求 | 任务线 | 交付物 | 必读顺序 |
| --- | --- | --- | --- |
| 适配学校、修复教务能力或增加空教室与水电服务 | **校园功能包（默认）** | `campus-packs/packs/<id>/standard.json`、按需提供同目录 `extension.json`、合成样例与生成索引 | 1. [隐私与安全](docs/privacy-and-security.md)<br>2. [适配主流程](docs/campus-packs/workflow.md)<br>3. 按需查 [协议](docs/campus-packs/protocol.md) / [表达式](docs/campus-packs/expressions.md) / [拓展服务](docs/campus-packs/guides/services.md) |
| 维护协议、工具或跨客户端兼容性 | **校园包集成** | 公共契约、测试与发布验证 | [隐私与安全](docs/privacy-and-security.md) → [集成维护](docs/campus-packs/integration.md) |
| 明确给出现成 `.js` 脚本，要求规范化 / 入库 / 维护 | **拾光脚本库** | `resources/<ID>/` + `index/root_index.yaml`（**不手改** `school_index.json`） | 1. [隐私与安全](docs/privacy-and-security.md)<br>2. [脚本库说明](docs/legacy-scripts/overview.md)<br>3. [脚本规范化流程](docs/legacy-scripts/normalization.md) |

> 适配新学校时，**禁止往 `resources/` 写新 `.js` 脚本**。`resources/` 仅作已验证解析语义参考库。

## 2. 最高红线（所有任务无条件遵守）

1. **凭据零留存 & 原样传递**：账号、密码、Cookie、票据、真实响应严禁写入文件、样例、日志、Commit、PR 或最终回复；密码/Cookie 逐字符原样使用，禁止 `trim` 或“规范化”标点/空格。
2. **环境与工作边界**：若任务附带隔离目录、禁 git、禁跨目录等限制，严格照办。单校任务只读写本仓库授权路径。遇到缺失原语时提供最小合成输入和预期结果，不改动客户端、校验器或 `campus-packs/campus_expr.py`。跨仓集成遵循各仓库的任务授权。
3. **禁止手改生成物**：`campus-packs/index.json` 使用 `python3 pack.py finish <id>` 生成。索引冲突由维护者按[维护手册](docs/campus-packs/authoring.md)处理；`index/school_index.json` 与根 `README.md` 的自动统计块由 `scripts/build_index.py` / CI 生成。
4. **实测为据，克制登录**：不编造 URL、参数、字段或响应结构。侦察期登录总数 ≤ 4 次，失败 ≤ 2 轮即熔断；收到「密码错误 / 账号锁定」立即停止；复用已获授权的会话，遇到本人验证由用户在官方入口完成。只读核对，禁止缴费、扣费和提交申请。
5. **如实标注验证状态**：必须区分「静态校验通过」「合成样例通过」「真实 HTTP 实测核对」「待集成方客户端验收」四层状态，禁止冒充已全链路验证。

## 3. 适配新学校固定第一步

先查本仓库 `resources/<ID>/`（及 `index/root_index.yaml`），没有再查上游 `ShiGuangSchedule/shiguang_warehouse`。**有已验证脚本就复用其解析语义**（周次、节次、合并键、坏行过滤、校历来源），不要重造；但请求 URL/参数仍须真实实测。详情见 [校园包主流程](docs/campus-packs/workflow.md)。

单校交付使用[校园包 PR 模板](.github/PULL_REQUEST_TEMPLATE/campus-pack.md)。提交、推送与开 PR 遵循用户授权范围。

详细职责边界、版本规则与验收分级见 [边界与协作规则](docs/boundaries-and-governance.md)；全部文档索引见 [docs/README.md](docs/README.md)。
