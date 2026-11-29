# Mac 同进程异步截图验证 — 2026-11-30

新模块 `Resources/native/synca-screen-capture.node` 由原有 `buildCaptureHelper` 一起构建，不启动新的截图进程。导出：

- `supportsCaptureScreens: boolean`：macOS 14 起为 true。
- `captureScreens(): Promise<{screens: [{displayId, width, height, png: Buffer}], windows: [{x, y, width, height, pid}]}>`。
- `shareableContent(): Promise<{windows}>`：供 macOS 13 先验证当前 SCK 访问，再使用旧截图路径。

SCShareableContent 和 SCScreenshotManager 调用、窗口枚举及 ImageIO PNG 编码均在原生工作线程执行；Electron 主线程只交付最终 Buffer。窗口顺序继续使用 CGWindowList 的前到后顺序。截图按 SCK `contentRect × pointPixelScale` 请求包含当前方向的 backing 像素尺寸，并要求返回 CGImage 与请求尺寸一致。拒绝空图、无屏幕、被降采样的结果及不支持的超大尺寸；不输出桌面占位图。异步回调超时后持有独立结果对象，不再访问已完成的 N-API 工作项。

错误契约：只有 `SCStreamErrorDomain / SCStreamErrorUserDeclined` 映射 `SCREEN_PERMISSION_REQUIRED`；超时为 `SCREEN_CAPTURE_TIMEOUT`；其他原生失败为 `SCREEN_CAPTURE_FAILED`。只有 macOS 14 以下为 `SCREEN_CAPTURE_UNSUPPORTED`，调用方不能因为一般失败或权限拒绝而降级到旧截图路径。

依据：Electron 45.3.2 使用 [Chromium 156.0.8078.100](https://github.com/electron/electron/blob/v45.3.2/DEPS)。其 [权限工具](https://github.com/chromium/chromium/blob/156.0.8078.100/ui/base/cocoa/permissions_utils.mm)明确将权限与签名读取标记为可能阻塞；[缩略图捕获器](https://github.com/chromium/chromium/blob/156.0.8078.100/chrome/browser/media/webrtc/thumbnail_capturer_mac.mm)会将原生截图错误转换为缺图，无法经 desktopCapturer 精确传递拒绝原因。本次不宣称证实用户设备的权限缓存根因。直接保留 [SCK 异步截图](https://developer.apple.com/documentation/screencapturekit/scscreenshotmanager/captureimage(contentfilter:configuration:completionhandler:)) 与 [userDeclined](https://developer.apple.com/documentation/screencapturekit/scstreamerror/code/userdeclined) 错误，可避免成功截图后又被同步预检否决。

本机结果：

- 编译为 arm64 + x86_64 双架构，最低部署 macOS 13；`SCScreenshotManager` 链接符号为 weak external，并有运行时版本保护。
- 初次实现误将 CGDisplayPixelsWide/High 的 1920×1080 当作 backing 尺寸，只比较 PNG 头和返回字段未能发现丢像素。审查后增加独立显示模式基准，旧产物明确失败：实际 1920，预期 3840。
- 修复后实际捕获 3840×2160，与独立 CoreGraphics display mode 的 backing 尺寸一致；逻辑显示区域为 1920×1080。PNG 签名及 IHDR 尺寸通过；100×80 逻辑框选经现有 geometry 映射为 200×160 像素。窗口枚举返回 3 个窗口。
- 更新后的 smoke 连续三次完成于 198 / 122 / 129 ms，期间 10 ms JavaScript 心跳执行 16 / 10 / 10 次；没有保存或上传屏幕图像。
- 工具受限环境曾产生真实 `SCREEN_CAPTURE_TIMEOUT`，10 秒内心跳 913 次；正常执行环境捕获成功。没有把超时误报为权限拒绝。
- 只读验证现有 `/Applications/Synca.app` 签名通过，现有 window-bounds 助手具备 app-sandbox + inherit；不是签名破坏的证据。受限环境的签名读取报错在正常权限环境复核后排除。

边界：本次 smoke 使用本机 Node 加载新 addon；尚未证明新模块在 TF 签名沙盒下运行，未执行用户拒绝/撤销授权的系统设置操作，也未在 macOS 13 设备执行兼容路径。2倍高分屏已实际验证；后续需在新 TF 验收上述场景、旋转和多屏。复验：`node desktop/screen-capture-native.smoke.cjs <构建好的 addon 绝对路径>`，会独立读取显示模式并真实捕获屏幕，仅输出尺寸与耗时。
