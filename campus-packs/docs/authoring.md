# 新增学校与提交 PR

先读 [校园包 AI 指引](../AGENTS.md)。建包和离线检查只需本仓库与 Python 3.10+ 标准库，CI 使用 3.12。命令从仓库根目录开始，在同一终端按顺序执行。已有工作区跳过克隆，根据用户授权操作 Git。

**AI 代办时**，以下步骤由 AI 执行。用户只给网址时，先从公开入口识别学校。缺登录信息再按 [认证指引](extensions/login.md) 补问，已有授权会话就直接核对。不要把本手册转给用户逐步操作。

## 1. 查学校和参考脚本

准备 PR 时从自己的 fork 克隆，基于与上游同步的 `main` 新建分支。示例用虚构的 `demo_school`，实际接入请替换学校名和 id。以下检索没有匹配时会返回 1，继续核对别名和目录。

```sh
school='示例大学'
id=demo_school
grep -n -B 1 -F "$school" index/root_index.yaml
grep -n -F "$school" campus-packs/index.json
```

1. 按学校全称、旧称和校区核实 [脚本目录](../../resources/)。读 `resources/<ID>/adapters.yaml`，按 `asset_js_path` 找到匹配教务系统的脚本。缺失再查 [拾光仓库](https://github.com/ShiGuangSchedule/shiguang_warehouse)。两处都没有才自行分析。访问受限时记录未查项。
2. 记录过滤条件、单双周与坏分段处理、合并键、去重、校历来源。复用验证过的解析规则，当前入口和请求以校方实际页面为准。无需运行或提交 JS。
3. 查 [已有校园包](../index.json)。同校同系统直接维护原 id，跳过 `new`。新 id 用 1–64 位小写字母、数字、下划线或连字符，以字母或数字开头。脚本目录的 ID 和校园包 id 可能不同。

```sh
git switch -c "campus/$id"
cd campus-packs
python3 --version
```

已有分支或禁用 Git 时只执行目录切换和版本检查。若默认 Python 版本过低，下文将 `python3` 换为已安装的 `python3.12`。

## 2. 按真实响应选骨架

用 [页面核对清单](extensions/browser-recon.md) 确认官方入口、身份、学期和课表响应。会话内核对真实数据，交付时只保留必要的字段名、类型和合成值。不能拿相似学校的地址或成功条件代替。

| 实际数据 | `--mode` | 必填映射 | 参考样例 |
| --- | --- | --- | --- |
| 一次返回整学期 | `once` | `rows`、`row.day`、`row.weeks` | [整学期](../examples/demo_school/cases/courses.json) |
| 每周一个平铺列表 | `weekly` | `totalWeeks`、`rows`、`row.day` | [按周](../cases/fjpit/weekly.json) |
| 每周按星期分组 | `days` | `totalWeeks`、按周一到周日排列的 `days` | [星期分组](../cases/kingosoft/bucket.json) |

[认证选择](extensions/login.md) 独立于课表结构。`login` 生成自动登录步骤，`cookie` 生成密钥字段和会话检查，`custom` 只预置地址字段。遇到交互验证先看 [验证方式](extensions/captcha.md)。

```sh
python3 pack.py inspect zfsoft
python3 pack.py new "$id" --mode once --auth custom
```

`inspect` 只读。按上表替换参数后再运行 `new`，它拒绝覆盖已有包。只想离线练习时运行 [示例测试](../README.md)，无需在正式目录建包。

## 3. 填写学校差异

打开 `packs/$id/standard.json`，按 [协议 v2](protocol.md) 填完所有 `__TODO__`。对照 [完整示例](../examples/demo_school/standard.json) 查看字段关系。示例使用虚构的公开课表和保留域名，无需账号，不能分发。

- 保持目录名和 `id` 一致。填写学校全称、能力简介、维护者和实际需要的 `fields`。维护者优先用贡献者的公开署名，未指定时可写“社区贡献者”，不要用学号或教务账号。仅保留无法推断的配置。密钥用 `secret`，不预填。
- 先写 `request` 与 `check`，区分业务成功、合法空表和失败。再按 [解析规则](extensions/parsing.md) 映射学期、开学日、总周数、节次上限和课程。至少对照校方页面核对两门课的名称、星期、节次、周次。数据不足时写明核对范围。
- 有依据再加成绩、考试、学分要求。空教室与水电另建 [拓展包](extensions/services.md)。新文件版本从 `1.0.0` 起。已有包字节变化即升对应文件的三段版本，修复升末位，新增能力升中位，需重新配置升首位。
- 普通新校无需修改 `catalog.json`。标准包与拓展包各不超过 1 MiB。JSON 使用 UTF-8 无 BOM、LF 换行，文件末尾保留换行。

## 4. 写能复现结果的样例

在 `cases/$id/` 每个场景写一份 JSON。使用整数 `format: 1`，`id` 等于文件名去掉 `.json`，`capability` 等于能力 id。用虚构数据保留原字段名、类型和嵌套。按页面含义独立写出预期值。

| 场景 | 样例 | 断言 |
| --- | --- | --- |
| 两门课、单双周、节次 | [courses.json](../examples/demo_school/cases/courses.json) | `rows` 比较总行数和逐行字段，数组有序，数字和字符串有别 |
| 正常空表 | [empty.json](../examples/demo_school/cases/empty.json) | `check` 明确返回 `true` |
| HTTP 200 但业务失败 | [rejected.json](../examples/demo_school/cases/rejected.json) | `check` 明确返回 `false` |

`input` 必含 `body`，按表达式补 `httpStatus`、`finalUrl`。用 `context` 补当前阶段所需的合成变量。`rows` 的 `expect.count`、`items` 长度与实际行数须相同，每行至少断言一个字段。标准包的 `rows` 不执行 `check`，两个阶段分开测。修复问题时加一例能复现原问题的输入。

另见 [共享周次样例](../cases/_shared/zf-course-weeks.json)、[成绩](../cases/zfsoft/grades.json)、[拓展直查](../cases/qiangzhi/classrooms.json)。共享样例放 `cases/_shared/`，用 `packs` 列出目标。离线回放不执行登录、请求、跨页循环、合并或写入。

## 5. 生成索引并复核 CI

```sh
python3 pack.py check "$id"
python3 pack.py finish "$id"
python3 -m unittest discover -s tests
python3 validate_pack.py
python3 pack.py check --all --base HEAD
git status --short
git diff -- index.json
```

- 每步成功再继续。`check "$id"` 预览索引变化，核对 `cases` 数和 `indexChanges`。`finish` 全量检查后生成索引，拒绝夹带其他包。不要手编 `index.json`。
- `HEAD` 适用于改动尚未提交时。分支已有提交时，用 `git merge-base HEAD origin/main` 取得分支起点，将该提交传给 `--base`。下文假设 `origin/main` 已同步上游，否则使用实际目标引用，如 `upstream/main`。无 Git 基线时运行 `python3 pack.py check --all` 并注明未校验版本增量。禁用 Git 时也跳过状态和差异命令。
- [CI 工作流](../../.github/workflows/validate-campus-packs.yml) 在有基线时用 PR 目标提交检查版本。工具子命令末尾可加 `--json`。退出码 0 表示通过，1 为内容问题，2 为参数或环境错误。

| 提示 | 处理 |
| --- | --- |
| `FILE_INVALID` | 按报错路径检查 JSON、重复键、文件大小和剩余的 `__TODO__` |
| `INDEX_DRIFT` | 核对本校摘要和版本后重新 `finish`。涉及他校或索引冲突见 [索引维护](integration.md#索引维护) |
| `VERSION` / `REMOVED` | 对比基线，递增变更文件版本或恢复误删路径。下架单独审核 |
| `EXPR_SCOPE` / `CAP_UNKNOWN` | 顺着报错路径核对变量生效阶段、字段拼写与能力类型 |
| `CASE_INVALID` / `CASE_MISMATCH` | 先查文件名和样例格式，再查响应层级、类型、行数及预期来源 |
| `SECRET_DEFAULT` | 移除预填值，检查变更和历史。发现真实凭据泄露时立即通知持有人撤销 |

## 6. 准备 PR

逐个检查新文件和差异。已暂存的改动用 `git diff --cached` 复核。单校 PR 通常只包含 `packs/$id/standard.json`、可选的 `extension.json`、`cases/$id/` 和生成的 `index.json`。共享样例有变化时说明影响范围。排除个人信息、凭据、原始响应、抓包、截图、临时文件和无关格式化。

结束实测后清理本次临时会话和数据，保留用户原有会话。复制 [校园包 PR 模板](../../.github/PULL_REQUEST_TEMPLATE/campus-pack.md) 填写结果。列明未测项及原因，只有空表时注明未验证非空解析。客户端联调由集成方完成。用户只要求准备 PR 时交付文件清单、检查结果和 PR 文案。获授权提交后用 `git diff --name-status origin/main...HEAD` 复核分支范围，再按授权推送并向上游 `main` 发起 PR。
