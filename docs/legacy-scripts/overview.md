# 拾光导入脚本库说明（存量维护线）

> **注意**：适配新学校请走 [校园功能包主流程](../campus-packs/workflow.md)，**不要**往 `resources/` 新增 `.js` 脚本。本目录仅在明确维护现有脚本库时使用，日常同时作为校园功能包的解析语义参考库。

Nexio 课程表与 SleepDown 课程表共用同一份 `index/school_index.json` 索引，在导入页展示学校与适配器，点击时按需下载对应 `.js` 脚本。

## 1. 目录与生成流程

```text
.
├── index/
│   ├── root_index.yaml        # 学校列表（手改）
│   └── school_index.json      # CI 自动生成（禁止手改）
├── resources/
│   ├── _template/             # 骨架模板（adapters.yaml + adapter-template.js）
│   └── <ID>/                  # 目录名 = root_index.yaml 里的 id
│       ├── adapters.yaml      # 该校适配器声明（可包含多个）
│       └── <script>.js        # 与 adapters.yaml 同级
├── scripts/build_index.py     # 构建与校验脚本
└── .github/workflows/build-index.yml
```

- 仅编辑 `index/root_index.yaml` 与 `resources/<ID>/`。
- 推送 `main` 后，CI 自动校验并重建 `index/school_index.json` 以及根 `README.md` 的自动统计块。
- 本地预检（需安装 PyYAML）：
  ```bash
  pip install pyyaml
  python scripts/build_index.py
  ```

## 2. 索引与 `adapters.yaml` 契约

### `index/root_index.yaml`

```yaml
schools:
  - id: "CUG"
    name: "中国地质大学（武汉）"
    initial: "C"
```

- `id` 全局唯一且等于目录名，不得含路径字符；`initial` 为单个大写首字母（用于分组排序）。

### `resources/<ID>/adapters.yaml`

| 字段 | 必填 | 客户端展示 / 作用 |
| --- | --- | --- |
| `adapter_id` | 是 | 校内唯一（建议 `学校ID_序号`），发布后不复用 |
| `adapter_name` | 是 | 适配器卡片标题 |
| `category` | 是 | `BACHELOR_AND_ASSOCIATE`（编译为 `2`）、`POSTGRADUATE`（`3`）、`GENERAL_TOOL`（`1`） |
| `asset_js_path` | 是 | 同目录下的 `.js` 文件名（构建时补全为 `resources/<ID>/<script>.js`） |
| `import_url` | 建议 | 点击适配器打开的登录入口 URL |
| `maintainer` | 是 | 卡片「维护者：xxx」 |
| `description` | 是 | 卡片正文说明（仅校园网可用时必须写明） |

同一所学校新增第二个适配器时，在 `adapters` 数组**追加**一项并放入对应 `.js`，不要覆盖旧条目。

## 3. 真实 JS 桥接口

脚本注入教务页面执行，通过以下两个桥对象与客户端通信（具体签名与避坑见 [normalization.md](normalization.md#3-桥契约最高优先级)）：

- `window.shiguangBridgePromise`：异步桥（方法返回 Promise），用于弹窗、选择器和保存课程/配置/作息。
- `window.shiguangBridge`：同步桥，用于 `showToast` 与 `notifyTaskCompletion`。

> 隐私与安全底线见 [隐私与安全边界](../privacy-and-security.md)：严禁发起与本校教务无关的请求，严禁读取无关页面内容或写入个人凭据。
