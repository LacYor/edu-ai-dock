# XHSYSU 学分要求解析回归样例

本目录用于回归 `campus-packs/packs/xhsysu.json` 的 `credits` 解析。所有样例均已脱敏：不含学号、姓名、学校账号、Cookie、TGC/ST 或原始内部节点 ID。

- `real-tree-sanitized.html`：从真实账号打开「学生学业情况查询」后的渲染 DOM 中提取的要求树结构，仅保留用于解析的结构标签、要求/已获学分与分类文案；学生专业改为「示例专业」，原节点 ID 替换为 `req-01` 等。该样例有 19 个结构节点，其中 11 个要求学分 > 0，客户端有效明细为 7 项，合计 153.5。
- `raw-template-sanitized.js`：真实 HTTP 响应里的 JS 模板片段结构（单引号 HTML 属性、重复的条件分支模板、JS 字符串拼接标题）。用于验证去重、单引号标题、空 `yxxf`、乱序属性，以及“父项有正学分但子项全为 0 时仍保留父项”。
- `nested-variants.html`：合成 DOM 变体：双引号、属性顺序打乱、标签跨行/多空白、`&nbsp;`/`&#160;`、空 `yxxf`、嵌套 `<li>`。用于防止正则跨进子节点或静默丢行。
- `malformed.html`：只含旧 `contains` 关键词、没有可解析节点的页面；`check` 必须返回 `false`，避免客户端显示「暂无数据」。

解析策略：

1. 按 `<li>` 开始标签切分节点块，每个块只读取自身开标签与自身 `div.title` / `p.title1`，不跨入下一个 `<li>`，也不依赖固定长度。
2. 在标签内按属性名取 `id` / `parent` / `required` / `done`，允许单双引号、任意属性顺序及任意空白；`yxxf` 允许空串。
3. 标题先取 `&nbsp;`、`&#160;`、`&#xa0;` 或「要求学分」之前的内容，再兼容 JS 单/双引号字符串与渲染后的纯文本。
4. 只保留正学分的有效结构节点并按 id 去重；再仅输出“没有正学分要求子节点”的末级/有效项，且不声明 `match`，已获学分始终采用官方 `done`（避免按成绩类别匹配覆盖官方口径）。

运行：`python campus-packs/tests/xhsysu_credits/test_credits_parser.py`（期望输出 `PASS: 4 XHSYSU credits fixtures`）。
