# 校园功能包

应用从[分发索引](index.json)选择学校或通用系统。每个 `packs/<id>/` 目录都有一个独立可用的 `standard.json`，提供课表和可选的成绩、考试、学分等记录。空教室与水电服务由同目录可选的 `extension.json` 提供。

## 从哪里开始

| 任务 | 入口 |
| --- | --- |
| 新增或修复学校 | [AI 指引](AGENTS.md) · [适配主流程](../docs/campus-packs/workflow.md) · [隐私与安全](../docs/privacy-and-security.md) |
| 查命令、写样例、准备 PR | [维护手册](../docs/campus-packs/authoring.md) · [PR 模板](../.github/PULL_REQUEST_TEMPLATE/campus-pack.md) |
| 核对教务字段 | [协议 v2](../docs/campus-packs/protocol.md) · [表达式速查](../docs/campus-packs/expressions.md) · [标准包示例](examples/demo_school/standard.json) |
| 添加空教室或水电服务 | [拓展服务](../docs/campus-packs/guides/services.md) · [双认证示例](examples/example_u/extension.json) |
| 跨端联调与发布 | [集成维护](../docs/campus-packs/integration.md) · [仓库职责](../docs/boundaries-and-governance.md) |

委托适配时，先给出学校官方入口和需要核对的功能。已有授权会话可以复用。请勿在公开 Issue、PR、脚本或样例中粘贴任何凭据。本人验证由用户在校方页面完成。

## 离线验证

在 `campus-packs/` 使用 Python 3.10+ 标准库。第一条命令在临时目录演练[虚构学校](examples/demo_school/cases/)的提交流程。

```sh
python3 -m unittest discover -s tests -p test_packs.py -k school_contribution
python3 -m unittest discover -s tests
python3 validate_pack.py
python3 pack.py check --all
```

真实登录、网页跳转、跨账号隔离和同步确认需要另行验收。
