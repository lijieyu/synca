# Synca 异常巡检与修复闭环

目标：用户只需问“最近有没有崩溃”，运营助理完成查询、分类、定位和修复准备，不要求用户看监控后台。

## 接入状态与边界

当前代码已接入 Web / Electron 共享主界面 JavaScript 异常、Electron 主进程未捕获 JavaScript 异常及 renderer/child 异常退出，以及 iOS 原生崩溃。2026-12-03 已完成 Synca Sentry 组织 `synca-f9` / 项目 `javascript-react`（ID `4512536866062336`）、只读运营令牌、独立构建上传令牌和 GitHub / iOS / Mac 云构建密钥配置。服务端禁存 IP、默认数据清洗已开启。

验证状态：Web 受控异常采集回读与云端 source map 还原成功；iOS Release 整包编译成功，独立 iPhone 模拟器 App 使用同一 SDK 版本与脱敏函数完成真实崩溃 → 重启上报 → dSYM 源码行还原。Electron 主进程致命 JS 异常已验证仍退出进程并留下脱敏重试证据。2026-12-03 已通过 PR #163 合并并发布 Web 正式版 `20261203T102811Z-f9679486`，线上资产完整哈希与本地构建一致，采集配置已启用。客户端走既有自动打包；未额外查询 TestFlight 或签名发行包运行状态，不能称为客户端新版已安装或全端已覆盖。

本次新增 Mac Electron 主进程内 Sentry Cocoa 原生采集，须安装包含本次修改的新包后生效。独立签名 MAS 沙盒进程已验证真实 SIGABRT → 重启补报 → 自有源码行还原；尚未验证正式 TF GUI 包。

不覆盖：SDK 启动前的原生崩溃、截图独立窗口 JavaScript 异常、原生 helper 的完整原生堆栈、旧原生 macOS 客户端、系统强杀和卡死。renderer/child 的 `oom` 退出可以由仍存活的主进程观察，但不等于全端 OOM 覆盖。Electron 原生 crashReporter 在 MAS 包不可用。iOS 关闭 watchdog、卡死和内存扫描，不能报告这些类型已覆盖。运营日报必须区分平台和版本。

## 一次性配置

1. Sentry 项目仅限 Synca，区分 production/preview。项目设置禁存 IP，并设置数据保留期及配额；网络传输本身仍会经过服务商，不宣称完全不处理网络元数据。
2. 构建注入公开 `VITE_SENTRY_DSN` 和 `VITE_SENTRY_ENVIRONMENT=production|preview`。没有两项就不启用。发布版本自动标记 `synca@<git SHA>`。桌面构建也必须显式传入，不能假设 Web 的 `.env` 会复制到桌面。
3. 运营只读令牌限制 Synca 项目，使用 `event:read`，不要用管理令牌。安全存放到 `/Users/haer/.config/synca/diagnostics.env`（权限 600，不入仓库、不粘贴进聊天），内容包括 `SYNCA_SENTRY_READ_TOKEN`、`SYNCA_SENTRY_ORG`、`SYNCA_SENTRY_PROJECTS`（逗号分隔数字项目 ID，Synca 为 4512536866062336）、`SYNCA_SENTRY_ENVIRONMENT`。
4. 构建令牌 `org:ci` 独立存放于 Mini 的 `/Users/haer/.config/synca/sentry-build.env`（0600）以及 Synca GitHub / Xcode Cloud 的 `SENTRY_AUTH_TOKEN` 密钥。Web 和桌面构建将 JS 与隐藏 source map 保存到 `SYNCA_DIAGNOSTICS_ARCHIVE`，本地默认 `~/.local/share/synca/diagnostics`；map 不进入公开 dist。部署/CI 上传同一 release 的配套 JS/map；iOS archive 后上传 dSYM，不上传源码包。缺令牌、空符号或上传失败会停止对应发布步骤。
5. Preview 产生一条无私人内容的受控异常，记录事件 ID、release、时间和源码行；通过巡检入口回读，确认脱敏、符号映射、环境隔离均正确，再启用生产采集。原生平台必须使用各自的签名发行包单独验收。

## 每日巡检

在项目根目录运行（配置文件路径由首次接入时记录在本机运行配置中，不扫描凭据目录）：

```sh
node --env-file=/Users/haer/.config/synca/diagnostics.env scripts/diagnostics/inspect.mjs
```

本机配置已于 Web 正式上线后切到 `production`。自动任务提示中早先写的 preview/未发布是历史状态，以本段和实际配置为准；不要把 preview 验证事件混入生产日报。首次事件前 preview 环境尚不存在时接口曾返回 404；事件入库后同一查询成功，不能将此类 404 当作零事件。个人令牌仅有 `event:read`，不是项目级隔离凭据；脚本严格限制项目，未来组织新增项目后应重新审视权限边界。

默认查询北京时间前一完整自然日；参数 `--start ISO --end ISO` 可指定区间，`--issue ID` 取同一查询范围内问题的最近一条脱敏堆栈。读取不会修改或关闭问题。

没有配置时直接 `node scripts/diagnostics/inspect.mjs` 返回 `unavailable` 和退出码 2。鉴权失败、限流、网络失败或分页不完整也不能报零。`ok` 只代表 API 查询成功，不代表所有版本采集正常。

结果字段 `lifetimeEvents` 是问题历史累计事件数，**不是当日次数**。本版不输出精确影响用户数，因为没有上报账号或稳定用户标识。`latestEvent` 按同一环境和时间窗口取样，不能用 Preview 样本诊断生产问题。

日报简述：查询区间 → 平台/版本覆盖 → 新问题与复发问题 → 严重度 → 已确认根因/未知点 → 本地修复状态。仅发到既有 Mini「Synca运营助理」会话；不转发，不重复发布。

## 从异常到修复

1. 对启动失败、编辑内容丢失或高频阻断优先处理。先确认 release 和堆栈可映射；缺证据写“待定位”，不猜根因、不为了消除告警吞异常。
2. 在独立本地分支复现，用合成内容。保存问题 ID、首次/最近时间、受影响 release、复现步骤、回归测试和修复 commit 到 `docs/verification/`，不要保存原始事件或用户内容。
3. 有确定复现和根因时，运营助理可完成最小代码修复、测试、本地提交。无确定证据先记录缺口；不改生产数据，不自动重启服务，不自动 merge/发布。
4. 用户要求 TF/上线时走现有发布流程，记录实际发布 SHA。代码提交、发布完成和问题解决是三个不同状态。
5. 发布后按新 release 和明确观察窗复查。只有该版本确认有采集覆盖且未复发，才写“观察窗内未复发”；不自动把 Sentry 问题标记解决。没有流量或没有可验证覆盖时写“尚不能验证”。

## 隐私策略

仅上报标准异常类型、脱敏 JS 堆栈位置、受控构建版本和界面类型。异常 message/value、请求、账号、DOM、面包屑、变量、截图和回放均不发送；最多每个页面每分钟 10 条。禁止在日报输出完整事件、用户内容或令牌。此选择降低错误文本可读性，但保留源码定位所需的堆栈行列；需要更多信息时先本地复现。

参考：[Sentry React](https://docs.sentry.io/platforms/javascript/guides/react/)、[只读问题 API](https://docs.sentry.io/api/events/list-an-organizations-issues/)、[Electron MAS 限制](https://www.electronjs.org/docs/latest/api/crash-reporter)。

## 证据与本地兜底

- 2026-12-03 合成验证问题：`JAVASCRIPT-REACT-1`（7880093728，初始浏览器采集）；`JAVASCRIPT-REACT-2`（7880156871，云端 source map）；`JAVASCRIPT-REACT-3`（7880173971，iOS 原生崩溃和 dSYM）。均属于 preview，不计作真实用户故障，也不要自动关闭。
- Web 验证事件 `ac3ec588a2c946ecb093c4b2e5ae0640` 还原到 `diagnostics-fixture.js:2`；iOS 验证事件 `b5d887a48ba2472a8ffbeca01a427223` 还原到 `App.swift:23` / `DiagnosticScene.controlledFailure`。
- 本地 JS 兜底：`node scripts/diagnostics/symbolicate.mjs REPORT.json web`（或 `desktop-renderer`），读取同 revision 的私有映射。若 API 已返回原始源码位置，优先直接用该位置；不要再次把原始源码位置当压缩产物映射。
- Electron 在当前 profile 的 `userData/diagnostics` 保存最多 20 条脱敏事件，每分钟最多 10 条；下次启动和每分钟重试，成功后移除。损坏 JSON 隔离，不阻塞后续文件。主进程 JS 致命异常只使用 monitor，不吞异常维持假正常。
- iOS 仅保留异常类型、机器地址、dSYM 标识、release/build；清除异常文字、寄存器、线程上下文、账号、请求与用户内容。Replay 在固定 SDK 9.36.0 的 session/on-error 采样率均为 0；不启用 tracing、日志、截图、视图层级或会话统计。
- iOS Release 编译日志 `/tmp/synca-diagnostics-ios-build.log`；独立验证资料 `/tmp/synca-native-crash-qa`。临时验证 App 已卸载，模拟器已关机。验证资料不是正式安装包。

最近发布证据：PR https://github.com/lijieyu/synca/pull/163 ，merge `f96794869f9eeb194e25504ec03284469d79e5b1`，公开入口 JS `/assets/index-BWwvsE2z.js`，SHA256 `70d4d68210d1ae4a1510a246116e649c64fa7291c3c24ada3c51b4145b7ba220`。首次生产事件前环境 API 可能返回 404，仍须如实标记采集尚未观察到，不能当作零崩溃。

## Mac 原生巡检补充（2026-12-06）

- `desktop-native / native-crash` 是收到原生崩溃堆栈；`previous-run-interrupted` 仅表示上次运行未正常结束，`reason=unknown`，不得称为确认崩溃。可能包括强杀、断电或系统重启。
- `native-collector-unavailable` 表示原生模块加载失败，应优先检查对应包与签名。异常退出证据保留原版本/build，事件时间是下次启动的发现时间。
- 退出记录按环境隔离，正常 `quit` 删除本次标记；可取消的 `before-quit` 不删除。重启后补报，不需要用户查系统日志；若一直不重开，无法保证远程收到。
- Mac 原生事件仅保留类型、机器地址、镜像 UUID/基名、release/build；不上传寄存器、用户文本、账号或文件绝对路径。自有桥接模块 dSYM 随 Mac CI 上传；Electron/Chromium 内部帧尚需对应运行时符号，不能宣称全部可还原。
- 组织 issues API 的 project 参数使用数字 ID。已修正 Mini 私有配置与脚本校验。Preview 查询已验证；production 当前仍返回 404，必须报 unavailable，不能报告零崩溃。
- 验证详情见 `docs/verification/2026-12-06-mac-native-diagnostics.md`。现有 build 162 的历史退出没有可用证据，仍无法确定原因。

## 无有效 JavaScript 堆栈的事件

Web/Electron 采集补充固定 `diagnostic_kind`、`diagnostic_stack` 及 SDK 来源白名单。它们不包含原始错误文字；巡检脚本保留同样字段。`opaque-script-error` 只能说明命中了浏览器固定错误文本，不能据此定位业务代码；`resize-observer-loop` 也不能直接证明用户操作失败。`unclassified` 或旧版无字段仍需查证，不要推测性修复或关闭告警。JAVASCRIPT-REACT-6 历史两条事件无法追补被清洗的信息；详见 `docs/verification/2026-12-11-web-error-diagnostic-gap.md`。该改动的上线状态以发布记录为准。


## 2026-12-07 巡检 404 修复

同一令牌、项目及时间窗对照：`environment=production` 返回 404，preview 或不加环境参数返回 200；改用 issues 搜索表达式 `query=environment:production` 返回 200。问题出在环境参数的资源解析，不能把 404 解释为鉴权失效或应用崩溃。查询改为严格的环境搜索条件，保留项目、时间窗、分页及跨项目校验；真实 404、401、429 仍报告不可用，禁止无环境过滤的降级。环境配置仅接受字母、数字、下划线和短横线，防止搜索条件注入。单问题堆栈仍保持原有环境和时间范围。

修复后生产查询成功但未返回问题，仍标记 `collection_not_verified_by_query`；这只证明读取恢复，不证明各平台实际采集覆盖或用户没有崩溃。不要为了使生产环境出现而向生产注入合成崩溃。
