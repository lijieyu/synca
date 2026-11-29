# 截图准星、箭头和浮层切换验收

## 已执行

- `ba1dddc`：放大镜的图像区独立容器；紫色十字与白框共用 50%/50% 锚点，底部坐标栏不参与定位。Canvas 跟随实际 DPR 绘制，减少高分屏模糊。
- `aea706b`：箭头改为连续填充轮廓，尾部到箭身渐宽、头部宽于箭身。用户看到初稿后要求大幅加粗，最终默认粗度约为初稿三倍；长箭头默认颈部宽10.8px、尾部5.4px、头部32.4px，短箭头受拖动长度约束避免变形。矩形线宽不变。
- `947aa54`：macOS 使用非激活 panel，去掉 setVisibleOnAllWorkspaces 引发的整个应用类型切换；Windows 全屏窗口路线不变。

## 根因与证据边界

- 真实 Electron 实验发现旧浮层首次创建使 app.dock.isVisible 从 true 变为 false，截图显示器及视口仍为1920×1080，排除了视口被工作区挤小。
- 当前 Electron v45.3.2 的 [NativeWindowMac 源码](https://github.com/electron/electron/blob/v45.3.2/shell/browser/native_window_mac.mm) 显示 setVisibleOnAllWorkspaces(true, visibleOnFullScreen:true) 默认调用 DockHide；普通窗口 Focus 会激活应用。
- [ElectronNSPanel 源码](https://github.com/electron/electron/blob/v45.3.2/shell/browser/ui/cocoa/electron_ns_panel.mm) 设置 NonactivatingPanel，并保留 CanJoinAllSpaces/FullScreenAuxiliary；因此截图无需再对整个应用变换类型。
- 旧准星算法在生成截图中数学上也居中，未完整复现用户看到的偏移；本次统一布局锚点并提供多缩放实测，不将原因归结为未证实的旧坐标公式错误。
- 应用状态切换问题已被失败→通过的测试捕获。主观“缩一下”还需用户在首次捕获、Esc、完成、双击完成四个时机确认，不能仅凭静态图断言完全消失。

## 验证

- 64项桌面Node测试全部通过；新箭头轮廓与默认粗度用例修改前失败、修改后通过。
- Mac/Windows浏览器配置 × DPR 1 / 1.25 / 2 六组通过：准星中心精确落在图像区中心，Canvas backing按DPR匹配；框选、微拖阈值、拖动取消、工具栏、全屏工具栏、保存快捷键、裁剪像素、重用均通过。
- 箭头/马赛克/文字浏览器测试两端通过；预览及导出、中文输入法、多行文字正常。
- 真实macOS Electron smoke：旧版首次截图Dock检查失败，新版通过；Esc、完成复制、双击完成、失败后重试、实际系统剪贴板PNG读取及文件保存通过，五次截图结束后Dock仍保持原状态。
- smoke日志中的 stale-frame、模拟剪贴板故障和不存在目录错误是主动错误注入，相关恢复断言通过。
- smoke中的保存对话框为模拟，未验证新的panel在其它应用原生全屏Space里的真实键盘焦点/真实保存面板层级；Windows本轮为共用绘制与逻辑测试，未重装VM。
- 独立代码评审未发现阻止交付的问题，以上原生场景边界已保留。

## Mini交付

- 已安装 `/Applications/Synca.app`，产品修订947aa54，版本1.2.1 (109)。
- Apple Development签名校验通过；所有包内capture文件及platform.cjs与源码一致，无临时角标诊断代码。
- 安装后ASAR SHA-256：974ca53699ad001381abd78da7c1fd5d91ca32dd0f39520ed5cde0fb878c8cc7，与staging一致。
- 启动后原账号及17条待处理记录可见；实际菜单“Capture Screen”成功打开新包内浮层。随后检测到用户改变应用状态，停止进一步UI操作，留给用户验收。
- CUA发送Option-Q后未观察到浮层，因此不将该自动化尝试记为真实快捷键通过；实际菜单启动已通过。
- 图片：`/Users/haer/Documents/ChatGPT/Synca/artifacts/2026-11-30-capture-refinement/`，包含Mac/Windows整图及arrow-detail、magnifier-detail。
