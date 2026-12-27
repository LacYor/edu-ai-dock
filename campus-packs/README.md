# 校园功能包（Campus Packs）

与客户端无关的 JSON 声明式适配仓库：每个功能包描述一所学校（或一套教务系统）的登录、课表、成绩、考试与学分规则。客户端（如 NexioSchedule）提供通用引擎，读取本仓库索引并按需下载功能包；适配学校只需新增/修改 JSON 并更新索引，不需要改客户端代码或发版。

- 一个功能包对应一所学校或一套教务系统模板。
- `timetable`（课表自动更新）为必选能力；`grades`、`exams`、`credits` 为可选能力。
- 客户端读取：`{base}/campus-packs/index.json` 与 `{base}/campus-packs/packs/<id>.json`。

## 目录

```
campus-packs/
├── index.json              # 自动生成的分发目录
├── catalog.json            # 排序、短文案例外
├── pack.py                 # 建包、校验、索引维护
├── cases/                  # 与 Kotlin 共用的合成样例
├── tools/                  # 文件契约、样例回放
├── tests/                  # 工具单测
├── packs/<id>.json         # 功能包清单（文件名与 id 一致）
├── validate_pack.py        # 功能包校验脚本
├── campus_expr.py          # 表达式求值镜像（禁止修改）
├── AGENTS.md               # 开发主流程、适配方式、扩展索引（Agent 必读）
└── docs/
    ├── protocol.md         # 完整协议字段与表达式语言
    └── extensions/         # 登录、验证码、页面解析、浏览器抓包扩展
```

## 日常维护

参阅 [维护手册](docs/authoring.md)。建包用 `pack.py new`，校验用 `pack.py check`，交付用 `pack.py finish`。索引由包和 `catalog.json` 生成。所有命令在本目录执行。

## 快速校验

```bash
python3 pack.py check --all                  # 全量检查及合成样例
python3 -m unittest discover -s tests         # 工具回归
python3 validate_pack.py                     # 校验 index.json 与全部功能包
python3 validate_pack.py packs/<id>.json     # 只校验指定包
```

功能包开发与学校适配请从 [AGENTS.md](AGENTS.md) 开始；协议字段见 [docs/protocol.md](docs/protocol.md)。
