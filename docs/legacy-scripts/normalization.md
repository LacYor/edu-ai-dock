# 现成 `.js` 教务脚本规范化与入库流程

> **适用范围**：仅当用户明确提供已跑通的 `.js` 脚本、要求规范化/上传/维护拾光脚本库时使用。适配新学校请改读 [校园功能包主流程](../campus-packs/workflow.md)。

目标是在**保留已验证解析行为**的前提下，修正桥契约、数据契约、明显 bug 和仓库格式问题，而非推倒重写。

## 1. 最小输入信息

| 信息 | 说明 |
| --- | --- |
| 脚本文件 | 导出的 `.js` 原文件 |
| 学校全称 / ID | 例如「西安邮电大学」 / `XUPT`（`initial` 取中文名首字母） |
| 教务入口 URL | 登录页或教务首页 |
| 网络与特殊情况 | 是否仅校园网、SSO/iframe、GBK 编码、是否需选学期或校区 |

## 2. 红线

- **不重写已验证的解析逻辑**，不为“更优雅”改变行为。
- **不手改 `index/school_index.json`**，只改 `index/root_index.yaml` 与 `resources/<ID>/`。
- **不提交任何 token、cookie、学号、姓名或真实课表数据**（详见 [隐私与安全边界](../privacy-and-security.md)）。
- **不加自动 `reload()`、自动重试或隐藏 fallback 数据**，避免掩盖真实问题。

## 3. 桥契约（最高优先级）

| 对象 | 类型 | 方法 |
| --- | --- | --- |
| `window.shiguangBridgePromise` | 异步桥（方法返回 Promise） | `showAlert`、`showSingleSelection`、`saveImportedCourses`、`saveCourseConfig`、`savePresetTimeSlots`、`saveComboSchedule` |
| `window.shiguangBridge` | 同步桥 | `showToast`、`notifyTaskCompletion` |

真实签名：

```js
showAlert(title, content, confirmText)                    // Promise<boolean>
showSingleSelection(title, itemsJsonString, defaultIndex) // Promise<number | null>
saveImportedCourses(coursesJsonString)                    // Promise<true>
saveCourseConfig(configJsonString)                        // Promise<true>
savePresetTimeSlots(timeSlotsJsonString)                  // Promise<true>
saveComboSchedule(comboJsonString)                        // Promise<true>
showToast(message)                                        // 同步
notifyTaskCompletion()                                    // 同步
```

**常见错误**：

1. 把 `showAlert` / `showSingleSelection` 调到同步桥 `shiguangBridge` 上。
2. `showSingleSelection` 第二参数传对象而非 `JSON.stringify(数组)`。
3. 取消选择（返回 `null` 或 `-1`）或取消确认（返回 `false`）时未中止导入。
4. 把 `saveImportedCourses` 返回值 `true` 当成课程数（应使用脚本自身数组长度）。
5. 写顶层 `await`（须包裹在 `(async () => { ... })()` 中）。
6. 忽略保存失败结果，仍 toast「导入成功」。

### 推荐调用骨架

```js
(async () => {
  const bp = window.shiguangBridgePromise || {};
  const bridge = window.shiguangBridge || {};

  const idx = await bp.showSingleSelection(title, JSON.stringify(labels), def);
  if (idx === null || idx === -1) {
    bridge.showToast('已取消导入');
    return;
  }

  const ok = await bp.showAlert('确认导入', content, '开始导入');
  if (ok === false) {
    bridge.showToast('已取消导入');
    return;
  }

  const saved = await bp.saveImportedCourses(JSON.stringify(courses));
  if (saved === null || saved === false) throw new Error('课程保存失败');

  if (slots.length) await bp.savePresetTimeSlots(JSON.stringify(slots));
  bridge.showToast('已导入 ' + courses.length + ' 门课');
  bridge.notifyTaskCompletion();
})();
```

## 4. 数据契约

```js
{
  name: '高等数学',
  teacher: '张三',
  position: '教105',
  day: 1,              // 1=周一 ... 7=周日
  startSection: 1,
  endSection: 2,
  weeks: [1, 2, 3, 4]  // 展开后的整数数组（1~30）
}
```

- 有真实起止时间但无节次时，使用 `isCustomTime: true`、`customStartTime: '08:00'`、`customEndTime: '09:35'`。
- 保存顺序：`课程 → 配置 → 作息（→ 组合）→ notifyTaskCompletion`。
- **空值处理**：课程为空直接抛错；拿不到配置/作息时整段跳过，不要传 `{}` 或 `[]`。
- 接口地址一律基于 `location.origin` 拼接，不写死域名；ASP.NET GBK 页面用 `TextDecoder('gbk')` 解码；`__VIEWSTATE` 运行时从页面读取；切换学年/学期 POST 后必须核对 `selected` 是否生效。

## 5. 规范化检查与验证

```bash
# 1. JS 语法
node --check resources/{ID}/{id}.js

# 2. 桥调用审阅
grep -nE "showAlert|showSingleSelection|saveImportedCourses|savePresetTimeSlots|saveCourseConfig|notifyTaskCompletion" resources/{ID}/{id}.js

# 3. 排查硬编码域名与敏感词
grep -nE "https?://|token|password|cookie|学号|姓名" resources/{ID}/{id}.js
```

## 6. 常见失败模式

| 现象 | 优先排查 |
| --- | --- |
| 全部课程无效 | `null`、嵌套数组、`weeks` 是字符串、字段名写错、`day=0` |
| 脚本超时无结果 | 全局正则死循环、`fetch` 不 resolve（避免盲目加 `reload`） |
| 弹窗直接跳过 | 误调用了同步桥 `shiguangBridge` |
| 切换学期后仍为旧课表 | POST 后未核对 `selected`，或失败后回退旧 HTML |
| 中文乱码 | 未按实际 `charset`（常见 GBK）解码 |

## 7. 入库前自检与交付模板

- [ ] 已包裹在 async IIFE 中，无顶层 `await`、无 `import`、无 `console.log`/调试代码。
- [ ] `shiguangBridgePromise` / `shiguangBridge` 调用与取消、失败分支正确。
- [ ] 课程字段、连堂合并、周次并集、保存顺序与空值跳过正确。
- [ ] 接口基于 `location.origin`；无 token / cookie / 学号 / 姓名 / 真实课表数据。
- [ ] `node --check` 通过；`index/root_index.yaml` 已登记；**未手改 `index/school_index.json`**。

```text
已规范化并准备入库。

## 仓库改动
- resources/{ID}/{id}.js
- resources/{ID}/adapters.yaml
- index/root_index.yaml 登记 {ID} / {学校全称} / {initial}

## 规范化内容
1. 桥调用顺序 / 签名修正
2. 保存结果与取消分支处理
3. 清理调试代码与无关请求（保留已验证解析逻辑）

## 验证状态
- node --check：通过
- CI 重建索引：待推送后确认
- 真实账号实测：已验证 / 未执行（原因）
```
