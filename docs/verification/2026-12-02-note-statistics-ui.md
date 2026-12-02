# 便笺统计与发送进度验收

范围：桌面 Web / Electron 共用便笺统计；Web / Electron / iOS 发送按钮可见进度移除百分号。未发布、未触发 TF。

- `node --test web/tests/text-statistics.test.ts web/tests/markdown-editor.test.ts web/tests/composer-progress.test.ts`：15 项通过。
- `node desktop/note-statistics.smoke.mjs`：真实编辑器与整页合成账号数据，验证全文/选区统计、统计菜单、切换口径不保存、本地偏好重载、编辑器外焦点、输入/撤销、远端内容替换、滚动固定位置、键盘操作、窄屏隐藏、深浅色；实际发送按钮进度只显示数字。测试不访问正式数据。
- `npm --prefix web run build`：通过。
- `cd desktop && node build-ui.mjs`：共享桌面渲染包构建通过。没有声称 Windows 真机验证。
- iOS 在既有隔离工程 `/tmp/synca-fold-ios-20261202` 更新实际 `CompositionComposer.swift` 后，以 generic iOS Simulator 编译通过；未启动模拟器、没有声称 iPhone 真机验证。无障碍仍朗读百分比。
- 独立代码评审：没有阻止提交的问题。

截图：`/Users/haer/Documents/ChatGPT/Synca/验收/2026-12-02-便笺统计/`，`workspace-light.png`、`workspace-dark.png`、`statistics-light.png`、`statistics-dark.png`、`send-progress.png`。

计数沿用已提交的 Synca v1 口径；Joyspace 完整字数算法和真实软换行行为仍未确认，本次没有增加兼容性声明。
