# 页面/接口解析扩展

仅当需要处理特殊响应结构（HTML 表格、GBK、iframe/内嵌 JSON、周次节次格式、分页等）时阅读。字段定义见 [protocol.md 3/4/5](../protocol.md#3-必选能力课表自动更新-timetable)。

## 课表解析

- 先按参考脚本的翻译清单落地；无论有无脚本，都用真实返回人工核对至少 2 门课的星期/节次/周次/课程名，并覆盖各种 `zcd`/`jcs`/`xqj` 格式。保留能体现合并/坏分段/单双周的真实样例作交接说明。
- 登录后打开课表页，Network 过滤 Fetch/XHR（也看 Doc）；切换周次/学期找真正返回课程数据的请求，记录 URL/method/参数/响应字段。
- 按响应特征选写法：

| 响应特征 | 写法 |
|---|---|
| 一次返回整学期，每行带周次 | `once: true` + `rows` + `row.weeks`（常用 `weekRanges(...)`） |
| 按周请求，`星期 → 课程数组` | `days: ["monday", ..., "sunday"]` |
| 按周请求，带星期字段的平铺数组 | `rows: "body"` + `row.day` |
| 每节课一行、相邻节次要合并 | `mergeAdjacent: true`，确认 `code`/`group` 取值不破坏合并键 |
| HTML 页面无 JSON 接口 | `"raw": true, "charset": "gbk"` + `htmlGrid`/`htmlGrids`/`regexFirst`/`regexAll`；传统 `xskbcx.aspx` 参考 `packs/fafu.json` |
| 复杂学校专属结构 | 解析写在包内表达式；通用函数直接用，学校解析不进通用层 |

### 学期与总周数

- **默认不提供手填 `xnm`/`xqm`/`weeks` 字段**：按日期推断当前学年学期（如 8 月后=当年/3，否则=上一年/12，代码以学校为准）；空课表用 `timetable.fallback` 回退探测 `select#xqm` 其它候选学期。不要无条件相信页面默认 selected（实测有默认选中空学期的学校）。
- 先用推断学期实际请求一次确认**非空课表**；总周数优先取校历接口周数（`len`），开学日取第 1 周日期，校历取不到才退回固定值。
- 需要确定的表达式值：`term`、`startDate`、`totalWeeks`、`maxSections`（一般 11–14，最多 30）、`weekNumber`（响应有周次回显才写）。

## 成绩 / 考试 / 学分

课表和登录确定后再补，每个能力限 5 分钟 / 10 次请求，做不出来就跳过并在回复说明：

- `grades`：标 `score`、`credits`、`term`、`type`/`category`。**拉全部学期**（清空学年学期参数或遍历选项，只查当前学期会漏历史学分）并处理分页（`queryModel.showCount`/`currentPage`，勿只取第一页）。字段以学生端真实接口为准；账号无数据（如新生）时明确告知「接口可达但解析未用真实非空数据验证」。
- `exams`：标 `time`、`location`、`seat`、`examName`、`note`；`time` 须带完整日期与起止时间才能写入考试日程。**空表 ≠ 无数据**：列表接口可能只返回「已排考」记录（学校未排考时为空）。先读考试页自身 JS（`bg.Go`/`_paramstring`/表单隐藏字段）找真实数据请求与隐藏必传参数（如 EAMS `project.id` 来自 `dataQuery.action dataType=projectId`），再探同模块打印/导出/准考证视图（如 `stdExamTable!print.action` 返回全部考试课程含「时间未安排」占位）；未排考课程也要输出并标注，不要因列表为空就判「获取不到」。
- `credits`：标 `required`、`group`、`match`；没有毕业学分要求数据就不声明，由成绩自动汇总。

## HTML / 文本 / 通用解析要点

- HTML 片段匹配用容空格正则（如 `regexFirst(body, 'addInput\\(form,\\s*\"ids\"', ...)`），不要用无空格字面量 `contains`（真实页面常带空格/换行，字面量会静默失败）。
- `gbk`/中文乱码：请求加 `"raw": true, "charset": "gbk"`；响应是错误页时用 `check`/`message` 判定并提示。
- 接口找不到时：检查 iframe 或页面内嵌 JSON 变量（如 `var kb =`），用 `raw: true` + 正则提取；仍不行再考虑停止并说明无法纯 HTTP 适配。
- 列表字段不走 `pick`（`pick` 会把列表字符串化）；`row.weeks` 直接写 `row['weeks']`。多余大数组用 `largestRows(body)`。
- `raw: true` 返回字符串时先检查表达式操作对象。

### 常见响应速查

- 周次：`zcd`/`zcb`/`kkzc`/`weeks`/`周次`；`1-16周`、`1-8,10`、`1-15单,2-16双` → `weekRanges(...)`。
- 节次：`0102`、`1-2节`、`第1-2节`、`1,2` → `sections(parts, range)` 或 `substring`。
- 星期：`1..7`、`一..日`、`星期一` → 映射 `1..7`。
- 成绩：`cj`/`score`/`zcj`/`总评`；学分：`xf`/`credit`；绩点：`jd`/`gpa`；性质：`kcxz`/`type`。
- 考试：`kssj`/`time`、`ksdd`/`place`、`zwh`/`seat`、`kcmc`/`examName`。
- 列表包裹：`body`/`body.rows`/`body.data.list`/`body.data.jsList` → `rows` 或 `largestRows(body)`。
- 正方 V9 学生端常见路径：课表首页 `kbcx/xskbcx_cxXskbcxIndex.html?gnmkdm=N2151`（`select#xnm/#xqm`）、课表数据 `kbcx/xskbcx_cxXsgrkb.html?gnmkdm=N2151`（POST `xnm/xqm/kzlx=ck/xsdm`）、校历 `kbcx/xskbcxZccx_cxZcByXnxq.html?gnmkdm=N2154`、成绩 `cjcx/cjcx_cxXsgrcj.html?doType=query&gnmkdm=N305005`、考试 `kwgl/kscx_cxXsksxxIndex.html?doType=query&gnmkdm=N358105`。
- 树维 EAMS（beangle，如 HAUST）：学期 `dataQuery.action`（POST `dataType=semesterCalendar` 返回 `{id,schoolYear,name}`；`dataType=projectId` 返回当前项目 id）、学生 id 在 `courseTableForStd.action` 页内 `addInput(form, "ids", "<id>")`（带空格）、校历 `base/calendar-info.action?version=1&semesterId=`（`Aug 31, 2026~Jan 17, 2027 (20)` 取开学日/周数）、课表 `courseTableForStd!courseTable.action`（POST `semester.id/setting.kind=std/ids`）、成绩 `teach/grade/course/person!historyCourseGrade.action`（POST `projectType=MAJOR`，`htmlGrids` 动态列）、考试 `stdExamTable!print.action?semester.id=&project.id=`（准考证表含未排考占位；`stdExamTable!examTable.action` 只返回已排考）。课表脚本语义：`tableN.marshalTable(from,start,end)`、`index=D*unitCount+节次`（避开 `index+=2`）、`new TaskActivity(...,"<bits>","<startSec>","<endSec>")`，周次 `charAt(bits, from+w-2)=='1'`；学期编码是 `schoolYear` 字符串+`name`（非正方数字 xnm/xqm），推断规则按学校实际编码写。

## 排障

- 包解析失败：检查 JSON 合法性、必填表达式、能力 `id` 是否重复、`captcha_models` 权重是否完整。
- 页面中文乱码：给请求加 `"raw": true, "charset": "gbk"`；响应是错误页时用 `check`/`message` 判定并提示。
- 课表为空：检查 `maxSections` 是否过滤掉全部节次、`row.sections` 是否返回 `[起, 止]`、`once` 模式是否同时提供 `rows` 与 `row.weeks`。
- 记录页显示「暂无数据」但网页有内容：加 `check` 确认响应正常，并检查 `rows` 是否取到正确的行数组（常用 `largestRows(body)`）。
- 登录反复失败：确认验证码/跳转/cookie 罐/路径会话（`outputs` 的 `sBase`）处理。

## 审核高频坑（解析自查）

- **过滤表达式必须对坏行安全**：`filter(rows, fn(r) { int(pick(r, ['xqj'])) >= 1 && ... })` 遇到缺失/空串会先抛 `ExprError`，整表同步失败而不是跳过坏行。先用 `regexFirst(trim(str(...)), '^[0-9]+$', 0) != ''` 或惰性三元校验再 `int`；`sections` 还要确认 `end >= start`。
- **`timeSlots` 槽位必须完整**：每项需 `number` + `start` + `end`（或 `startTime`/`endTime`），`HH:mm` 且 `end > start`；只输出 `start` / 缺 `end` 会被客户端整条丢弃。`HHmm`、`HH:mm:ss` 先规范化；`maxSections` 与实际节次列表保持一致。
- **单课真实时间（`row.startTime` / `row.endTime`）**：同节次存在无课间实验课、午间加课等多套时刻时，可成对输出可选的 `row.startTime` / `row.endTime`（`HH:mm` 且 `endTime > startTime`），供支持该字段的客户端保留真实时刻（旧客户端自动忽略）。
- **学分要求 `credits` 的 `done` 键**：当教务直接返回培养方案总「已修/实修学分」且无法按 `type`/`category` 逐门匹配汇总时，标上 `"key": "done"`，供客户端保留接口值。
- **常见函数签名误区**：`has(list, item)` 仅判数组成员（对象键存在用 `obj['k'] != null`）；`max(a, b)` / `min(a, b)` 仅收两个整数参数；`reverse(text)` 仅反转字符串。
- **fallback 与输出遮蔽**：候选学期按最近优先排序，不要依赖接口原始顺序（`maxTries` 会截断）；`prepare` 输出不要与 `defs` 同名，fallback 重跑时环境优先会沿用上一候选旧值。若 `prepare` 的 `check: len(body) > 0` 会让空数组直接中止，后面的 20 周/空表兜底实际不可达。
- **`check` 要验证数据节点与类型**：只 `contains(str(body), '"datas"')` 或判断字段名存在不够，`datas:null`、错误 JSON、`items:null` 都会通过并静默返回空数据。`rows`/`pagination.total` 对 `body['x']`、`int(...)` 的下钻也要防空值/非数组/字符串。
- **分页语义**：`pagination.total` 兼容学校真实字段（如 `totalCount`/`totalResult`）及字符串/数字/null；运行时某页 `rows` 为空会提前停止，用“每页换一个学期”的技巧遇到空学期会漏掉后续学期，需用真实多学期响应验证或改用真实分页。
- **时间格式完整**：考试 `time` 必须能组成完整 `YYYY-MM-DD HH:MM-HH:MM`；有日期但未排时间不要输出半截时间，应置空或标记未排考。`HH:mm` 归一化后再输出。
- **接口与数据源**：EAMS 考试列表 `stdExamTable!examTable.action` 只返回已排考，含未排考占位的完整数据用 `stdExamTable!print.action` + `project.id`（见速查）；考试 `seat` 等语义键不要无故删空。成绩/考试非空解析未实测时，在交接中明确标注。
