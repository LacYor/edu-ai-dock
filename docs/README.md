# docs/ — edu-ai-dock 文档总览

本目录存放 `edu-ai-dock` 的现行文档，同时面向**人类维护者**与 **AI 助手**。

## 1. 按角色与任务快速进入

| 角色 / 场景 | 推荐阅读路径 |
| --- | --- |
| **首次了解仓库** | [根 README](../README.md) → [边界与协作规则](boundaries-and-governance.md) |
| **所有参与者必读（底线）** | [隐私与安全边界](privacy-and-security.md) |
| **AI 适配新学校（默认）** | [AGENTS.md](../AGENTS.md) → [适配主流程](campus-packs/workflow.md) → 按需选读 `guides/` |
| **人类维护/审核校园包** | [维护手册](campus-packs/authoring.md) → [v2 协议](campus-packs/protocol.md) → [表达式速查](campus-packs/expressions.md) |
| **开发空教室、水电服务** | [拓展服务](campus-packs/guides/services.md) → [样例与校验](campus-packs/authoring.md) |
| **维护公共协议、消费端或分发** | [集成维护](campus-packs/integration.md) → [跨端共享用例](../campus-packs/examples/expressions.json) |
| **维护拾光 `.js` 脚本库** | [脚本库说明](legacy-scripts/overview.md) → [规范化流程](legacy-scripts/normalization.md) |

## 2. 完整文档地图

### 通用规则（两条任务线共用）

| 文档 | 内容 |
| --- | --- |
| [privacy-and-security.md](privacy-and-security.md) | 凭据零留存、原样传递、脱敏、合成样例、网络与模型安全审查、临时文件清理、AI 协作隐私边界 |
| [boundaries-and-governance.md](boundaries-and-governance.md) | 两条任务线边界、仓库与客户端分工、协议演进与版本规则、回退方式、验收状态分级、生成物禁止手改清单 |

### 校园功能包（`docs/campus-packs/`，默认任务线）

| 文档 | 内容 |
| --- | --- |
| [workflow.md](campus-packs/workflow.md) | 学校与参考脚本核对、标准包和拓展包选择、授权实测、交付与 PR 模板 |
| [authoring.md](campus-packs/authoring.md) | `pack.py` 日常命令、`catalog.json` 与索引生成、合成样例规范、排错表、双仓验收提示 |
| [protocol.md](campus-packs/protocol.md) | 功能包协议 v2，分目录索引、标准包与拓展摘要、顶层字段、`fields`、`prepare`、`login`、`request`、`captcha_models`、`timetable`、`records` 与语义键 |
| [expressions.md](campus-packs/expressions.md) | 表达式作用域、学期与日期、时间格式、HTML 选项和内置函数速查 |
| [guides/login-and-auth.md](campus-packs/guides/login-and-auth.md) | 官方入口、复用会话、自动登录和本机 Cookie 导入的适用条件 |
| [guides/web-login.md](campus-packs/guides/web-login.md) | 网页登录 `webLogin` 协议扩展、跨主机门户认证与客户端会话范围 |
| [guides/captcha.md](campus-packs/guides/captcha.md) | 本人验证、自动同步限制与现有模型的兼容边界 |
| [guides/parsing.md](campus-packs/guides/parsing.md) | 响应成功条件、课表映射、学期回退、分页与学分分组 |
| [guides/browser-recon.md](campus-packs/guides/browser-recon.md) | 只读核对官方页面、确认请求和响应结构、构造离线样例 |
| [guides/services.md](campus-packs/guides/services.md) | 拓展包、认证组、查询控件、网页与应用入口、服务样例 |
| [integration.md](campus-packs/integration.md) | 客户端协作、身份隔离、索引迁移、验收、发布和回退 |

### 拾光导入脚本库（`docs/legacy-scripts/`，存量维护线）

| 文档 | 内容 |
| --- | --- |
| [overview.md](legacy-scripts/overview.md) | 目录结构、`root_index.yaml` / `school_index.json` 契约、多适配器、卡片字段、真实桥接口 |
| [normalization.md](legacy-scripts/normalization.md) | 现成 `.js` 脚本规范化流程、桥契约、数据契约、常见失败模式、入库验证与回复模板 |

## 3. 规则与事实来源

遇到内容不一致时，以下方实际文件为准，尽量不要在多处重复维护同一份清单：

| 主题 | 以这里为准 | 说明 |
| --- | --- | --- |
| 表达式内置函数与运行时求值 | [引擎镜像](../campus-packs/campus_expr.py)与[共用用例](../campus-packs/examples/expressions.json) | 单校作者只读，由集成维护者同步各端语义 |
| 文件契约、ID/版本正则、容量上限、能力键白名单 | [文件与服务契约](../campus-packs/tools/contracts.py) | 校验器与索引生成器共用 |
| 静态校验规则与警告码 | [静态校验器](../campus-packs/validate_pack.py) | 以实际代码检查为准 |
| 校园包分发清单与数量 | [校园包索引](../campus-packs/index.json) | `pack.py finish` 从每个目录的标准包、可选拓展和 `catalog.json` 生成 |
| 合成样例回放 | [回放工具](../campus-packs/tools/cases.py) | 核对目标包、认证组、查询作用域和期望结果 |
| 拾光脚本分发清单与数量 | `index/school_index.json` | 由 `scripts/build_index.py` / CI 从 `index/root_index.yaml` + `resources/` 生成 |
| 隐私与凭据规则 | [privacy-and-security.md](privacy-and-security.md) | 其他文档只做引用和一句话提醒 |
| 仓库与客户端职责边界、版本与发布 | [boundaries-and-governance.md](boundaries-and-governance.md) | 不在业务指南中重复长篇治理规则 |

## 4. 文档维护原则

1. **只写现行契约**：用现在时态描述当前如何工作与边界是什么；历史设计讨论、单次调查报告与提交快照留在 PR / Commit / Git 历史中，不堆叠在 `docs/`。
2. **不泄露消费端私有实现**：本仓库面向多客户端共用，文档只描述跨客户端协议与仓库内契约，不引用特定客户端的内部源码路径或数据库文件名。
3. **不手抄易漂移数字**：学校数、适配器数、包数量分别指向自动统计块或 `index.json`，避免长期失步。
4. **统一文本规范**：所有 `.md` 使用 UTF-8 无 BOM、LF 换行、文件末尾单换行。
