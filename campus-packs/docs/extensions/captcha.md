# 验证码模型扩展

仅当登录流程出现图形验证码时阅读。协议字段见 [protocol.md 2.5](../protocol.md#25-验证码模型-captcha_models)。

## 判定与输入

1. 先确认验证码是否必须：能自动识别就保留 `login` 自动登录；滑块/点选/短信/SM2/SM4/无法还原的混淆 JS，或验证码识别不可靠时，改用 Cookie 模式（见文末）。
2. 表达式统一用 `captcha(image, '模型名')`：
   - `binary: true` 请求返回的图片字节（如 GIF/JPEG/PNG）；
   - 或 `data:image/...;base64,...` / 裸 Base64 字符串（如 CAS `loginCode` 接口返回的 `codeUrl`）。
3. 支持解码 GIF / JPEG / PNG。模型在包解析阶段校验，模型名未声明或权重不匹配会直接报错。

## 模型选型

- `linear_char`：固定字符窗口 + 灰度线性分类。适合字符位置固定、干扰少的简单验证码；权重小，参数是 `margin_x` / `pad` / `top` / `bottom`。
- `cnn_char`：整图灰度神经网络，适合旋转、倾斜、粘连、噪点、干扰线验证码。通用层：
  - `conv`：`out_channels` / `kernel` / `stride` / `padding` / `activation`
  - `maxpool`、`avgpool`：`size` / 可选 `stride`
  - `global_pool`：`mode` 取 `avg` / `max`（输出每通道一个值）
  - `dropout`：推理忽略
  - `flatten`、`dense`：`out_size` / `activation`
  - `activation`：`linear` / `relu` / `leaky_relu` / `sigmoid` / `tanh`
  - 权重按层顺序存储：conv 为 `[out][in][k][k]` + `[out]` 偏置，dense 为 `[out][in]` + `[out]` 偏置；每层先权重后偏置。`weights_dtype` 可选 `float32`（默认）或 `float16`（小端半精度，体积减半）。
  - 预处理 `preprocess`（`linear_char` / `cnn_char` 均生效）：`invert`、`auto_contrast`、`threshold`（`0-255` 或 `"otsu"`；映射 `value <= threshold ? 0 : 1`，亮=1）；顺序为灰度 → `invert` → `auto_contrast` → `threshold` → 归一化。
  - `split_slots: true`：适合横向等距多字符验证码。整图按 `char_count` 个字符槽切成宽 `input_width`、高 `input_height` 的重叠裁剪（起点 `k * (宽 - input_width) / (char_count - 1)`），共享同一套网络逐槽输出单字符；此时最后一层输出维度为 `alphabet.length`。
  - 非 `split_slots` 时输入整图缩放到 `input_width × input_height`，最后一层输出维度为 `char_count × alphabet.length`。

## 模型制作与验证

1. 从验证码接口批量获取样本（不要在登录接口上反复试错）；标注答案，重复答案可能是真实重复验证码，保留。临时样本与脚本用完清理。
2. 离线训练后导出权重与 `captcha_models.<name>`，保持 `alphabet` 顺序与训练类别一致。
3. 登录包内用 `captcha(...)` 读取识别结果，配合 `login.attempts`（协议允许 1–6，建议 ≤4，超过 4 次校验器会提示风控风险）重试；`stop` 命中「密码错误/锁定/冻结」立即停止。
4. `validate_pack.py` 通过后，用真实账号做 HTTP 实测；确认识别失败时不会误判为成功。注意部分消费端单包下载上限为 1 MB，新模型建议优先使用 `weights_dtype: "float16"` 并控制总包体积。
5. 现有包示例：`fafu` / `fafu_jsxy` 使用 `linear_char`（GIF）；`gdust` 使用 `cnn_char` + `split_slots`（CAS 返回 Base64 JPEG）。

## 降级 Cookie 模式

无法可靠自动识别或属于非图形验证码时：

- `fields` 增加 `{ "key": "cookie", "label": "登录后的 Cookie", "kind": "secret", "required": true }`；
- 不写 `login`，所有能力请求头带 `"Cookie": "trim(cookie)"`；
- `prepare` 校验页面特征，失败时提示重新登录导入 Cookie；
- 仍可交付 `timetable`，在汇报中说明验证码限制与获取 Cookie 的步骤。

## 新增能力边界

功能包只能组合已有模型类型、层与预处理参数，不能携带可执行脚本。需要新算子/激活/预处理时先在客户端引擎加通用能力，再加学校逻辑。
