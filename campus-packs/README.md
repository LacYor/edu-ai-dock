# 校园功能包

一所学校一个目录。应用从 [分发索引](index.json) 下载标准包和可选拓展包。标准包提供课表及教务记录，拓展包提供空教室和水电服务。新增学校只需本仓库和 Python 3.10+。

## 一句话交给 AI

在打开本仓库的 AI 助手里说一句即可。

> 帮我适配这所学校，教务网址是 [网址]，用我提供的账号和密码登录，做好后检查并准备 PR。

已有登录会话时也可以说“帮我适配 [教务网址]，用我提供的 Cookie”。两种方式任选其一。通过助手的私密输入提供本人或获授权的凭据，不要发到公开 Issue、PR 或仓库文件里。

AI 会查参考脚本、核对课表、生成校园包和样例、跑检查并整理 PR 说明。你无需找接口、抓包或写代码。遇到扫码、短信确认等本人验证时，按提示在学校页面完成即可。

## 从这里开始

| 目标 | 入口 |
| --- | --- |
| 新增或维护学校 | [AI 指引](AGENTS.md) · [接入与 PR 手册](docs/authoring.md) · [PR 模板](../.github/PULL_REQUEST_TEMPLATE/campus-pack.md) |
| 看完整例子 | [虚构学校标准包](examples/demo_school/standard.json) · [对应的三份样例](examples/demo_school/cases/) |
| 查字段或表达式 | [协议 v2](docs/protocol.md) · [响应解析](docs/extensions/parsing.md) · [拓展服务](docs/extensions/services.md) |
| 维护通用能力、联调或发布 | [集成维护](docs/integration.md) |

在 `campus-packs/` 运行以下命令，可在临时目录离线演练示例，不会写入分发索引或连接学校。

```sh
python3 -m unittest discover -s tests -p test_packs.py -k school_contribution
```
