# 客户端异常巡检基础验收

本次只完成待配置的采集入口、只读查询和运营处理规则，未连接真实 Sentry 项目，未发布生产。

- `node --test scripts/diagnostics/inspect.test.mjs web/tests/diagnostics.test.mjs`：13 项通过，包括真实 Sentry SDK 发往内存 transport 的脱敏 envelope 验证。
- `cd web && npm run build`：通过；锁文件变化后重新生成原生 Markdown manifest，解析器内容未变化。
- `cd desktop && npm run build:ui`：通过，已同步入口 patch；不代表原生崩溃已覆盖。
- `npm run test:node`：当次 124 项中 120 通过、4 失败。将 HEAD 的 Web 源码提取至 `/tmp/synca-crash-baseline`，同样四项失败：editor-images/image-actions/note-search 的 Node 扩展名解析，以及 locales 的键集合不一致。本次未改这些源文件。
- 无配置运行巡检：返回 `unavailable / missing_or_invalid_configuration`，没有伪报零问题。
- 既有 `synca` heartbeat 已更新并回读确认：每天北京时间 10:00，Mini 运营助理原会话，不转发。
- 独立审查发现事件详情原先未限定环境/日期；已改组织级 API 携带相同过滤器，新增回归测试。

待接入：Sentry 账号及只读凭据、发布配置、source map 上传、真实事件回读、发行包验收。iOS、MAS 原生崩溃、Electron 主进程及截图进程明确未覆盖。不能据本次测试宣称完整崩溃闭环已经上线。
