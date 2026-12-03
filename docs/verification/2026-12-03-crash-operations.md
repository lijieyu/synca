# 客户端异常巡检基础验收

本次完成采集入口、只读查询、运营处理规则和真实 Sentry 受控异常往返验证；未发布生产。

- `node --test scripts/diagnostics/inspect.test.mjs web/tests/diagnostics.test.mjs`：13 项通过，包括真实 Sentry SDK 发往内存 transport 的脱敏 envelope 验证。
- `cd web && npm run build`：通过；锁文件变化后重新生成原生 Markdown manifest，解析器内容未变化。
- `cd desktop && npm run build:ui`：通过，已同步入口 patch；不代表原生崩溃已覆盖。
- `npm run test:node`：当次 124 项中 120 通过、4 失败。将 HEAD 的 Web 源码提取至 `/tmp/synca-crash-baseline`，同样四项失败：editor-images/image-actions/note-search 的 Node 扩展名解析，以及 locales 的键集合不一致。本次未改这些源文件。
- 无配置运行巡检：返回 `unavailable / missing_or_invalid_configuration`，没有伪报零问题。
- 既有 `synca` heartbeat 已更新并回读确认：每天北京时间 10:00，Mini 运营助理原会话，不转发。
- 独立审查发现事件详情原先未限定环境/日期；已改组织级 API 携带相同过滤器，新增回归测试。

待接入：生产发布配置、source map 自动上传/归档、发行包验收。iOS、MAS 原生崩溃、Electron 主进程及截图进程明确未覆盖。不能据本次测试宣称完整崩溃闭环已经上线。

## 真实链路验证（2026-12-03）

- 组织 `synca-f9`、项目 `javascript-react`，只读权限 `event:read`；凭据保存在 Mini 私有配置，未入仓库。
- 使用 Vite 发行构建加载正式采集入口，在独立本地验证页触发 TypeError；未使用用户记录，也未向正式产品加入测试入口。
- Sentry 事件 `c230ebed465044909e4fe2e73561c829`，问题 `JAVASCRIPT-REACT-1` / `7880093728`，时间 `2026-12-03T09:07:30Z`，release `synca@67593f72`，环境 `preview`。
- inspect CLI 列表与同范围 latest 详情均返回 `ok`。压缩堆栈 `diagnostics-check-DLZzequQ.js:2:93512` 通过同次构建本地 map 映射到验证模块第 5 行、列 11（零基列），对应人为抛出异常。此为本地映射证据，不代表 Sentry 自动符号化或正式发布 map 归档已接通。
- 初次请求 preview 返回 404，受控事件入库后同样的项目 slug/环境查询成功；此前不能误报无异常。
- 服务端默认清洗与禁存新事件 IP 的复选框均确认开启。
- 临时验证页测试后删除、服务停止；合成事件保留作接入证据，不计为真实用户故障。
