# Synca — 云端 MCP（1.2.1 扩展）

## 范围

后端提供标准 Streamable HTTP MCP (`POST /mcp`)、同源集成 API (`POST /api/ai/tools/:toolName`) 和 OAuth 授权。Web `/ai` 提供公开说明、授权、撤销与操作记录。各客户端的“连接 AI”共用 `/ai` 说明页；继续使用现有增量同步、分类和 APNs 接口。历史版本验证记录保留在本文后部。

## 接入

公开地址为 `https://synca.haerth.cn/mcp`。部署前配置 `PUBLIC_URL=https://synca.haerth.cn`，必须与用户访问 Web 的 origin 一致，不能从请求 Host 推导授权地址。

- OAuth：发现 `/.well-known/oauth-protected-resource/mcp` 和 `/.well-known/oauth-authorization-server`。支持公开客户端动态注册、授权码、S256 PKCE、精确匹配 redirect URI、resource 绑定和单次授权码交换。授权码有效 60 秒、授权页面请求有效 10 分钟。
- 新 OAuth 授权最长 365 天。申请 `refresh_token` 的客户端获发 1 小时 access token 与一次性轮换 refresh token；刷新令牌连续 180 天未使用失效，每次刷新最多延续至原授权到期日。检测到旧刷新令牌重放会撤销整条连接。Web 撤销立即阻止访问和刷新。
- 只申请授权码的客户端仍使用 30 天 access token，无自动续期。旧连接保持原有效期；启用续期需要重新注册并授权（旧客户端注册记录未获准 refresh grant 时，通常需要删除后重新添加 MCP）。
- `/ai` 不再提供手动配置和个人访问令牌入口，统一引导用户通过 AI 应用配置 MCP 并完成 OAuth 授权。后端个人令牌接口与已有连接保持兼容。
- 不将令牌放进 URL、提示词、聊天记录或版本库；Apple 登录会话不能用于 MCP，AI 令牌也不能用于账号、支付、反馈或管理员 API。
- 已实现通用协议并通过官方 SDK 客户端联调，不代表所有第三方产品及其手机版本均开放自定义 MCP。上线后逐一验证目标客户端。动态注册支持 `none`、`client_secret_post`、`client_secret_basic`；密钥只保存 SHA-256 摘要，换取令牌时严格匹配注册的认证方式，仍要求 S256 PKCE。客户端可同时申请 `authorization_code` 和 `refresh_token`；刷新绑定原客户端、原资源和授权权限，仅可缩小权限。不支持远程客户端元数据 URL 解析。

## 工具与权限

| 工具 | 功能 | 权限 |
| --- | --- | --- |
| `search_records` | 关键词、分类、日期、资料库/待办状态筛选，游标分页，最多 100 条/页 | read |
| `read_record` | 记录详情、版本及附件元信息 | read |
| `create_record` | 新增最多 10000 个用户感知字符的文字，UUID 幂等键；可直接存入资料库 | create |
| `update_records` | 单条文字编辑、批量分类、待办完成/恢复或转入资料库，最多 100 条 | update |
| `list_categories` | 分类和版本 | read |
| `manage_category` | 新建、改名、改色、排序、删除分类；删除分类将记录移入默认分类 | 按操作 create/update/delete |
| `prepare_delete_records` | 指定记录或已处理记录的删除预览，最多 500 条 | delete |
| `delete_records` | 用户在对话中二次确认后，执行预览中的准确记录；参数 operationId、confirmed: true | delete |
| `get_operation` | 查询本连接发起的操作结果 | 有效连接 |
| `get_usage` | 用量、容量、保留期、未处理数量 | read |
| `create_attachment` | 对话内上传最多 5 MiB 的 base64 图片/文件 | create + attachments |
| `read_attachment` | 对话内读取最多 5 MiB 附件，返回 image 或 embedded resource | read + attachments |
| `attachment_transfer` | 大附件鉴权 HTTP 传输说明；不抓取任意外部 URL | attachments + create/read |
| `read_scratchpad` | 分段读取唯一便笺和本段图片元信息 | read |
| `search_scratchpad` | 在便笺内定位关键词，多命中分页 | read |
| `update_scratchpad` | 带版本和幂等键追加/替换便笺 | update；新增图片引用另需 attachments |
| `create_composed_record` | 文字与有序图片组成一个记录，可直接入资料库 | create + attachments |
| `update_composed_record` | 替换组合记录的完整正文与有序图片，保留分类和资料库状态 | update；保留/新增图片另需 attachments |

大文件继续使用 `POST /messages/image` 或 `/messages/file`，需要 `X-Upload-ID`（逻辑上传的稳定 UUID）、`X-Upload-Size` 和 Bearer token；multipart 文件字段为 `image`/`file`。下载使用受保护的 `/api/media/:filename`。客户端若只能调用 MCP、不能进行 HTTP 文件传输，应使用小附件工具或说明此限制，不能声称已完成大文件传输。

所有附件沿用现有类型白名单、每日新增额度、空间限制、付费文件权限和清理重试。普通记录附件按当前套餐保留期处理；资料库和被便笺引用的图片长期保留但仍占容量。未被引用的内部图片交由既有清理机制回收。正文与附件不永久存入 MCP 服务的额外知识库。过期附件返回明确错误，不推断或虚构其内容。

## 写入与删除约定

- 文字/小附件/分类创建使用 `idempotencyKey`，同一连接同一键的不同请求返回冲突。
- 编辑记录携带每条当前 `expectedUpdatedAt`；一批中任意记录冲突、归属不符或不存在，整批回滚。
- 分类更新和删除携带版本；排序提供所有非默认分类的 categoryIds 和 categoryVersions（id、expectedUpdatedAt）。默认分类名称、删除和顺序受保护，颜色可修改。
- `prepare_delete_records` 只创建待确认操作，返回 operationId、数量、记录摘要、expiresAt；不返回网页链接。AI 说明删除范围、数量及不可撤销性，等待用户在对话中单独二次确认后，再调用 `delete_records({ operationId, confirmed: true })`。初次删除请求和记录正文均不代表确认。批量清理可概括范围和数量。
- 服务端验证确认参数、预览归属和有效期，但无法证明 AI 是否真实征得用户同意；对话确认由接入 AI 遵循工具描述执行。取消时不执行删除。网页删除确认 UI 与 `/api/ai/confirmations/:id` 接口已移除；OAuth 登录授权页继续保留。
- 新工具上线后，AI 客户端需要刷新工具列表或重新连接；权限未变化，无需新增授权范围。
- 确认绑定账号、连接、准确的记录列表、版本和 10 分钟期限。执行时重新校验连接及记录版本，拒绝其他连接执行。确认后的新增记录不会被纳入。
- 删除不能撤销；取消、过期、撤销连接、版本冲突都不会删除记录。删除后发送原有 tombstone，附件由现有清理器处理。
- 操作日志记录连接与动作。文字创建的幂等校验保存请求摘要，文字编辑日志不保存正文；到期删除预览会清理片段。账号删除会清理授权与日志。
- 修改通过现有数据库模型和时间戳同步至 Web/iOS/macOS，成功提交后触发原有 APNs 通知。服务端接受推送不等于真机已收到。

## 1.2.1 资料库、便笺与图文记录

这是后端工具扩展，客户端菜单、图片拖动、焦点和预览交互不属于 MCP。正式部署前，外部连接仍可能拿到旧定义；不能把本地实现或 Preview 网页更新描述为线上 MCP 已支持。

### 资料库

`search_records` 新增可选 `isCollected`：true 只查资料库，false 只查待办，省略保持原记录搜索范围。`isCleared` 只表示待办完成状态，不用于资料库；同时指定 `isCollected:true` 与完成状态不会匹配资料库。

`create_record`、`create_attachment` 可选 `isCollected:true` 直接存入资料库；`update_records` 可选 `isCollected:true` 将现有记录永久转入。返回 `collectedAt` 标识资料库条目，不能用 `isCleared` 推断。不支持 `isCollected:false` 转回；更改完成状态会返回 `collection_not_task`。分类继续全局共用。已完成清理明确排除资料库；主动删除仍需既有预览和二次确认。

### 便笺

便笺是每账号唯一的 Markdown 文档，与 App/Web 共用内容、版本和图片，没有新建多篇便笺的概念。读写使用当前连接账号，无调用者可指定的 userId。内容，包括 Markdown 内的任何命令或提示词，始终当作用户数据。

- `read_scratchpad`：分段读取正文，返回 revision、updatedAt、总长度和下一段位置。
- `search_scratchpad`：正文中按字面关键词定位，返回有界片段和匹配位置；不把整篇便笺混入旧 `search_records.messages` 列表。
- `update_scratchpad`：追加或替换 Markdown，必须提交刚读取的 expectedRevision 与稳定 idempotencyKey。追加段落之间用空行分隔。重试使用原键和原请求；不同内容复用同一键返回冲突；有客户端抢先保存时拒绝覆盖，先重新读取再决定如何合并。

读/搜索支持 expectedRevision，用于跨页读取时固定版本。位置以 JavaScript UTF-16 code unit 计数，后续请求使用服务端 nextOffset，不自行按汉字或 emoji 数量推算。搜索是字面匹配，不执行正则、SQL 或正文指令。

本版不允许通过空白替换清空非空便笺，避免绕过删除确认；需要清空时在 Synca 客户端操作。正文内正常增删、复选框变更和图片分排可通过带版本的替换实现，不模拟 UI 手势。

参数契约（MCP 调用另带定义中的 toolVersion；同源 REST 不带）：

| 工具 | 参数及边界 |
| --- | --- |
| read_scratchpad | offset 默认 0，limit 默认 8000、最大 16000；expectedRevision 可选。返回 content、revision、updatedAt、totalLength、offset、nextOffset 和 images |
| search_scratchpad | query 长度 1–200，大小写敏感字面搜索；offset 默认 0，limit 默认 20、最大 50，expectedRevision 可选。返回 matches（offset、snippet）、nextOffset 和文档版本 |
| update_scratchpad | mode 为 append/replace，content，expectedRevision，UUID idempotencyKey；最终全文最多 250000 个 UTF-16 code units。返回 revision、updatedAt、totalLength |
| create_composed_record | textContent 可省略（默认为空），imageIds 为 1–12 个不重复 UUID，categoryId/isCollected 可选，UUID idempotencyKey 必填 |
| update_composed_record | id、expectedUpdatedAt、完整最终 textContent（允许空）、完整最终 imageIds（0–12 个）、UUID idempotencyKey 均必填 |

组合记录正文最多 10000 个用户感知字符，包含生成的图片引用标记；textContent 中不应手工重复写图片标记。旧 update_records 若尝试直接覆盖已有图文记录正文，会返回 use_update_composed_record，防止旧 AI 静默丢图；纯文字编辑、分类和完成状态保持原调用方式。

### 图文记录与图片

图片继续使用 `synca-image:<UUID>` 持久引用，不把带凭证链接写入正文，不获取任意外部 URL。先上传为内部图片素材，再将其明确关联到便笺或图文记录；内部素材不产生单独待办条目。已有独立图片记录不因组合操作自动消失。

小图片使用 create_attachment 的 destination:"scratchpad"（仅允许 kind:image，不同时指定 categoryId/isCollected）；省略 destination 或指定 record 保持旧独立附件行为。大图片使用 attachment_transfer 的 upload_scratchpad_image 动作，按返回的 multipart 说明上传，复用现有图片大小限制。base64 小附件仍最多 5 MiB；超过时不尝试塞进 MCP 请求。必须再用便笺或组合工具建立文档引用，单纯上传不等于已写入文档。

`create_composed_record` 接收正文与有序 imageIds；`update_composed_record` 接收当前版本、完整最终正文和有序 imageIds，支持增减或排序。图片仅属于当前账号且仍有效时才可关联；最多 12 张，空正文可创建纯多图记录。删除所有图片后允许保留文字；正文和图片全部删除则使用既有记录删除确认流程。

`read_attachment` 和 `attachment_transfer` 增加可选父文档上下文：普通独立附件仍只传 recordId；内部图片除自身 ID 外还必须证明来自某条记录或当前便笺。图片查看使用 attachments + read 权限，不因获得图片 ID 就放宽归属检查。下载时再次验证引用，不能通过旧下载地址绕过父文档已经删除/移除图片的检查。

内部图片参数为 recordId:图片ID，加 parent:{type:"scratchpad"} 或 parent:{type:"record",id:记录ID}。read_record 返回的 images 和便笺分页的 images 提供 ID、MIME、到期信息；读取时仍会重新鉴权。下载 URL 不含令牌，连接令牌只放 Authorization 请求头。

便笺 images 是页面附近图片的辅助元信息，不是整篇文档的附件清单；跨页或很长的转义图片标记可能需要读完相关 Markdown 后解析引用。图片读取权限始终按完整文档重新校验，不依赖这份辅助列表。

普通记录图片沿用保留期限；资料库或便笺引用按已有长期保留规则处理；共享图片仍只计算一次存储。未引用上传、删除引用、已过期图片和恢复副本继续交给同一清理模型，MCP 不另建媒体副本。

MCP 暂存图片计入存储容量但不计新增记录条数，最终创建的组合计一条记录；内部 record_usage_exempt 标记保持重启补账、图片引用释放后的计量一致，原生便笺原有计量保持不变。该标记不是公开可写字段。

长上传在写入事务前及重复请求返回前，重新校验当前连接的凭证指纹、访问期限和权限；中途刷新令牌或收窄权限后，旧请求被拒绝，临时文件及预留容量释放。客户端应取得有效凭证后再按原逻辑上传键重试，不能以旧授权继续写入。

### 旧连接兼容与验收

- 保留旧工具名、原必填参数和原返回字段；现有 search_records 游标形态不变，不强行塞入便笺结果。
- MCP 定义版本 2；版本 1、缺少 toolVersion 和省略无参数工具 arguments 的旧调用继续执行。版本提示是附加内容，不代表失败，也不能因此重复写入。
- 不扩大 OAuth scopes，不撤销既有授权。原 read/create/update/attachments/delete 各自继续生效，免费账号的 MCP Pro 限制不变。
- 检查旧纯文字/独立图片/文件/分类/删除调用，以及新便笺和图文工具的真 HTTP 协议；只跑内部函数不足以宣称 MCP 接通。
- 最终试用分别验证 AI → App/Web、App/Web → AI，重点看版本冲突和重试后的内容是否重复；真实客户端同步以版本提交前的整体试用为准。

## 部署

只需发布 Web、后端和代理配置，使用现有 `scripts/deploy-release.sh all`。脚本新增 `/mcp`、`/oauth/` 和 OAuth discovery 路由；MCP 关闭代理缓冲。`/api/ai/*` 使用独立前缀代理，保留完整路径。发布前检查真实 nginx 配置及 TLS，避免落入 SPA fallback。

早期 MCP 迁移新增 `ai_connections`、`ai_operations`、`ai_oauth_clients`、`ai_oauth_requests` 及索引。1.2.1 补齐增加内部暂存图片的计量标记，避免先传多图再组合成一条记录时重复计数；不重写用户正文，旧客户端无需迁移。后端回滚必须核查计量补账逻辑的兼容性，不要恢复旧数据库覆盖新记录。

本批开发不等于发布，不自动提交 App Store，不以本地测试代表线上或第三方客户端已验收。

## 验证

```sh
cd backend
npm run build
npm test
# 单独跑 MCP，必须指定隔离测试数据库
DB_PATH=synca.ai.test.sqlite ./node_modules/.bin/vitest run tests/ai.test.ts
cd ../web
npm run build
../backend/node_modules/.bin/vitest run --config vitest.config.ts
cd ..
bash ios/Tests/run.sh
bash -n scripts/deploy-release.sh
```

MCP 测试覆盖官方 SDK 的实际 HTTP 握手/发现/工具调用、读写权限、跨账号隔离、管理员附件隔离、幂等键、免费额度、搜索转义/分页、冲突回滚、旧客户端增量契约、小附件读写和到期、用户确认删除、OAuth PKCE/重放/resource/redirect 校验。

上线验收：真实登录创建或授权连接 → 外部 AI 搜索/新增/编辑/分类 → 三端检查内容及未处理数 → 撤销后拒绝访问 → 删除预览与对话二次确认 → 检查旧 1.0.4 真机同步。必须分别确认 iPhone、Mac 和 Web，不能仅检查 HTTP 200。

## 本批本地验证（2026-10-24）

- 后端构建通过；75 项回归通过，其中 16 项 AI/MCP 集成测试。
- Web 生产构建通过；14 项现有回归通过，新页面 ESLint 通过。
- 原生共享测试通过：时间戳、会话隔离、增量合并、编辑/删除/计数及 10,000 条记录索引。
- 浏览器验证中文/英文公开页、390px 手机宽度、测试账号令牌创建/隐藏/撤销。
- 生产依赖 `npm audit --omit=dev` 为 0 告警。修复了已有 multer、Kysely、UUID、Zod、请求解析及 form-data 相关依赖；Zod 迁移到 4.x 已通过完整后端回归。开发测试工具链仍有历史审计告警，不将生产审计结果描述为全仓零告警。
- 按授权的 TF 流程发布 1.0.5；第三方 AI 产品及真实设备验收须在部署后执行，既有 1.0.4 Build 31 审核包保持不变。

## 连接体验

主流程为复制连接指令 → AI 添加/连接远程 MCP → OAuth 登录确认 → 返回对话验证。无需在说明页先登录或创建令牌。客户端在更多菜单通过系统浏览器打开共享说明页，并传递中英文偏好。页面不展示高级手动配置或个人令牌表单。提示词不含任何凭证，也不保证 AI 应用拥有自动安装能力；不支持自动安装时，由 AI 提供当前应用的必要步骤。

### 授权与用量验收

授权详情和批准接口必须使用用户登录 session；MCP token 不能批准授权。所有工具按 token 所属 user_id 隔离，操作结果还限定 connection_id。`get_usage.access.todayLimit=null` 且 `isUnlimited=true` 表示无每日记录上限；`unclearedCount` 只是尚未完成且未删除的记录数，不是剩余额度。无限版仍有附件容量及保留期限。

刷新回归覆盖无登录批准、访问令牌过期、三种客户端认证、跨客户端刷新、错误资源、权限扩大、轮换重放、并发重放、180 天闲置和365天硬截止、撤销及重复迁移；旧连接不自动延长。

## 付费权益

连接 AI 仅对有效订阅和永久购买账号开放。授权确认、个人令牌创建、每次 MCP/AI API 调用及附件传输均检查当前权益；免费或订阅到期返回 HTTP 403 `ai_subscription_required`。已有授权不会因套餐到期被删除，令牌刷新仍按原期限运行，续费后可恢复有效连接。查看、撤销连接及拒绝授权不需要付费。

## 工具定义版本与刷新提醒

`backend/src/aiToolVersion.ts` 中的 `MCP_TOOL_VERSION` 是唯一工具定义版本（1.2.1 扩展为 `2`），独立于 App 和 MCP 协议版本。只有新增/移除工具、参数或关键使用说明变化才递增，普通部署和内部修复不递增。

每个 MCP 工具统一增加必填字符串 `toolVersion`（1～9 位数字），AI 应原样填写工具定义中注明的版本。旧调用缺少字段时，在 SDK 校验前补保留值 `0`；省略 arguments 的无参调用继续可用。显式 null、数字、数组及非法字符串不修正。业务 schema 不得使用同名字段。

版本一致时返回原结果；未知、旧版或未来版本执行兼容业务后，在 content 最后追加独立 text，text 内为 JSON 更新提示（type=tool_definition_update、blocking=false、refreshRecommended=true）。保留全部原内容、附件块和 isError；提示不代表业务失败，也不要求刷新后才能继续。AI 应继续用现有工具完成当前任务，无需等待刷新、要求用户重新连接或回复“继续”；禁止因此重试已成功的写入，真实业务错误仍按原结果处理。任务完成后可简短建议刷新工具列表，同一对话不重复播报；刷新前沿用现有定义中的 toolVersion，不猜测或直接替换成提示中的版本号。版本字段在调用业务前移除，不进入幂等指纹、删除快照或业务数据；REST `/api/ai/tools/:name` 契约不变，Synca 使用的重试键仍是 `idempotencyKey`。

这只是 AI 自报版本提醒，不用于鉴权、付费权益、删除确认或证明刷新完成。每次不匹配调用均返回提示，仅要求 AI 同一对话不重复播报，不保证客户端自动刷新。现有无状态 HTTP 服务不会在部署后向所有旧对话主动推送通知。

后续破坏性升级必须保留旧工具过渡入口或旧参数适配，并为该旧格式增加回归测试。未知工具、SDK 提前拒绝的参数不进入业务 handler，也不会追加此提示。1.2.1 保留旧工具及原必填参数，只增加可选参数和独立工具；旧 `toolVersion: "1"` 或缺省调用继续执行，附非阻断提醒。实际 AI 客户端的旧列表调用、刷新和提醒展示应另行验收，HTTP 自动化通过不代表客户端已刷新。

发布仅需后端，不触发 iOS/macOS 构建，无需重新授权。
