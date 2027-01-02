# edu-ai-dock

面向多客户端共用的教务系统适配仓库，大部分配置与脚本由 AI 生成，部分由社区贡献并经人工维护。**Nexio 课程表**与 **SleepDown 课程表**共同消费本仓库的索引与适配产物。

- GitHub：`https://github.com/HaoZai000/edu-ai-dock`
- Gitee（镜像）：`https://gitee.com/com_haooz_account/edu-ai-dock`

## 仓库里有两条独立内容线

> 动手前请先确认任务类型。两条内容线格式不同、目录不同、**互不替代**。

| 内容线 | 用途 | 格式 | 所在目录 | 入口 |
| --- | --- | --- | --- | --- |
| **校园功能包（默认）** | 适配学校教务、空教室查询与水电服务 | JSON + 自动生成索引 | `campus-packs/` | [主流程](docs/campus-packs/workflow.md) |
| **拾光脚本库（维护态）** | 存量「AI 教务导入」脚本库，兼作校园包解析语义参考 | JS + YAML + CI 生成索引 | `resources/`、`index/` | [脚本库说明](docs/legacy-scripts/overview.md) |

<!-- AUTO_STATS_START -->
当前共收录 **183** 所学校、**185** 个适配脚本（由 `scripts/build_index.py` 自动统计，请勿手改本段）。
<!-- AUTO_STATS_END -->

[校园包索引](campus-packs/index.json)按学校或通用系统列出标准包和可选拓展。标准包独立提供课表与教务记录。空教室和水电服务按需安装、独立升版。上方自动统计只计算拾光脚本库。

## 快速导航

| 你是谁 / 你想做什么 | 从这里开始 |
| --- | --- |
| **人类维护者 / 贡献者** | [文档总览](docs/README.md) · [职责边界与规则](docs/boundaries-and-governance.md) |
| **AI 助手 / 自动适配任务** | [AGENTS.md](AGENTS.md) → [校园包主流程](docs/campus-packs/workflow.md) |
| **核对隐私、凭据与脱敏底线** | [隐私与安全边界](docs/privacy-and-security.md) |
| **新增或修复校园功能包** | [维护手册](docs/campus-packs/authoring.md) · [v2 协议](docs/campus-packs/protocol.md) · [表达式速查](docs/campus-packs/expressions.md) |
| **添加空教室或水电服务** | [拓展服务](docs/campus-packs/guides/services.md) · [认证与参数示例](campus-packs/examples/example_u/extension.json) |
| **集成、验收或发布校园包** | [集成维护](docs/campus-packs/integration.md) · [共享表达式用例](campus-packs/examples/expressions.json) |
| **维护已有 `.js` 导入脚本** | [脚本库说明](docs/legacy-scripts/overview.md) · [脚本规范化流程](docs/legacy-scripts/normalization.md) |

## 目录结构

```text
.
├── README.md                  # 人类总入口
├── AGENTS.md                  # AI 总入口（任务分流与最高红线）
├── docs/                      # 仓库文档目录
│   ├── README.md              # 文档总索引与事实来源表
│   ├── privacy-and-security.md
│   ├── boundaries-and-governance.md
│   ├── campus-packs/          # 校园功能包规范、工具与专题指南
│   └── legacy-scripts/        # 拾光脚本库说明与规范化流程
├── campus-packs/              # 功能包源文件、合成样例、校验与索引工具
├── index/                     # 拾光脚本库 root_index.yaml 与 CI 生成的 school_index.json
├── resources/                 # 拾光脚本库 .js 与 adapters.yaml（兼作解析语义参考库）
├── scripts/build_index.py     # 拾光索引构建脚本（CI 调用）
└── .github/workflows/         # 自动化校验与索引构建工作流
```

## 常用校验命令

```bash
# 校园功能包（在 campus-packs/ 下执行）
python3 -m unittest discover -s tests
python3 pack.py check --all
python3 validate_pack.py

# 拾光脚本库（在仓库根目录执行，需安装 PyYAML）
python3 scripts/build_index.py
```

## 开源致谢

- 感谢 [拾光课程表适配仓库（ShiGuangSchedule/shiguang_warehouse）](https://github.com/ShiGuangSchedule/shiguang_warehouse) 的开源贡献：本仓库存量脚本库沿用了拾光导入桥约定，部分高校校园功能包在编写与核对解析规则（周次、节次、过滤与校历等）时也参考了拾光仓库中经社区验证的公开适配实现；相关参考均尊重上游归属并遵循各自开源许可。
- 感谢所有提交新校适配、参与真机/接口实测、反馈问题与维护文档的社区贡献者。

## 隐私与免责声明

- 请勿提交真实账号、密码、Cookie、票据、学号、姓名或真实课表/成绩数据；`campus-packs/cases/` 仅收录合成样例。
- 本仓库里的适配配置与脚本**大部分由 AI 生成**（其余为社区维护或贡献），未经任何学校官方确认；请仅在获授权的自有账号下使用，使用后果自负。
