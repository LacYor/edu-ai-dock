# 校园包维护手册

所有命令在 `campus-packs/` 下执行，只需 Python 3.10+ 标准库。适配新校仍先执行 [AGENTS.md](../AGENTS.md) 的脚本查找、授权实测和证据核对。这里的命令不登录学校。

## 日常工作

1. `python3 pack.py inspect zfsoft` 查看参考包的字段名、能力、模型和体积。选择相似的响应形态，登录方式单独决定。
2. `python3 pack.py new example_u --mode once --auth cookie` 创建骨架。`once` 是整学期，`weekly` 是按周平铺，`days` 是按周分桶。认证方式选 `login`、`cookie` 或 `custom`。工具拒绝覆盖已有文件。逐项根据实际响应填写 `__TODO__`，未填完不会进入索引。
3. 编辑 `packs/<id>.json` 和受影响的合成样例。用 `python3 pack.py check example_u` 检查并预览摘要差异，不写文件。维护已有包时，包文件有任何字节变化都要提高三段数字版本，修复升末位，新增可用能力升中位，需要用户重新配置的变更升首位。
4. `python3 pack.py finish example_u` 在全量校验和样例通过后更新索引。多个包一起改时显式传多个 id。工具不会代为升版、提交或推送。最后运行 `python3 validate_pack.py`。
5. `python3 pack.py check --all --base HEAD` 比较工作区与指定基线。已提交的分支应改用分支起点。所有子命令可在末尾加 `--json` 获取结构化汇总。退出码 0 为通过，1 为内容问题，2 为参数或环境错误。

## 目录与版本

`packs/*.json` 是唯一分发包来源。`catalog.json` 只保存既有展示顺序和名称、简介例外，不必给新包增加条目。先展示工具再展示学校，分组内保留指定顺序，其余按 id 追加。编辑覆盖前确认短文案仍与包内能力一致。

索引冲突先合并包和 `catalog.json`，再运行 `python3 pack.py index --write`。`python3 pack.py index --check` 只对照。正常维护请用 `finish`，避免夹带其他包的修改。正式下架须确认使用方、清理顺序及覆盖并单独审核，常规基线校验阻止无意删除。

## 离线回归

每个样例一个 `cases/<id>/<case>.json`，`format` 为整数 1，`id` 同样例文件名。共享用例放 `cases/_shared`，使用 `packs` 明确列目标包。输入是构造的响应，禁止真实凭据、账号、成绩、抓包或截图。

- `stage: check` 断言显式布尔结果，正常空表和错误页各给一例，参考 [cqwu](../cases/cqwu/normal.json) 和 [错误响应](../cases/cqwu/rejected.json)。
- `stage: rows` 使用实际包表达式，先比较条数再逐行比较预期字段，数组有序，字符串与数字不同。课表参考 [整学期](../cases/_shared/zf-course-weeks.json)、[按周](../cases/fjpit/weekly.json)、[天桶](../cases/kingosoft/bucket.json)。记录参考 [成绩](../cases/zfsoft/grades.json)。强智类接口可用 [整周无课](../cases/qiangzhi/empty-week.json) 核对空响应。
- `input` 为 `body` 和可选的 `httpStatus/finalUrl`。`context` 只补当前阶段的合成上下文。样例本身不执行请求、会话、真实时钟模拟、图片识别、合并与写入。
- `check --all` 汇报断言运行次数及覆盖包数。未覆盖的老包不会被标为已验证。修改解析时应补上回归样例，说明模拟验证、真实 HTTP 和客户端验收各自的状态。

## 排错

| 提示 | 修复 |
|---|---|
| `INDEX_DRIFT` | 查看差异，用 `finish` 重建 |
| `EXPR_SCOPE` | 顺着依赖路径查找尚未注入的变量，确认同名输出的生效阶段 |
| `CAP_UNKNOWN` | 对照 [协议](protocol.md) 核对拼写，新增语义先实现客户端支持 |
| `CASE_MISMATCH` | 先检查输入形态、字段类型和预期来源，不能为通过测试直接重写期望 |
| `SECRET_DEFAULT` | 删除密钥默认值，检查变更和历史记录是否遗留真实凭据 |

## 双仓验收

在 NexioSchedule 根目录把 `CAMPUS_PACKS_DIR` 设为本仓库 `campus-packs` 的绝对路径，执行 `./gradlew :core:jvmTest --tests '*Campus*'`。确认 `CampusCasesTest` 与 `CampusPacksAcceptanceTest` 均实际执行。日常包作者交给集成方运行。合成样例和模拟 HTTP 不代表教务系统在线可用。

## 客户端验收顺序

1. 下载后先查看详情。浏览、下载或登录失败时，当前启用的学校保持不变。选择“验证并启用”成功后才切换。调试包只做临时测试。改教务地址后需重新输入凭据。
2. 在课表更新页选定目标。第一次同步到非空表会提示已有课程数。取消后应保持原状，确认后若请求失败也要保留原课表。重新尝试仍需确认。首次空表直接同步。
3. 第一次成功后手动加课并再次同步，应保留手工课。更换账号、切校或目标失效时，后台不能自行换表。对新组合手动成功一次后才恢复自动更新。
4. 对有统一认证的学校，核对跨站跳转、Cookie 的签发主机与路径、重新登录和退出。模拟 HTTP 无法代替真实账号验收。

客户端 CI 使用 `CAMPUS_PACKS_REF` 指定含样例的仓库修订，未指定时读取 `main`。先合入本仓库的样例和工具，再启用客户端工作流。发布前建议固定到已验收的提交。
