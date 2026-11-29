# 单图尺寸与截图交互验证

## 单图根因

49bc882 将旧单图记录由 AuthImage 改为 ProtectedMarkdownImage，以复用逐图复制等能力。
旧 `.auth-image .message-image` 320px 限制失效，共享图片携带 `.markdown-owned-image`，被随后加载的 calm.css 上限 100% / 480px 覆盖。不是多图行换行算法导致。
实际 CSS 层叠测试：1200×1000 测试图原渲染 576×480，修正为约320×267；800×1600为225×450；80×100不放大；200宽容器扣除内边距后174×145。

## 截图交互

- 鼠标只移动2×1逻辑像素，修复前窗口1600×860瞬变4×2；现在保持窗口选区，超过4px才启动拖动。
- 取消移动或重新框选，恢复原选区与已有标注。
- 选区内双击仅调用一次图片复制。
- 全屏主工具栏在选区内右下角；标注参数位于上方；打开参数不移动主工具栏。
- 窄高选区宽度不够时工具栏放选区外侧上方。
- 保存位置依次：上次成功保存目录、Synca 下载设置、系统下载；重启保留，失效目录回退，更新不覆盖截图快捷键。

## 已执行

- `node desktop/image-size.browser.mjs`：4种比例/容器场景通过。
- `node desktop/capture-ux.browser.mjs`：macOS/Windows UI模式通过，包括Retina、标注、放大镜、尺寸换算、微拖动、取消恢复、双击、全屏及窄选区工具栏。
- `node --test desktop/capture-preferences.test.cjs desktop/capture.test.cjs`：9项通过。
- `node --test web/tests/image-presentation.test.ts web/tests/record-image-layout.test.ts`：10项通过，原多图策略保持。
- Mac Electron `desktop/capture.smoke.mjs`：真实系统剪切板PNG写入/读取、保存取消、模拟保存失败后重试、首次自定义目录及成功后目录复用通过。隔离测试账号/数据，结束恢复剪切板。
- Web生产构建、Electron共享UI构建通过；现有大分包提示仍存在。
- 独立代码复查发现并修复窄选区宽度边界，未发现其它阻塞问题。

证据目录：`/Users/haer/Documents/ChatGPT/Synca/artifacts/2026-11-29-capture-stability/`。
Windows本轮为共享界面和逻辑验证，未重新运行Windows VM原生保存对话框。未部署Preview、未触发TF、未替换已安装应用。
