# Synca 异常巡检与修复闭环

目标：用户只需问“最近有没有崩溃”，运营助理完成查询、分类、定位和修复准备，不要求用户看监控后台。

## 接入状态与边界

当前代码提供 Web 和 Electron **共享主界面的 JavaScript 异常**采集入口，未配置即关闭。2026-12-03 已完成 Sentry 邮箱验证、Synca 组织 `synca-f9` / React 项目 `javascript-react`（ID `4512536866062336`）、仅 `event:read` 的运营令牌，以及本地发行构建 → Sentry preview → 巡检回读的受控异常验证。服务端禁存 IP、默认数据清洗已开启。尚未发布或启用生产采集，source map 自动上传与原生覆盖仍待完成。

不覆盖：Electron 主进程/截图独立窗口/原生 helper 崩溃、iOS 原生崩溃、macOS Store 原生崩溃、系统杀进程、OOM、卡死和启动前失败。Electron 的原生 crashReporter 在 MAS 包不可用；后续 Apple 原生报告要单独接通。运营日报必须逐项标明覆盖范围，不能用服务健康或 JS 零错误替代全端稳定性。

## 一次性配置

1. Sentry 项目仅限 Synca，区分 production/preview。项目设置禁存 IP，并设置数据保留期及配额；网络传输本身仍会经过服务商，不宣称完全不处理网络元数据。
2. 构建注入公开 `VITE_SENTRY_DSN` 和 `VITE_SENTRY_ENVIRONMENT=production|preview`。没有两项就不启用。发布版本自动标记 `synca@<git SHA>`。桌面构建也必须显式传入，不能假设 Web 的 `.env` 会复制到桌面。
3. 运营只读令牌限制 Synca 项目，使用 `event:read`，不要用管理令牌。安全存放到 `/Users/haer/.config/synca/diagnostics.env`（权限 600，不入仓库、不粘贴进聊天），内容包括 `SYNCA_SENTRY_READ_TOKEN`、`SYNCA_SENTRY_ORG`、`SYNCA_SENTRY_PROJECTS`（逗号分隔项目 slug）、`SYNCA_SENTRY_ENVIRONMENT`。
4. 另用仅构建环境可访问的上传令牌上传与 release 一致的 source map；不要将令牌或 map 放入公开站点。此步骤尚未实现，完成前只能定位压缩产物位置，不能称为可直接定位源码。
5. Preview 产生一条无私人内容的受控异常，记录事件 ID、release、时间和源码行；通过巡检入口回读，确认脱敏、符号映射、环境隔离均正确，再启用生产采集。原生平台必须使用各自的签名发行包单独验收。

## 每日巡检

在项目根目录运行（配置文件路径由首次接入时记录在本机运行配置中，不扫描凭据目录）：

```sh
node --env-file=/Users/haer/.config/synca/diagnostics.env scripts/diagnostics/inspect.mjs
```

本机配置目前明确为 `preview`，不能当作生产崩溃日报。首次事件前 preview 环境尚不存在时接口曾返回 404；事件入库后同一查询成功，不能将此类 404 当作零事件。个人令牌仅有 `event:read`，不是项目级隔离凭据；脚本严格限制项目，未来组织新增项目后应重新审视权限边界。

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
