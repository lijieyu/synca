# Mac 原生退出采集验证 — 2026-12-06

## 结果

新增 Electron Mac 主进程内 Sentry Cocoa 9.36.0 桥接、脱敏、独立环境缓存、异常退出日志、Mac 构建 dSYM 上传及只读巡检分类。安装新版后生效；不能追溯恢复用户 1.2.1 build 162 已丢失的退出证据。

## 实际证据

- 26 项 Node 回归测试通过：journal、现有主进程采集、巡检范围/分页/脱敏、符号上传空输入校验。
- 原生 sanitizer 编译并执行成功，剔除文本、路径和寄存器，保留地址、版本与 build。
- 正式桥接模块 universal arm64/x86_64 编译成功、两套 dSYM UUID 非空；运行时导出仅 `start`，无 testCrash/testFlush。
- 独立签名 MAS 沙盒 QA 包 `org.haerth.synca.diagnosticsqa`（无正式 provisioning profile），仅 app-sandbox/network.client；独立容器，不加载用户记录。`packaged=true, mas=true`。
- 原生 SIGABRT 退出码 134；随后独立重启补报退出码 0。Preview 问题 JAVASCRIPT-REACT-5 / 7884945564，事件 e73843604c58455b97976a9b1079db6a，release synca@043d3994 + 本次未提交 QA 源码，build 162.99。
- 云端还原自有帧：`TestCrash` diagnostics.m:45、`SyncaDiagnosticsControlledAbort` diagnostics.m:43。此前未上传符号的事件 JAVASCRIPT-REACT-4 不作为行号还原证据。
- 真实 Node 子进程 SIGKILL 后 journal 下次启动识别 unknown interruption；ack + clean finish 后无残留。
- 独立代码复核通过；修复 boot unknown 活实例误判、损坏标记饱和、满有效 backlog 接收后补建当前 marker 三项边界。
- 巡检 project 数字 ID 校验、Mini 私有配置修正；Preview 实时查询成功。production 当前仍 http404/unavailable，不能解释为无崩溃。

## 验证范围

QA 包因独立身份无应用组描述文件，真实 crash/restart 在 SDK 启动后、完整 GUI bootstrap 前完成。验证了签名 MAS 进程内真实采集与重启云端闭环，不代表正式 TF 整包 GUI 已验收。本次没有替换 Mini 应用、合并、部署或发 TF。

Electron/Chromium 内部帧仍需运行时符号，当前只有自有原生桥接帧确认源码行。系统强杀、断电、卡死、SDK 初始化前崩溃、独立 helper 完整原生堆栈不承诺捕获；异常退出标记仅原因未知。应用不重开时无法保证远程补报。

## 后续验收

下一次授权 TF 随 Mac 打包，检查 native .node 签名、独立 symbols 上传，再观察新版 production 事件。运营助理按 crash-inspection.md 区分 native-crash / previous-run-interrupted / native-collector-unavailable；根因不明时不擅自改代码。
