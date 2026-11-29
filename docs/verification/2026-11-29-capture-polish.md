# 1.2.1 截图体验验收 — 2026-11-29

## 本次交付

- 截图入口合入「设置 → 通用 → 键盘快捷键」，去掉桌面页独立截图区和启动按钮。快捷键显示沿用其它行的键帽；截图仍可独立录入按键。
- macOS 默认 ⌥Q；旧默认 CommandOrControl+Shift+A 自动迁移到 ⌥Q，自定义值保留。Windows 沿用 Ctrl+Shift+A。
- Mac/Windows 共用五个图标：矩形标注、撤销、保存、取消、完成。按标注按钮展开颜色/粗细，完成复制真实 PNG。Enter 完成、Esc 取消、Cmd/Ctrl+S 保存。
- 框选和调整边缘时出现像素放大镜及十字准星；松开隐藏。选区尺寸保留，按原始图片像素计算，Retina 不误报逻辑尺寸。
- 底图与交互画布分层；拖动按动画帧合并更新，不再逐次重设画布尺寸、重画完整截图。隐藏窗口复用，显示器准备并行；全部图片解码后显示，每次重新采集，结束清除主图、画布和放大镜。
- IPC 来源、PNG 尺寸和标注边界验证保留。就绪请求绑定帧 ID，旧请求不能解锁下一次截图。

## 验证结果

1. `cd desktop && node --test *.test.cjs`：55/55 通过。首次在错误工作目录/受限回环环境运行有 4 项环境失败；使用规定目录和本地回环权限后全部通过，无生产代码绕过。
2. `node desktop/capture-ux.browser.mjs`：Mac/Windows 两组共享界面通过。覆盖五图标、上下文颜色栏、2×尺寸、放大镜显示/隐藏、边缘调整、保存快捷键、真实输出像素、复用重置及下述评审回归。
3. `node desktop/capture.smoke.mjs`：Mac 原生 Electron 窗口，使用隔离测试画面。12 项通过：悬停、框选、矩形、取消、取消保存、复制失败保留编辑、复制重试、真实系统剪贴板 PNG 读回、PNG 保存、每次重新采集、同窗口复用、过期就绪请求拒绝。读回图像 1160×580，测试后恢复原剪贴板。
4. `cd web && node tests/capture-settings.browser.mjs`：Web/Mac/Windows × 深浅色 6 组通过。Web 不显示本机截图入口；两客户端快捷键行位置、旧入口移除、Option 产生特殊字符时的物理按键识别、最小宽度验证通过。
5. `cd desktop && node keyboard-shortcuts.smoke.mjs`：实际 Electron 设置页深浅色、中英、640×500、125% 缩放及原有清理快捷键/原生菜单通过。旧测试数据原来删除后不返回 tombstone，已修正测试夹具以符合当前增量同步协议，未改业务删除功能。
6. Web 和 Electron renderer 构建通过。无新增构建错误；保留现有包体积提示。
7. 独立 Mac Preview 应用已生成，`codesign --verify --deep --strict` 通过；包内截图源码与当前工作区逐文件比对一致。初次签名被生成目录附带的 FinderInfo 元数据阻挡，仅清理本次生成包的该属性后重签通过，未修改系统安全设置。

原生隔离测试最终一次计时：首次准备 135 ms，复用 32/35 ms。本轮重新调用 capturePage 获取测试窗口画面；这些数据不是整机屏幕采集延时，也不代表 Windows 真机性能。尚未测真实多显示器热插拔、Windows 原生窗口/屏幕权限及运行性能。

## 独立评审与修复

- 缩小选区使标注隐藏，再移至屏幕边缘会导致 IPC 验证失败：行为测试先复现 Invalid annotation；导出保留原始描边裁剪效果，传输元数据仅包含选区内可见交集，严格边界验证保留，回归通过。
- 复用窗口结束后放大镜残留像素：测试先读到 alpha 255；reset 后像素清空（alpha 0），回归通过。
- CSP none 关键字引号：策略断言先失败，恢复原有禁止连接/基地址/表单提交的配置后通过。
- 无待处理评审项。

## 验收入口与证据

截图目录：`/Users/haer/Documents/ChatGPT/Synca/验收/1.2.1-2026-11-29-capture/`。

- `macOS-annotated.png` / `Windows-annotated.png`：共用工具栏与标注选项（浏览器运行实际截图组件，非 Windows 真机截屏）。
- `macOS-magnifier.png` / `Windows-magnifier.png`：像素放大镜、十字准星、实时尺寸。
- `macOS-shortcuts-light.png`、`macOS-shortcuts-dark.png`、对应 Windows 文件：键帽式截图入口。
- `capture-hover.png`、`capture-annotated.png`、`capture-result.png`：原生 Mac Electron 流程。
- `native-settings/`：原生 Electron 设置布局截图。

验收重点：⌥Q 打开 → 悬停拾取窗口/拖框 → 拖边缘看放大镜及尺寸 → 标注/撤销 → Enter 粘贴到聊天软件；再次截图确认无上一张画面；Cmd+S 取消后仍可继续；Esc 取消。Windows 对应 Ctrl+Shift+A / Ctrl+S，界面与规则共用。

Mac 本地验收应用：`/Users/haer/Documents/ChatGPT/Synca/验收/1.2.1-2026-11-29-capture/build/Synca Electron Preview-darwin-arm64/Synca Electron Preview.app`。使用 Preview 独立身份，没有覆盖已安装应用；首次运行的系统截图权限仍由 macOS 管理。

本次仅本地提交、构建和隔离测试；未推送、发布 TF、更新线上或 Preview 网站。
