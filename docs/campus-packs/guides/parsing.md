# 将学校响应映射为课表和记录

先对照已有脚本列出过滤、拆分、去重、合并和校历规则。用校方页面核对结果，再写合成样例。响应形态与建包命令见 [接入手册](../authoring.md)，字段见 [课表协议](../protocol.md#8-必选能力课表-timetable)。

## 先判成功，再取行

- `check` 核对状态、业务标志和数据节点。正常空列表应通过。错误页、授权过期、异常结构应失败。仅判断字段名出现、`len(body) > 0` 或 HTTP 200 会误判。不要用 `len(rows) > 0` 作为成功条件。
- **防范非 JSON 响应崩溃**：会话过期或网关报错常返回 HTML 字符串（如登录页、502 页）。在表达式里对字符串或数组直接用字符串键下标（如 `body['kbList']`、`body['data']`）会抛出 `ExprError` 中断流程而非返回 `false`。`check` 与前置判断应先确认 `body` 为 JSON 对象（例如 `body != null && body != str(body) && substring(trim(str(body)), 0, 1) == '{'`）或改用安全的 `pick(body, [...])`，并补充 HTML 登录页作为 `rejected` 样例。
- `rows` 返回数组，直接取实际列表节点。数组不用 `pick`，它会转成字符串。缺失列表不要补成空数组。按周平铺兼容强智类接口，在整个响应与映射结果均为 JSON `null` 时按 [无课周](../../../campus-packs/cases/qiangzhi/empty-week.json) 处理。
- HTML 使用 `raw: true`，确认编码后再设 `charset`。表格用 `htmlGrid` 或 `htmlGrids`，学期下拉框用 `htmlOptionValues`。匹配文本时考虑空格、换行和引号。参考 [福建农林大学](../../../campus-packs/packs/fafu/standard.json) 和 [河南科技大学](../../../campus-packs/packs/haust/standard.json)。

## 学期和课程

| 输出 | 核对规则 |
| --- | --- |
| `term`、`startDate`、`totalWeeks` | 优先校历的学期、首周日期和总周数。按周查询必须提供总周数。需推算时用 [日期与学期函数](../expressions.md#日期学期和选项)，学校编码和短学期规则留在包内 |
| `maxSections`、`timeSlots` | 每天最多 1–30 节，超限行会被过滤。作息用时段字符串或带节号和起止时间的对象。用 `clockTime` 规范时间，结束须晚于开始 |
| `name`、`code`、`group` | 保留区分教学班的字段。只有相邻单节确属同一门课时才启用 `mergeAdjacent`，核对教师、教室及分组 |
| `day` | 周一为 1，周日为 7。`days` 由键顺序决定星期。已知无效行在转整数前按参考规则过滤；**调用 `int(...)` 前先用正则 `^[0-9]+$` 校验**，避免单条坏行抛 `ExprError` 导致整表同步失败 |
| `sections` | 返回 `[起始节, 结束节]`。单节两端相同。将“第1-2节”去掉文字后交给 `sections`。`rows` 过滤阶段应同步排除 `sections(...) == null` 或起止倒置的坏行 |
| `weeks` | 整学期逐行返回整数数组。现成数组直接用，文本交给 `weekRanges`。核对 [单双周和坏分段](../../../campus-packs/cases/_shared/zf-course-weeks.json) |
| `startTime`、`endTime` | 单课实际时刻与统一作息不同时成对输出 `HH:mm` |

[示例课甲](../../../campus-packs/examples/demo_school/cases/courses.json) 的原始周次为 `1-5单,8`，预期 `[1, 3, 5, 8]`。分别核对节次与周次，避免把“一周两节”解释成“两周各一节”。

只有整学期模式支持 `fallback`。正常空表才尝试候选，按最近学期优先排列。`maxTries` 会截断候选。每次切换重跑 `prepare`，输出名与 `defs` 分开。不要用回退掩盖错误响应。

## 记录能力

使用 [records 协议](../protocol.md#9-可选能力记录查询-records)。按真实类型设置列语义键，保留未排考等有效占位。

- **成绩**。核对跨学期数据和最后一页，标出 `score`、`credits`、`term`、`type` 或 `category`。核实 `pagination.total` 表示的数量（转整数前先校验纯数字，避免非数字 `totalResult` 触发 `ExprError`）。空页会终止分页，不能把学期直接当页码。见 [成绩样例](../../../campus-packs/cases/zfsoft/grades.json)。
- **考试**。核对 `time`、`location`、`seat`、`examName`、`note`。区分仅列已排考的页面和含待安排课程的页面。时间已确定时保留完整日期和起止时刻，未安排时留空并标注。
- **学分要求**。仅当学校提供毕业要求时声明 `credits`，使用 `required`、`group`、`match`。校方直接返回已修总数时可用 `done`。只有成绩时交给应用汇总。

公选课的总要求和分类约束要分组展示。例如[学分样例](../../../campus-packs/cases/fafu/credits.json)的公选课要求为 10 学分，艺术、体育类 2 学分和“四史”教育类 1 学分是其中的分类条件。总要求仍为 10，不能算成 13。用 `group` 区分“公选课学分要求”和“公选课分类要求”，前者按 `type`、后者按 `category` 匹配。毕业总览中已有的同一学分也不能再次计入。

空教室和水电查询按[拓展服务](services.md)单独声明。服务校验失败与合法空表需要不同的样例。

回到 [接入手册](../authoring.md) 补样例。仅取得空表时明确标注非空映射未实测。
