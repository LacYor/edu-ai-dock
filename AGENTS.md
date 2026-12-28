# edu-ai-dock

按任务选择入口。遵守用户指定的目录、网络和 Git 限制，保留已有改动。

- **新增学校、修复校园功能、添加服务**。用户说“帮我适配”并给教务网址、账号密码或 Cookie 时，直接走校园包流程。先完整阅读 [校园包指引](campus-packs/AGENTS.md)，按 [新校接入与 PR](campus-packs/docs/authoring.md) 执行。先查本仓库 `resources/<ID>/`，缺失再查 `ShiGuangSchedule/shiguang_warehouse`。复用解析规则，交付声明式 JSON、合成样例和生成的索引。
- **维护校园协议、工具或应用引擎**。读 [校园包指引](campus-packs/AGENTS.md) 和 [集成维护](campus-packs/docs/integration.md)。通用能力归应用，学校差异归包。
- **用户明确提供现成 JS 并要求规范化、上传或维护**。按 [拾光导入脚本流程](AI教务导入脚本规范化流程.md) 更新 `resources/<ID>/`、`adapters.yaml` 和 `index/root_index.yaml`。校园包任务只读这些文件。
