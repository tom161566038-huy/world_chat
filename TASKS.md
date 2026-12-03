# 任务列表

按顺序完成。未完成当前阶段前，不要开始下一阶段。

## 阶段 0：仓库与文档（已完成）

- [x] 总纲、任务、Claude 约定和目录骨架入库
- [x] GitHub 远程：`git@github.com:tom161566038-huy/world_chat.git`

## 阶段 1：前端脚手架能跑起来（已完成）

- [x] 用 Vite + React + TypeScript 初始化前端（入口在 `src/client`）
- [x] 配好 `package.json`、`tsconfig`、`vite.config.ts`
- [x] 一个极简页面：显示名称、语言、房间占位
- [x] `npm run dev` 可在本地打开

完成标准：浏览器能打开页面，代码能通过 TypeScript 检查。

## 阶段 2：Worker 与单房间文字聊天（先不做翻译）（已完成）

- [x] 补齐 `wrangler.toml`，本地 `wrangler dev` 可运行
- [x] Durable Object 管理一个房间的连接和消息广播
- [x] 前端连上 WebSocket，能发、能收、消息有顺序
- [x] 消息结构使用 `src/shared` 里的类型

完成标准：两个浏览器窗口进入同一房间，互相能看到对方刚发的原文消息。

## 阶段 3：多房间（已完成）

- [x] 房间列表（先内置几个话题房间即可）
- [x] 进入 / 离开房间
- [x] 刷新后房间和近期消息还在（D1 或 Durable Object 存储，选型写进代码注释）

完成标准：至少两个房间互相隔离，刷新后能看到最近消息。

## 阶段 4：翻译适配器、缓存、查看原文（已完成）

- [x] 实现 `TranslateProvider` 和缓存（按消息 ID + 目标语言）
- [x] 同语言跳过翻译
- [x] 界面显示译文，并可展开原文
- [x] 接上一个免费或可自托管的 Provider，密钥不入库

完成标准：两个不同界面语言的窗口，能看到翻译后的消息，并能查看原文；重复消息不会重复调用翻译接口。

## 阶段 5：PWA（已完成）

- [x] 可添加到手机或桌面主屏
- [x] 移动端布局可用
- [x] 基础离线壳（断线时有提示，不要求离线发消息）

完成标准：手机浏览器能添加到主屏，全屏打开后可进出房间聊天。

## 阶段 6：基础安全（已完成）

- [x] 发送频率和内容长度限制
- [x] 简单过滤
- [x] 举报入口，并留下可查询的记录

完成标准：超频或超长消息会被拒绝；举报能被记录。

阶段 6 落地说明：

- 发送限频：每用户滑动窗口 10 秒内最多成功发 5 条（平均 0.5 条/秒，允许短促连发），
  超出返回 `error code: "rate_limited"`，不入库、不广播；窗口在 DO 内存里，重启清零（可接受）。
- 长度：服务端上限 500 字（与前端 maxLength 一致），超长返回 `too_long`，不再悄悄截断。
- 过滤（`src/worker/rooms/moderation.ts`）：同一字符连续 9 次以上、单条 3 个及以上链接、
  常见垃圾广告关键词小词表；命中返回 `filtered`，不入库、不广播、不翻译。
- 举报：聊天页每条别人的消息有「举报」入口（理由选填，上限 200 字）；服务端要求已加入
  房间且目标非空，记录写入该房间 DO 存储，键 `report:{时间戳}:{id}`，滚动保留最近 500 条。
  查询：DO 内按 `report:` 前缀 `storage.list`（本地开发可开 `.wrangler/state/v3/do/` 下的
  sqlite 查 `_cf_KV` 表）；管理界面以后需要时再加。

## 阶段 7：部署到 Cloudflare 免费层

- [x] 部署 Worker 与前端
- [x] 文档中写清部署步骤和免费层注意点
- [x] 用正式链接完成一次跨语言对聊检查（2026-11-14 已从可访问网络按
  DEPLOY.md 清单验收通过，译文 provider 为 workers-ai-glm-4.7-flash）

完成标准：不依赖本机，用公开 URL 能完成阶段 4 的体验。

进度备注（2026-11-14）：

- 已部署：正式 URL `https://world-chat.world-chat.workers.dev`。步骤与免费层
  注意点见 `docs/DEPLOY.md`。
- 线上对聊验收（第一次，版本 f0963269）：静态资源、/ws、join、history、原文
  广播均正常，**译文 20 秒以上始终未到**。原因：MyMemory 匿名额度按出站 IP
  计算，Workers 共享出口 IP 上额度常年耗尽/被拒，provider 抛错后在缓存层被
  吞成 null，于是原文照发、译文永不到、缓存为空。
- 修复一（版本 `15498aa2-f622-4bda-b224-e316924fdffd`）：默认 Provider 改为
  「Google gtx（免密钥，Workers 出站可用）优先 + MyMemory 兜底」的 FallbackProvider。
  本机 wrangler dev 已验证：google 在本机超时后自动落到 MyMemory，译文正常
  推送，重连后历史能带出缓存译文。
- 线上复验（版本 15498aa2）：译文仍 25 秒以上未到，provider 切换不是唯一原因。
- 修复二（版本 `aeb6d613-5034-46eb-8a16-3de4351a3147`）：DO 里三处
  fire-and-forget 异步（handleEvent、fanOutTranslations、backfillHistory 原为
  `void` 挂起）全部改为 `this.state.waitUntil(...)`。生产运行时在事件处理
  返回后会取消未受 waitUntil 保护的 Promise（本地 wrangler dev 不取消，因此
  本地能出译文、线上原文到而译文永不到）。改后 typecheck 通过，本地回归
  翻译链路正常。
- 第三项待复验：本机（国内网络）无法访问 `*.workers.dev`（DNS 污染 + SNI
  阻断），wrangler tail 日志流也连不上；线上验收只能由可访问网络完成，
  按 `docs/DEPLOY.md` 的 5 步清单重测，译文到达后勾选。
- 修复三（版本 `de40c9c7-3df4-4374-96c2-51d0a67e8382`）：waitUntil 已在线上
  但译文仍不到，复测确认两个免费接口在共享/云出站 IP 上都失败——
  translate.googleapis.com gtx 返回 429 HTML，MyMemory 返回 429 额度用尽。
  本次把默认 Provider 改成三棒链条：① clients5.google.com 的
  dict-chrome-ex 入口（带浏览器 UA，gtx 已弃用）；② Workers AI
  `@cf/meta/m2m100-1.2b`（wrangler.toml 增加 `[ai]` binding，Free 计划每天
  10,000 Neurons 免费额度，不绑卡不开付费）；③ MyMemory 末端兜底，并把
  「额度用尽」文案和 responseStatus≠200 显式当失败处理。AI binding 不吃
  AbortSignal，用竞速超时防止本地/边缘悬死整条链。每一棒的失败都带
  provider id + HTTP 状态码打进日志。本地回归：Google 出口超时、AI 远端
  代理超时后自动落到 MyMemory，双语译文均正常到达；`wrangler dev --remote`
  隧道在国内网络连不通，生产路径待可访问网络按 DEPLOY.md 清单复测。
- 译文自然度（版本 `828d80f8-24c2-4c79-ad21-fd8fd4e08e51`）：m2m100 译文生硬
  （「夜间验收你好」→ "Welcome to you at night"），产品负责人批准有限例外后，
  Workers AI 主模型换成 `@cf/zai-org/glm-4.7-flash`（Free 计划免费额度内、
  不绑卡；glm-5.x 需 Workers Paid 不用），链条变为 clients5 → glm-4.7-flash
  → m2m100 → MyMemory。glm 一棒用 chat messages 强约束「只输出译文」、
  temperature 0、max_tokens 按原文长度收紧、尝试关 thinking，响应解析兼容
  choices/message/response 形状并剥引号/代码块、拒答套话当失败。外部付费
  翻译/大模型 API 仍然禁止。本地用 mock AI 验证了四种响应形状、拒答识别、
  参数与整条链条（google 超时后落到 glm）；本机 wrangler dev 因 AI 远端
  代理认证刷新失败起不来，真实 glm 译文质量待可访问网络按 DEPLOY.md 清单复测。

## 阶段 8：可对外分享

目标：把正式链接发给一个新用户，对方能打开、看懂、进房间聊天。
继续用现有 workers.dev 地址，不强制注册，不接支付，不绑自定义域名。

- [x] A. 落地页：根路径先说明这是什么、怎么用，文案跟随界面语言
- [x] B. 可分享房间链接 `/r/<slug>`：点开进对应房间（需要时先收集名称和
      语言，不进错房间）；房间列表与聊天内提供复制邀请链接
- [x] C. 界面铬跟随用户语言（至少 zh/en/ja/es/fr）；聊天标题显示房间名；
      大厅/设置/聊天补 safe-area；空房间/未加入有空状态；
      修 Service Worker 不缓存错误状态码的导航响应
- [x] D. PWA 名称/图标/主题色完善；落地页与房间链接补 Open Graph 等分享元数据
- [x] E. 连不上 WebSocket / 重连中 / 翻译暂时不可用时有明确提示；
      不暴露密钥或内部错误细节
- [x] F. 简短且与产品相符的隐私说明和条款草稿页（页脚/设置可打开，
      不虚构法律主体）
- [x] 部署到正式 Workers，更新本文档的落地说明（版本、commit、验收限制）

完成标准：新用户在可访问 workers.dev 的网络上打开正式链接，能看懂产品、
选定语言进入房间聊天；分享 `/r/<slug>` 链接可直接进对应房间；断网或翻译
失败时界面有明确提示。

落地说明（版本 `e28cacad-3ba1-4e18-9692-b63c7f52efaf`）：

- 路由：不引入路由库，`src/client/router.ts` 解析 `/`、`/r/<slug>`、
  `/privacy`、`/terms`；服务端加 `[assets] binding = "ASSETS"`，
  Worker 把非静态、非 `/ws` 的 GET 统一回 index.html（SPA 兜底），
  分享链接刷新/直达都能进对页面；房间不再存 localStorage，URL 即现场。
- 落地页（`Landing.tsx`）：这是什么 + 三步怎么用 + 名称/语言表单，
  全部文案按语言渲染；浏览器语言自动预选（zh/en/ja/es/fr，默认 zh）。
  从房间链接进入且无身份时先收名称/语言再进房（提示将进入哪个房间）。
- i18n（`i18n.ts`）：zh/en/ja/es/fr 全量界面文案；房间名/话题、隐私/
  条款正文也在其中；服务端 error 按 code 映射本地化文案，不透出服务端
  中文 message；`<html lang>` 与 `document.title`（房间名 · WorldChat）
  跟随语言/视图。
- 翻译状态（E）：协议新增 `translation_failed` 事件，DO 在整条 Provider
  链失败时按目标语言定向通知（fanOut 与 backfill 两处，主链条未动）；
  前端对别人的消息显示「翻译中…/翻译暂时不可用（点击看原文）」，
  不再默默只剩原文。WebSocket 断开后每 3 秒自动重连，横幅提示
  「正在重新连接…」，离开房间不重连。
- SW 修复：导航响应仅 `response.ok` 才进缓存，错误状态码不再被离线
  回放当应用壳。
- PWA/分享（D）：manifest 名称/描述完善；index.html 补 description、
  og:title/description/type/url/image/locale×5、twitter:card
  （og:url 指向 workers.dev，换域名时同步改）。
- 隐私/条款（F）：`/privacy`、`/terms` 五语言草稿，内容只描述产品真实
  行为（消息经第三方翻译、房间保留约 100 条、举报记录、本地存储），
  不虚构法律主体；落地页与房间列表页脚可打开。
- 本地验证：typecheck 通过；`vite preview` 确认 `/`、`/r/*`、`/privacy`、
  `/terms`、未知房间均返回 SPA 壳且 OG 元数据在位；mock 环境驱动真实
  Worker fetch handler 验证 `/r/*` 兜底、`/ws` 校验与非 GET 404。
  本机国内网络无法访问 workers.dev（且 wrangler dev 因 AI 远端代理认证
  刷新失败起不来），线上体验按 DEPLOY.md 清单待可访问网络复测。

## 阶段 9：房间产品化（已完成）

- [x] 自建房间（房主创建话题房间，替代只有内置房间）
- [x] 限时开放（房间到点关闭，不再常开）
- [x] 在房人数展示

完成标准：用户可以自己创建房间并分享链接，房间列表显示在房人数，
房间可按时关闭。

落地说明（版本 `ed25d153-b56f-4adb-90b3-48ba595f3a4e`）：

- 房间目录：新增单一实例 SQLite DO `RoomDirectoryDurableObject`
  （`idFromName("directory")`，wrangler 迁移 tag `v9_room_directory`）。
  不引入 D1——目录是全局单点小数据（活跃上限 50 个），DO 存储免额外绑定，
  与消息存储选型一致。键：`room:{slug}` 房间记录、`occ:{slug}` 在房人数、
  `rate:{creatorId}` 创建限流时间戳。
- 创建（A）：`POST /api/rooms` → 目录 DO `/create`。标题 1–40 字、话题
  0–80 字（按 Unicode 码点计），时长预设 1/3（默认）/12/24 小时；服务端生成
  6 位小写字母数字 slug（避开内置房间与冲突）；同一创建者每小时最多 3 个、
  全站活跃房间上限 50，超了分别返回 `rate_limited` / `too_many_rooms`。
  创建者记录展示名 + 前端生成的访客 id（无账号体系）。
- 限时关闭（B）：目录存 `closesAt`；Worker `/ws` 放行自建房间前先查目录，
  未知/已关闭一律 404（不信任前端），放行时把 `closesAt` 带给房间 DO；
  房间 DO 首次连接写入 `room:meta` 并设 Alarm，到点广播 `room_closed`、
  断开全部连接、人数上报清零；之后 join/send 被拒（error code `room_closed`）。
  列表/查询单房时已过期记录懒清理；历史消息原设计保留在各自房间 DO，
  2026-11-26 改为「关闭即销毁」（见下方修订）。
- 在房人数（C）：以房间 DO 的 WebSocket 会话为准，join/leave/关闭时向目录
  上报 `POST /occupancy`；前端大厅列表 12 秒轮询 + 页面切回可见时刷新；
  聊天标题显示「N 人在房」（协议新增 `presence` 事件，join 后即推）。
- 空房引导（D）：房内只有自己时显示邀请链接复制横幅；「更换身份」现在会
  清掉 localStorage 的 `worldchat:profile`（阶段 8 遗留问题顺手修复）。
- 前端：大厅显示「内置房间 + 自建房间」两段列表，自建房间行显示创建者与
  关闭倒计时；创建成功面板给链接 + 进入/复制；打开已关闭房间链接显示
  「房间已关闭」页；全部新文案进 i18n ×5 语言。
- 本地验证：typecheck 通过；mock DurableObjectState + tsx 跑真实 DO/Worker
  代码——目录（创建/字段校验/限流/上限/列表/单查 200/410/404/人数写入与
  防灌键）、房间 DO（到点 Alarm 广播关闭 + 人数清零上报、fetch 带 closesAt
  设 Alarm、meta 持久化）、Worker 路由（内置直接放行、自建带 closesAt 转发、
  已关闭/未知 404、/api/rooms 代理、SPA 兜底）全部通过。顺带发现并修复
  一个真 bug：alarm() 原会在已过关闭时间时提前 return，导致休眠 DO 被唤醒后
  不广播 room_closed、连接吊死。本机国内网络无法访问 workers.dev，线上
  按 DEPLOY.md 清单待可访问网络复测。

## 阶段 10：信任与安全加固（已完成）

- [x] 举报提交失败可重试
- [x] 发送限流不因重连清零（窗口落到 DO 存储）
- [x] 简单的举报查看入口（管理侧只读）

完成标准：举报失败有重试路径；换连接刷不掉限流窗口；管理员能在线看举报。

落地说明（版本 `ee0edcc6-5b55-43b3-ade5-1d4cd2733072`）：

- 举报重试 + 限流：举报失败（网络/超时）后界面出现「重试」按钮，已填理由保留
  不必重填；被限流时给单独文案（`errReportRateLimited`，i18n ×5）。服务端
  举报限流：每用户每房间每分钟最多 3 次（`reportrate:{身份}` 滑动窗口，同样
  落 DO 存储），超限返回 `report_rate_limited`，被拒的举报不落盘。
- 发送限流持久化：窗口从 DO 内存挪到存储键 `sendrate:{身份}`，仍按用户、
  仍是 RATE_MAX=5 / 10 秒（数值未动）。重连、刷新、DO 重启后未过期记录仍
  计入；存储里只保留窗口内时间戳，过期的读时即删（每键最多 5 条，体积有界）。
  跨连接的身份键用 join 新增的可选 `visitorId`（前端 localStorage 的
  `worldchat:visitorId`，阶段 9 已有），未带时退回按连接隔离——只用于限流，
  不动消息归属的 userId，不提前做阶段 11 的身份体系。
- 只读举报查看：`GET /admin/reports`（凭 wrangler secret `REPORTS_ADMIN_KEY`，
  header `x-admin-key` 或 `?key=`），未配密钥一律 404、密钥错 401。默认列出
  内置房间 + 目录里仍活跃的自建房间；`?room=<slug>` 支持已从目录过期清理的
  自建房间（直查该房间 DO 的 `GET /reports`，历史举报仍在）。只读，无删除/
  封禁。密钥已写入生产 secret，本机副本在 `.dev.vars`（gitignored）。
- 本地验证：typecheck 通过；mock DO state + 假 WebSocket 驱动真实代码——
  发送窗口（第 6 条拒绝 / 重启+重连同身份仍计入 / 换身份独立 / 过期修剪）、
  举报限流（3 次成功第 4 次 `report_rate_limited` / 落盘 3 条 / 别人不连坐 /
  DO `/reports` 升序导出）、Worker `/admin/reports`（未配 404 / 错钥 401 /
  对钥列表含内置+自建 / 过期房间可查 / 非法 slug 400）全部通过；阶段 9
  mock 测试回归通过。本机国内网络无法访问 workers.dev，线上按 DEPLOY.md
  清单待可访问网络复测。

## 阶段 11：轻量留存（已完成）

- [x] 稳定访客身份（本地身份随重连保持，替代每连接随机 userId）
- [x] 断线重连不断消息（重连补拉错过的消息）

完成标准：刷新/断网重连后身份与聊天现场保持连续。

落地说明（版本 `f93b1ac6-f96d-4e9f-b8d0-bb1a0ec984a0`）：

- 稳定身份：join 的 `visitorId` 经 UUID 格式校验后直接作为 userId——
  消息归属、presence、发送/举报限流键全部统一到它；非法或缺失时退回
  本连接临时随机 id（旧行为）。刷新、换标签页、短暂断线后仍是同一个人，
  自己发的历史消息仍显示为「我」（senderId 匹配）。同一浏览器多标签页
  共享该 id 是期望行为。「更换身份」现在同时清 `worldchat:profile` 和
  `worldchat:visitorId`（`resetVisitorId`），下次进入重新生成，真正换人。
- 重连补拉：`message`/`history` 事件都带房间内消息序号 `seq`；客户端记
  收到的最大 seq，重连 join 带 `lastSeq` 游标，服务端用存储
  `list({ prefix, startAfter })` 下发游标之后的消息（上限 MAX_HISTORY=100，
  远大于补译的 20 条，覆盖短时断线），已缓存译文一并带上并照常异步补译；
  未带游标保持「最近 N 条历史」。前端按消息 id 去重合并，补拉不会把
  已有消息再插一遍。
- 兼容：seq 是新增字段，旧客户端忽略；限流数值未动（发送 5/10 秒、
  举报 3 次/分钟），仅限流键从「visitorId 或随机」对齐为稳定 userId。
- 本地验证：typecheck 通过；mock DO state + 假 WebSocket 驱动真实代码——
  稳定身份（合法 UUID 即 userId / 重连不变 / 消息归自己 / 超长串与路径串
  不被采信且各自退回独立临时 id）、换 visitorId 即换人、补拉（带游标只补
  之后的消息不重复 / 断线期间 25 条（>20）也补全 / 归属正确 / 无游标回退
  最近历史）、限流回归（数值未动、键跨连接生效）全部通过；阶段 9/10
  mock 测试回归通过（阶段 10 脚本的 visitorId 样例同步改成合法 UUID）。
  本机国内网络无法访问 workers.dev，线上按 DEPLOY.md 清单待可访问网络复测。

## 阶段 12：可运营（已完成）

- [x] 翻译成功率可见（按 provider 统计失败率）
- [x] 免费额度水位可见（Workers AI Neurons / Workers 请求数）

完成标准：不用翻日志就能看到翻译链路健康度与额度水位。

落地说明（版本 `9b653f6f-66b2-479c-8ad2-e2666e1603cc`）：

- 翻译记账：`createTranslateProvider` 增加可选记账回调，默认链条每棒包一层
  `RecordingProvider`——成功/失败路径原样透传，只多调一次回调（provider id +
  成败 + 简短原因，不含消息原文），主链条顺序与行为零改动。Room DO 构造时
  挂回调，fire-and-forget POST 到目录 DO `/translate-stats`，失败只打日志。
- 汇总（目录 DO，SQLite 存储，重部署不丢）：`tstat:{美东日期}:{provider}` →
  { ok, fail } 按日累加；日界用美国东部时间（America/New_York），与
  Cloudflare 免费层重置点对齐，避免与北京时间混用。失败摘要
  `tfail:…` 滚动保留最近 50 条（时间、provider、≤120 字原因）。
- 查看：`GET /admin/stats`（复用 `REPORTS_ADMIN_KEY`，鉴权与 `/admin/reports`
  完全对齐：未配 secret 404、密钥错/缺 401）。返回最近 7 天按 provider 的
  成功/失败汇总（今日置顶，无流量也列空行）+ 失败摘要。
- 免费额度水位：用自建计数做代理（今日翻译调用次数，可分 provider 看
  workers-ai 两棒）。Workers 免费 10 万请求/天（美东零点重置）、Workers AI
  免费 10,000 Neurons/天（超限当天报错停住、不扣费）写进 DEPLOY.md 对照；
  Cloudflare 没有免费只读的官方用量 API，不硬接、不写账号 token。
- 顺手小修补（阶段 11 遗留）：App.tsx 渲染 Chat 加 `key={room.id}`，从
  /r/A 切到 /r/B 时组件正确卸载重建，lastSeq 游标不再带到新房间。
- 本地验证：typecheck 通过；mock 外部 fetch + mock DO state 驱动真实代码——
  默认链第一棒 429 失败落 mymemory 成功时按 provider 分别记 fail/ok、整链
  失败每棒各记一次、统计与失败摘要不含消息原文、目录校验（空 provider/
  缺 ok/坏 JSON 均 400）、失败摘要灌 60 条只留最新 50、ET 时区与日期形状、
  Worker 鉴权（未配 404 / header 与 query 错钥 401 / 对钥透传）全部通过；
  阶段 9/10/11 mock 测试回归通过。本机国内网络无法访问 workers.dev，
  线上按 DEPLOY.md 清单待可访问网络复测。

## 阶段 13：游客身份、国旗、个人资料设置（2026-11-15，已完成）

- [x] 一进来就是游客：打开站点/房间链接自动建档案，不必先起名；落地页昵称改可选，
      /r/<slug> 无档案时自动以游客身份进入（房间关闭/不存在的判断仍在前面）
- [x] 游客名 = 本地化前缀 + visitorId 稳定派生的 4 位短号（zh 游客4821 / en
      Guest 4821 / ja ゲスト4821 / es Invitado 4821 / fr Invité 4821）；
      切语言只换前缀不改短号；老用户的 displayName 迁移为 nickname 不改成游客名；
      「换个身份」重生成 visitorId、新游客名并清空头像与资料字段
- [x] 国旗：GET /api/geo 用 Cloudflare 边缘 country（XX/T1/无效 → null 不清已有值），
      不接付费 GeoIP、不存原始 IP；emoji 旗显示在发送者名/房间列表问候/资料卡，
      识别不到不显示；隐私说明五语言补「国家推断 + 可选资料」一段
- [x] 设置：房间列表与聊天顶栏随时可开；头像（预设色板 + 上传压缩 192px/约100KB）、
      昵称（≤20 字，清空回游客名）、性别（male/female/other/private 码）、
      年龄（13–120 整数，<13 不给保存）、工作/喜好/简介（剥 HTML、限长）全选填
- [x] 档案分发：join 带 profile（清洗后落 `profile:{userId}`，滚动保留 100 份，
      头像上限 14 万字符）；新事件 member_profile / member_profiles（历史发送者
      + 在房人员）；改资料发 profile_update 立即广播；历史消息用发送者档案显示
      头像国旗；点头像/名字开轻量资料卡（只显示已填字段）；类型在 src/shared
      前后端共用，旧字段全部兼容
- [x] 全部新文案 i18n ×5；视觉沿用现有设计令牌与统一顶栏/select 规则；
      翻译主链条（src/worker/translate/）零改动

落地说明：

- 显示名不拼国旗（避免服务端 20 字截断），国旗/头像渲染时叠加；
  Profile 类型挪进 src/shared/types.ts（原 client/Landing 的 Profile 删除）。
- 本地验证：typecheck/build 通过；mock DO + 假 WebSocket 驱动真实
  RoomDurableObject——join 档案清洗（trim/限长/国家码大写/性别码白名单/
  剥 HTML/非法头像与 age<13 拒收）、member_profile 广播、member_profiles
  回放、profile_update 后消息用新昵称、档案灌 150 份只留 100——全部通过；
  真实 Worker fetch 验证 /api/geo（无 cf→null、JP→JP、XX→null、header fr→FR）。

## 阶段 14：点头像弹简略资料卡 + 查看用户主页（2026-11-15）

- [x] 聊天里点头像/名字弹简略资料卡（免费永远可看）：头像、显示名 + 国旗、
      已填字段摘要；长简介约 80 字统一省略号截断，完整简介在主页；
      没填的字段不摆空壳；点遮罩或关闭按钮关掉
- [x] 资料卡上「查看主页」入口（i18n ×5）；主页为应用内全屏视图状态
      （不新增 Worker 路由，聊天连接保持不断）：更大头像、显示名 + 国旗、
      全部已填字段与完整简介；「返回聊天」关掉主页回到房间；
      看自己时另给「编辑资料」打开已有设置面板
- [x] 门禁挂钩：`src/client/profileHomeGate.ts` 的 canOpenProfileHome 是
      「查看主页」唯一入口，现在永远放行；以后若要付费才能开主页只改这里，
      简略资料卡不受影响；拒绝时预留不可打开状态（现阶段走不到）
- [x] 数据复用房间成员档案（RoomMemberProfile），协议零改动、不塞头像字节
      进消息；视觉沿用现有设计令牌，翻译主链条零改动

落地说明：

- 共用逻辑进 `src/client/profile.ts`：profileFieldRows（资料卡/主页同一套
  字段行构建，可选 summarizeBio 截断简介）、genderLabel、summarizeBio。
- 本地验证：typecheck/build 通过。

## 阶段 15：落地页卖点 / 捐赠链接 / AI 场景房（2026-11-24）

- [x] A. 落地页主标题卖点 + 三条亮点（自动翻译 / 免费免注册 / 可装主屏），
      五语言同步，index.html 的 title/OG 描述一并换新
- [x] B. 页脚捐赠/打赏外部静态链接（Buy me a coffee 占位），PLAN.md
      「明确不做」补注：只是第三方平台外链，站内不收款不记账
- [x] C. 内置 3 个 AI 场景房（英语会话 Emma / 旅行问路 Marco / 轻松闲聊 Luna），
      AI 固定英语回复走现有翻译链；15s 节流 + 每房每日 200 条封顶；
      前端 AI 徽章、隐私说明补披露

落地说明（阶段 15）：

- 落地页（A，commit `66bccd7`）：tagline 五语言改写为主标题卖点并上字号
  （26px/600），下接三条一句话亮点（`.landing-points`，accent 圆点）；
  landingIntro / landingNote / how 区块保留不动；index.html 的 title、
  description、og:title/og:description 同步换新卖点。
- 捐赠（B，commit `b24837d`；后续改为双通道）：`src/client/links.ts`
  集中放外链。因 BMC 提现仅走 Stripe（不支持大陆个人），拆为
  `DONATE_CN_URL`（爱发电，微信/支付宝付款）与 `DONATE_INTL_URL`
  （Ko-fi `ko-fi.com/tom161566038`，海外访客刷卡或 PayPal 余额，钱直达
  绑定的大陆个人 PayPal；PayPal.me 通道弃用，因个人账户提现仅 $35 电汇
  且 Ko-fi 打赏体验更好）两条链接；上线前需小额实测 Ko-fi 到账；
  落地页与大厅页脚各加两项，`target="_blank" rel="noopener noreferrer"`
  新标签打开；PLAN.md「明确不做」注明站内不收款不记账。
- AI 场景房（C，commit 本次）：`BUILTIN_ROOMS` 追加 english / roleplay /
  smalltalk 三房（kind builtin，`BUILTIN_ROOM_IDS` 自动放行 /ws，
  大厅、/r/<slug>、recentRooms 零改动生效）；人设表 `AI_ROOM_AI`
  （slug → RoomAi）是 Worker 侧唯一数据源，O(1) 查表。
- AI 回复（RoomDurableObject.maybeAiReply）：send 后以 DO 自己的房间名
  （不信任客户端 event.roomId）查人设，`ai:` 前缀消息不再触发（防自激）；
  房里没人不回；每房 15 秒最多 1 条（`airate:` 窗口戳在生成前乐观写入，
  防并发双发）；每房每 UTC 日 200 条封顶（`aiday:{date}:{slug}`，写入时
  顺手删前一日键）；上下文 = system 人设 + 最近 10 条消息（用户消息带
  `[名字]` 前缀、连续同角色合并、尾部必须 user）；AI.run 竞速 20s 超时、
  max_tokens 400、temperature 0.8；复用 provider 的
  extractChatText/normalizeChatText（已 export，剥引号/代码块、识别拒答
  套话）后截断 500 字、过 findSpam、closed 复查；入库后广播
  member_profile（isAi:true）+ message，译文走现有 fanOutTranslations
  （sourceLang=en，各用户母语自动覆盖）。失败只打日志（不带消息原文）。
- 前端：Chat.tsx AI 消息旁显示 `AI` 胶囊徽章（.ai-badge，accent 令牌）
  且不显示举报入口；Rooms.tsx 内置房行标题旁同样显示徽章；i18n ×5 补
  3 房标题/话题（roomMeta keyMap 同步）与隐私说明 AI 披露一句。
- 本地验证：typecheck/build 通过；mock DO state + 假 WebSocket + mock AI
  驱动真实 RoomDurableObject——AI 英语回复入库广播（带 seq/isAi 档案）、
  system 人设与 [名字] 前缀上下文形状、15s 节流（窗口内第二条沉默、
  过期恢复）、每日 200 条封顶、拒答套话不发消息、普通房 lobby 无 AI
  行为，全部通过。真实 glm 回复质量与线上体验待部署后按 DEPLOY.md
  清单复测。
- AI 房保持英文（2026-11-26 修订，commit 本次）：用户反馈中文界面下
  AI 房变成「纯中文聊天」——两层修复：① systemPrompt 末句改为
  「Always reply in casual English only, even if the user writes in
  another language」，压住 glm 被中文带跑；② Chat.tsx 中 AI 消息
  （room.ai 存在且 senderId 为 `ai:` 前缀，常量挪到 shared/rooms.ts
  前后端共用）反转为主显英文原文、译文点「查看译文」才展开
  （i18n ×5 补 showTranslation/hideTranslation）；普通房间与用户
  自己的消息展示逻辑不动。

## 修订：自建房间关闭即销毁内容（2026-11-26）

- [x] 房间到点关闭时清空房内全部存储（消息、译文缓存、举报记录、
      成员档案、限流/AI 计数窗口），只留 `room:meta` 供 DO 重启后
      自识别「已关闭」；DO 休眠期间错过 Alarm 的，下次被唤醒时补清。

落地说明：`RoomDurableObject.alarm()` 关闭广播、断连、人数清零上报之后
调用 `wipeRoomContent()`（list 全键、过滤 META_KEY、按 128 键分批 delete）；
`ensureRoomMeta()` 发现已过关闭时间也补一次清空（幂等）。内置房间没有
closesAt 不受影响。隐私说明五语言同步补一句「自建房到期关闭时消息与
相关记录会被删除」。

## 阶段 16：房间主题背景（80 张真实照片 + 房主上传图片）（2026-11-26）

- [x] 共用类型：`src/shared/roomThemes.ts`（RoomThemeId 80 个照片主题
      白名单 + isRoomThemeId 校验）；Room 加 `theme?` 与瞬态 `isCreator?`；
      CreateRoomInput 加 `theme?`；错误码追加
      filtered/invalid_theme/forbidden/bg_too_large/bg_invalid；
      protocol 追加 `room_theme`/`room_background` 事件，`joined` 带可选
      `background`（旧客户端忽略）。
- [x] 目录 DO：create() 校验 theme 白名单 + title/topic 补跑 findSpam
      （命中返回 filtered）；`creator:{slug}` 单独存创建者 id（绝不进 Room
      记录——GET /api/room 原样外发，泄露即可冒充房主）；purgeExpired
      一并删 creator 键；新端点 POST /theme（房存在未关闭 + creator 匹配
      + 白名单 → 更新 Room 记录）与 POST /verify-creator（204/403）；
      getRoom 识别 `?creator=` 命中时附 `isCreator: true`。存量旧房无
      creator 键 → 鉴权 403，最长 24h 自然过期，不迁移。
- [x] Room DO：新键 `bg` = { theme?, image? }（MAX_BG_CHARS=300_000，
      dataURL 严格形状 `data:image/(webp|jpeg|png);base64`）；POST /bg
      sanitize → 限流（`bgrate:` 复用 loadWindow，60s/6 次）→ 存/删 →
      广播 room_theme / room_background；join 读 bg 随 joined 单发
      background（大图不进广播热路径，但变更事件仍全房广播）；
      ensureRoomMeta 在 bg 键不存在且 theme 参数合法时幂等播种；
      关房销毁走既有 wipeRoomContent，bg 键自动覆盖。
- [x] Worker：POST /api/room/:slug/theme（目录鉴权并写记录 → Room DO
      /bg 同步广播，目录先写、DO 失败重试自愈）；POST /api/room/:slug/
      background（Worker 先按 >320k 预检 400 → 目录 verify-creator →
      Room DO /bg）；两路由排除 BUILTIN_ROOM_IDS（内置房 404）；/ws
      转发前 `searchParams.delete("theme")` 再按目录记录回填（防伪造种子）。
- [x] 内置主题图：80 张真实照片（世界名胜 + 世界室内，Unsplash/Pexels
      License，来源见 public/themes/CREDITS.md），大图 1440 宽 JPEG
      （超 280k 的降 1280/q32 重压）、缩略图 240 宽（*-thumb.jpg），
      打包仓库同源伺服，建房表单只加载缩略图。
- [x] 前端：`src/client/roomThemes.tsx` ROOM_THEME_OPTIONS 由白名单
      生成 + 共用 ThemePicker（radiogroup，每张缩略图下方一行本地化
      描述，超长 line-clamp 两行截断）；主题名 ×5 语言在
      `src/client/themeNames.ts`（单独成表，不进 i18n.ts）；Rooms 建房
      表单加主题单选行；Chat.tsx bgTheme/bgImage 状态（room.theme 即时
      上墙 → joined 校正 → 广播实时跟进）、chat-bg 全屏铺底（照片叠
      0.3 白纱 + 界面铬 backdrop-blur 半透明浮层）、计时房间顶部剩余
      时长 chip、房主（room.isCreator）header「背景」按钮开面板（换
      主题/上传/恢复默认/合规提示）；App 房间解析 lookupRoom 带
      creator；profile.ts compressImage 泛化（compressAvatar 行为
      不变）+ compressBackground（1280/1024/800 × 0.8/0.65/0.5 ≤300k）；
      api.ts updateRoomTheme/uploadRoomBackground/lookupRoom(creator?)。
- [x] 样式与文案：`.chat-bg` fixed 铺满全屏 z-index 0、内容层提级 1、
      `--veil` 半透明界面铬 + backdrop-filter blur、上传图叠白纱；
      `.theme-thumb-caption` line-clamp 两行；i18n ×5 保留界面铬文案
      （主题名移至 themeNames.ts）；隐私说明 ×5 补「房主上传的房间
      背景存房间存储，房间关闭时删除」。

上线（2026-11-26）：已推送并部署，线上版本 `0b17e0a8-d717-4172-91e8-ab23275e3b17`。

验证：tsc 两份 tsconfig + vite build 全过；本地 wrangler dev 实测——
建房带主题、垃圾标题 filtered、非法 theme invalid_theme、
isCreator 仅 ?creator= 命中时出现、非房主换主题/传图 403 forbidden、
500k 图片体 bg_too_large、javascript: 伪协议 bg_invalid、/ws?theme=…
伪造参数被清（joined 仍回目录记录主题）、上传后 room_background
广播至既有连接、新加入者 joined 带上 image、清主题+删图后 joined 无
background。线上待复测：真实手机半透明可读性（深色照片）、大图广播
到达率、房间到期 bg 键销毁。

## 阶段 17：缘分与人气（访客足迹 / 心动匹配 / 私聊房 / 深色主题）（2026-11-30）

底线：不造假用户（访客与心动一律真实数据，绝不灌假访客），不站内收费
（访客名单免费全可见，不做「想知道是谁请付费」）。语音房、直播仍不做。

- [x] A. 主页访客足迹：翻看别人资料卡/主页时记录一次真实访问
      （同一访客 10 分钟内不重复记，每人每房滚动保留最近 50 条，viewer
      信息为访问当时快照）；被看的人在线则实时轻提示「xx 看过你的主页」；
      自己的主页显示完整访客名单（头像+名字+时间），免费全可见
- [x] B. 心动按钮：资料卡上对同房真人（非 AI、非自己）可「心动」；
      心动记录按 userId 落房间 DO；单向心动不通知对方（防骚扰）
- [x] C. 双向心动 → 私聊房：相互心动时系统自动创建 2 人私密限时房
      （24 小时，标题「A ♥ B」，不进公开列表；到期走「关闭即销毁」，
      私聊内容一起没）；双方在线实时收到 match 弹层，离线方补存
      pending，下次进房随 joined 下发；复用目录 + Room DO + 翻译链，
      零新存储；重复心动回已有的私聊房，不重复建
- [x] D. 夜聊深色主题：data-theme 切换（跟随系统初始值，手动切后持久
      localStorage），Chat 与大厅顶栏各一个入口；CSS 变量层实现，不动结构
- [x] 配套：目录 DO 支持 system 内部创建私密房（Worker 剥掉客户端伪造的
      system/private 字段）；全部新文案 i18n ×5；隐私说明 ×5 补披露
      （访客记录、心动记录、私聊房 24 小时销毁）
- [x] 配套：favicon 换新（中间地球 + 两边两颗心，心动粉 #FF8FA6，
      品牌蓝沿用；icon-192/icon-512/apple-touch-icon/maskable 四张
      同步重生成，文件名不变，index.html 与 manifest 零改动）

完成标准：两个窗口互看资料卡 → 双方主页访客名单出现对方；A 心动 B 后
B 再心动 A → 双方收到配对弹层并可进入私聊房私聊（房里消息正常翻译）；
单方向心动时对方无任何通知；深色主题切换即时生效且刷新后保持。

落地说明（2026-11-30）：
- 协议：ClientEvent 增 `visit` / `get_visits` / `like`；ServerEvent 增
  `profile_visit` / `profile_visits` / `liked` / `match`，joined 增
  `pendingMatch`（离线配对补发一次）。类型在 src/shared/protocol.ts。
- 房间 DO：visit 10 分钟去重、50 条滚动、20 次/分限流；like 目标必须在房
  或留过档案且非 AI，10 次/分限流；mutual 用排序 userId 对作 matchKey，
  复用目录 system 建房（creatorId "matchmaking"，24h），重复心动直接回
  现成私聊房。worker typecheck + vite build 通过。
- 目录 DO：create 接 `system:true` 内部标记（跳过 spam 过滤与创建者限流），
  room 记录带 `private:true`；list() 过滤 private。Worker 在 /api/rooms POST
  剥掉客户端传入的 system/private 字段，防伪造私密房。
- 本地双客户端冒烟全过（12/12）：实时访客提示、10 分钟去重、访客名单、
  单向心动零通知、mutual 双方实时收 match、私密房不进 /api/rooms、
  可正常连入私聊房、重复心动回已建私聊房。
- 前端：资料卡心动按钮、自己主页的访客名单、match 全屏弹层 + 顶部横幅、
  访客轻提示 toast、Chat/大厅顶栏深浅色切换；深色主题走
  `:root[data-theme="dark"]` CSS 变量覆盖。

审阅修订（2026-11-30 第二轮，全部落地）：
- favicon 缓存击穿：index.html 与 manifest 的图标 URL 加 ?v=2，新图标立即生效
- 入口改名：chat/大厅的「设置」→「我的」（en Me / ja マイページ / es Yo /
  fr Moi），面板标题改「我的主页」
- 单向心动匿名通知：新 ServerEvent `liked_you`——对方实时收到「有人对你
  心动了」，不透露是谁；不在线不发、不落存储，重复心动不再打扰；隐私
  说明 ×5 同步改口径（身份在相互心动后才公开）
- 背景人人可换：自建房（非官方）所有在房成员都能随时换主题/上传图，
  房主不在房仍可（verify-creator 快路径）；Room DO 新增 /has-member
  内部查询，目录 setTheme 接 viaMember 内部标记；官方房间仍 404
- UI 动效：心动按钮悬停心跳、配对弹层弹出+大心跳动+漂浮小心、轻提示
  顶部滑入、房间卡悬停浮起、大厅标题渐变字；prefers-reduced-motion 全降级
- 冒烟 9/9：匿名通知、重复不扰、互心配对、非房主 403→入房 204、房主
  不在房 204、官方房 404

## 阶段 18：我的主页 / 主页炫化 / AI 头像审核 / 全局收件箱（已完成 2026-11-30）

- [x] 「我的」分展示页与设置页：大厅与聊天页各一个「我的」入口进展示页
      （谁看都一样，含自己），编辑入口在展示页内；设置页 = 原表单扩展
- [x] 主页炫化：hero 虚化海报（照片墙首图/头像 blur(24px) + 渐变压暗）、
      头部排版改左头像/右昵称 + 性别/语言徽章、照片墙 3 列网格、
      技能/目标区块、全部已填字段
- [x] 自定义头像 + AI 自动审核：`src/worker/moderation/avatarAi.ts`
      （看图模型 15s 竞速 → glm-4.7-flash APPROVE/REJECT 10s 竞速，
      判读不清 = error 可重试）；fail-closed——AI 挂/超时/额度尽头像不落盘
      响应 busy，文字字段照常保存；被拒图片绝不落盘；同一张已过审头像
      复用结论不重复烧额度；额度 5 次/日/人、300 次/日全站（美东日界）；
      admin `/admin/avatars`（日志 200 条）+ `?visitor=` 看原图 +
      `/admin/avatars/recheck` 手工改判（复用 REPORTS_ADMIN_KEY）。
      看图模型上线踩坑：llava-1.5 账号清单不存在（5007）、moondream3.1
      实测恒返回 {}，最终定 `@cf/meta/llama-3.2-11b-vision-instruct`
      （响应 {response}，账号需同意一次 Community License，已同意）
- [x] 全局收件箱：目录 DO 落真实事件（主页访客/匿名心动/配对，滚动 50 条，
      liked_you 匿名 name 置空、不存头像 dataURL），右上角信封 + 未读角标
      （30s 轮询 + WS 推送即时刷新），打开即推已读水位；「私聊」段落列
      我参与的心动私聊房（目录写 mroom:{slug}，ensureMatchRoom create 带
      members，随房间过期一并清理）；Chat 顶栏的「设置」入口改为「我的」
- [x] 全局档案同步：保存设置时 POST /api/me（目录 DO user:{visitorId} 键，
      防御性再清洗）；照片墙 6 槽即选即传（photo:{visitorId}:{0-5}，
      ≤300k/槽、10 次/60s）；技能/目标 ≤80 字
- [x] 国家/地区手动设定：设置页全量 ISO 3166 下拉（Intl.DisplayNames 按
      界面语言本地化，无翻译表）；手动选定后 countrySet 锁定，边缘 /api/geo
      探测不再覆盖（挂 VPN 也不改），选「自动探测」恢复
- [x] 换个身份：POST /api/me/delete 清全局档案/照片/通知/已读水位/限流键/
      mroom 索引（隐私承诺 ×5 语言同步披露）；POST /api/rooms 剥掉客户端
      伪造的 members/memberNames（与 system/private 同级）
- [x] 相册类大字段按需拉取：全局档案/照片只存目录 DO，展示时 HTTP 拉取
      （GET /api/user/{uuid}[/photos]），join 广播热路径零变化（protocol.ts
      未动）；文档：CLAUDE.md 补 Workers AI 审核批准记录，PLAN §11 阶段 18
      改已批准，PLAN §12 登记后备创意（阶段 19 大改版/虚拟币、AI 房间氛围
      摘要、房间卡改版、主页操作条）

完成标准（本地 wrangler dev 冒烟，全部通过）：文字档案保存回读、skills
80 字截断 + HTML 剥除；头像 1x1 PNG → llava 超时 fail-closed busy +
日志 error、档案头像不落盘；照片墙 6 槽上传/第 7 槽 400/单槽删除；
双客户端 WS：A 看 B → B 收 inbox visit（带名字），A 单向心动 → B 收
匿名 liked_you（name 空、无国旗），互心 → 双方 match + 私聊会话、私聊房
private:true 不进公开列表；inbox/read 后 unread=0；me/delete 后档案/
通知/会话全空；伪造 members 的建房请求被剥字段。AI approved 路径本地
跑不了远端模型，部署后复测。

线上复测（worldchat.chat，2026-11-30 全部通过）：真实照片头像走完
看图→判定→approved→落盘全链路（审核日志描述准确）；同一张图重复保存
1.2s 秒回 approved（复用结论）；文字档案回读正常；me/delete 后
GET /api/me 返回 profile:null；首页/rooms/geo 正常。

## 阶段 19A：五 Tab 大厅 + 星币钱包 + 每日打卡（已完成 2026-11-30）

- [x] 底部五 Tab 壳：首页 `/` / 搭子 `/buddies` / 动态 `/feed` / 房间
      `/rooms` / 我的 `/me`（router.ts 加 TabName + tabPath，"/" 兼容旧
      书签）；TabBar 纯 button + aria-current，字形 ⌂ ♡ ✎ ▤ ☺（无 emoji）；
      进房 onLeave / 提示页返回改落 `/rooms`；Landing（无身份）不带 TabBar
- [x] 搭子 / 动态诚实占位页：只有标题 + 一句说明，无假内容无 CTA（19B 做）
- [x] 星币钱包：`src/shared/wallet.ts`（奖励曲线 [5,5,10,10,15,20,50]，
      checkinReward / nextStreak 纯函数；zh 星币 / en Stars / ja スター /
      es Estrellas / fr Étoiles，icon ✦）；目录 DO 新键 bal:{visitorId} /
      checkin:{visitorId} / balhist:{visitorId}:{ts}:{uuid}（滚动 50 条读
      20 条）；GET /api/wallet + POST /api/checkin（Worker 校验转发目录 DO，
      protocol.ts 未动，join 热路径零变化）；DO 单线程 check-then-write
      天然原子，今日已领 409 already_claimed；美东日界 + 断签归 1 重计
- [x] 每日打卡卡 CheckinCard：余额大字 + 连续徽章 + 7 格轨道
      （done/next/todo 三态、第 7 格强调）+ 领取后「+N ✦」上浮动效
      （prefers-reduced-motion 降级）；曲线与判重全在服务端，本地不自算
- [x] 首页 tab HomePage：问候 + 打卡卡 + 最近房间（从 Rooms 迁入）+
      热门房间 top3（fetchRooms 单次不轮询）；全局收件箱信封从房间 tab
      移到首页 page-top
- [x] 我的 tab MePage：打卡卡 + ProfileHome 内联（embedded 模式：static
      布局、去 role=dialog、不渲染返回/编辑按钮；Chat overlay 用法不变）
      + 设置/换身份；访客名单维持 visits=null（19B 再议）
- [x] Rooms 瘦身：删「我的」按钮 / ProfileHome overlay / 最近房间段 /
      收件箱 / LandingIntro；房间列表、创建表单、settings-link、
      identity-link、InstallHint、footer 保留
- [x] 换个身份隐私承诺闭环：me-delete 追加删 bal/checkin/balhist 三类键
- [x] 杂项：i18n 23 键 × 5 语言（TS strict 漏 key 编译失败兜底）；
      sw.js 缓存升 worldchat-shell-v3；CSS .tab-shell/.tabbar/
      .checkin-*/.placeholder/.profile-home--inline

完成标准（全部通过）：npm run build（tsc strict）；纯函数
nextStreak（null→1 / 昨天→+1 / 更早→1）、checkinReward（1→5、7→50、
8→5、14→50）用真实模块跑通；wrangler dev 冒烟：初始钱包全零 → 打卡
+5 streak1 → 重复 409 → 非法 visitor 400 → SQLite 手改 lastDay 为昨日
→ 再打卡 streak2 balance10 → me-delete 后钱包回全零 → 断签（lastDay
改 11-25）显示 streak0 + 再打卡归 1 重计；/me /buddies /feed /rooms
SPA 兜底 200。前端交互回归与 worldchat.chat 线上冒烟待人工复测。

## 阶段 19B（已完成）：关注体系 + 动态 + 星币礼物 + 打招呼 + 主页操作条

四块一次做完（产品负责人已拍板）：
- 搭子 tab：关注体系（单向关注无需同意），列表 = 我关注的人 + 关注我的人
- 动态 tab：纯文字帖子；发帖 +2✦（每日前 3 帖有奖），每日限 5 帖，findSpam 过滤
- 礼物：全额到账（花 N✦ 对方收 N✦），三档 5/20/100
- 打招呼：星币门槛制——发起花 5✦ 附一句话（≤60 字）落对方收件箱，
  对方回应免费，回应后建 24h 私聊房；未回应可重试
- 他人主页底部操作条：关注 / 打招呼 / 送礼（ProfileHome 非 self 非 embedded）

- [x] shared 层：FollowRecord/FeedPost/GiftRecord/GreetRecord/FollowEntry/
      BuddiesResponse/FeedResponse 类型；InboxEntry 加 gift/greet kind 与
      amount/fromId/greetId/greetText/answered；WalletReason 扩展
      post_bonus/gift_send/gift_recv/greet_send；错误码追加
      insufficient_balance/self_action/already_following/not_following/
      daily_limit/greet_answered
- [x] 目录 DO：抽 trimBalhist/credit/debit/writeInboxEntry 复用；
      新键族 fing:/fer:/post:/postday:/gift:/greet:/frate:/grate；
      九条路由（follow/unfollow/buddies/rel/feed GET+POST/feed-delete/
      gifts/gift/greet/greet-respond）；greet-respond 回应时目录 DO 内部
      调自己 create() 建私聊房（system:true + members/memberNames + 1440），
      回应免费，建房失败保持 pending 可重试；notify 白名单加 gift/greet；
      deleteMe 追删关注/招呼/收礼/帖子/限流键（保留我送出的礼物/招呼）
- [x] Worker：12 条 /api/* 转发路由（isValidVisitorId 校验后透传）
- [x] 前端：api.ts 11 个新函数；BuddiesPage/FeedPage 新组件；
      ProfileHome 操作条三按钮 + 收到的礼物段；InboxPanel gift/greet 分支
      （greet 行可回应 → 进私聊房）；App.tsx 接线 profileTarget overlay，
      替换两处占位页；礼物/打招呼弹层
- [x] i18n 38 键 ×5 语言；CSS BEM 追加；sw.js 升 v4
- [x] 验证：npm run build 通过；wrangler dev（端口 8790）冒烟 49/49 全绿
      （follow 正反路径、发帖 3 奖 2 无奖 + daily_limit + filtered、
      礼物三档 5/20/100 全额到账 + insufficient_balance 无副作用、
      greet 扣款→回应建房→answered→greet_answered、me/delete 隐私闭环）；
      前端五 tab 回归待线上复测
- [x] 提交 + 部署 worldchat.chat 线上冒烟

底线（监督要点）：绝不接真钱（虚拟币只靠打卡/发帖免费发放）；不造假用户
（帖子/礼物/关注存真实快照名，纯时间序无推荐算法）；存储只用目录 DO
SQLite 不引 D1；protocol.ts 不动（join 热路径零变化）；零 AI 调用
（findSpam 是词表，Neurons 额度不受影响）。

## 阶段 20：房间列表卡片改版（已完成）

来源：PLAN §12 候选 · 房间列表卡片改版。前端 only，零 AI、不动 protocol.ts。

- [x] 长条圆角房间卡片（房间 tab + 首页热门）：`--radius-l` 16px、加高 padding；侧栏邀请/复制改为居中小 pill
- [x] 人气「火」标志（i18n ×5：`hotBadge`）；同分类内按 occupancy 上浮（内置 / 自建各自 sort，原逻辑保留）；热房轻微抬高 + 暖色顶边
- [x] 自建房有 `theme` 时卡片虚化透出 `/themes/{id}-thumb.jpg`（列表 API 已有 theme；房主上传大图仍只在房内，列表不拉）
- [x] 涉及：`Rooms.tsx`、`HomePage.tsx`、`index.css`、`i18n.ts`、`sw.js` → v5；protocol.ts / Worker / AI 零改动

本地冒烟（wrangler `--local` :8790）：
- npm run build（tsc strict）通过
- 首页热门改为长条卡（不再是 chip）
- 两人进房后对应卡显示「火/Hot」并排到分类顶部
- 自建巴黎主题房「烟雾测试咖啡馆」卡片可见虚化封面透出，文案可读

## 阶段 21：AI 房间氛围摘要（已完成）

产品默认（Yang 拍板可先按此开工，后续可调）：
- 只抽检当前 ≥3 人在房的热门房；
- 每房刷新间隔 ≥30 分钟；
- 全站氛围摘要 AI 调用日帽 ≤50（美东日界），与头像审核计数隔离
  （共享 Neurons 池，键 `vibeq:` vs `modg:`）；
- 房间列表封面一句短文案（模型跟会话主语言走；UI 铬不另造文案键）；
- fail-soft：AI 失败绝不挡房间列表；
- 只用 Workers AI 免费层 `@cf/zai-org/glm-4.7-flash`；
- 不改 `src/shared/protocol.ts`，新能力走 HTTP；DO SQLite only。

- [x] 目录 DO：`vibe:{slug}` 缓存 + `vibeq:{日}` 日帽；`/vibe-begin` /
      `/vibe`；列表带 `vibes`；过期房清 vibe 键
- [x] Room DO：`GET /vibe-sample` 原文抽样
- [x] Worker：`GET /api/rooms` waitUntil 刷新热门房摘要
- [x] 前端：房间行 `.room-vibe` 一句话（叠在阶段 20 卡片：火标 + 虚化底）
- [x] 验证 typecheck/build；合入 main 并部署

落地说明（阶段 21）：

- 抽样：公开房（内置 + 列表自建，排除 private）且 occupancy≥3；
  先 `GET room/vibe-sample`（最近 ≤12 条原文），不足 3 条不调 AI、不占日帽。
- 闸门：`POST directory/vibe-begin` 原子推进 `refreshedAt` + 递增
  `vibeq:{美东日}`（≤50）；30 分钟内 409；日帽尽 429。与头像
  `modg:` 完全隔离。AI 失败仍保留旧 `text`，只靠 refreshedAt 节流。
- 生成：`src/worker/rooms/vibeAi.ts` → glm-4.7-flash，一句 ≤60 码点，
  跟会话主语言；成功后 `POST /vibe` 写文案。
- 列表：`GET /api/rooms` 立刻回 `vibes`；刷新丢 `ctx.waitUntil`，
  单次最多串行 3 房，失败只打日志。
- 前端：`Rooms.tsx` / 首页热门长条卡 `.room-vibe`；sw.js → v6。
  protocol.ts 未动。

## 阶段 22：我的页 HelloTalk 风改版（已完成，待审阅）

产品拍板（Yang）：「我的」布局贴近 HT 参考（无 VIP/课程/真钱）；虚化照片墙
背景（复用 `public/themes/`）；未完善资料的游客动态只读；头像圈本身即上传
入口（去掉「头像」文案）。

- [x] Me 顶栏星币 + 设置；头像/名/关注粉丝 + 编辑；统计行（连胜 / 心动你）；
      动态入口行；保留打卡与主页详情；虚化主题照片墙底
- [x] 点头像 → 现有压缩 + `/api/me` AI 审核上传流；Settings 去掉「头像」标签
- [x] Feed：无完善资料时隐藏发帖框（可浏览），链到「编辑资料」
- [x] i18n ×5；protocol.ts 不动；DO SQLite only；最小 diff；sw → v7
- [x] 提交 + PR，停审阅（不部署除非要求）

落地说明（阶段 22）：

- `MePage.tsx`：HT 风卡片栈 + `public/themes/*-thumb.jpg` 马赛克虚化底
  （固定抽 12 张，叠 `--bg` 纱）；顶栏 ✦ 余额 / 设置；头像可点上传；
  关注/粉丝来自 `/api/buddies`；连胜来自 wallet.streak；「心动你」= 收件箱
  `liked_you` 条数；动态行跳 `/feed` 并显示本人帖数。
- 头像：Me 与 Settings 均去掉「头像」文案；点圆圈开文件选择 →
  `compressAvatar` → `saveMyProfile`（AI 审核 fail-closed）；编辑按钮仍开设置。
- `hasCompletedProfile`（`profile.ts`）：昵称/头像/任选填字段/手动国家；
  纯游客 Feed 只读。
- ProfileHome 加 `hideHeader`，Me 内联时去重头；CheckinCard / 换身份保留。
- 零 VIP/课程/真钱；未改 protocol.ts / Worker / DO schema。

## 阶段 23：我的页/他人主页统一 Tab 改版（档案 / 动态 / 成就）（已完成）

架构决策：一个页面（同一组件 ProfileHome 两种形态），不分设两个页面——
三处调用（MePage 内联 / App overlay / Chat 查看主页）只差 self 专属区块
与 other 底部操作条，同构渲染。Chat.tsx 调用处零改动自动获得 tab。

- [x] `src/shared/achievements.ts`：`UserStats` 公开数字类型 +
      `deriveMilestones(stats)` 推导式里程碑（阈值表：连续打卡 7/30、
      累计 30/100、粉丝 10/50、收礼 1/10、收招呼 10）——诚实推导，
      零新存储不记达成时间戳
- [x] 目录 DO：新键 `cdays:{visitorId}`（checkin() 每日成功领取 +1，
      每日一次天然去重；deleteMe 追删隐私闭环）；新路由
      `GET /user-stats` 返回纯数字 `{balance, checkinStreak, checkinDays,
      greets, fans, gifts}`（公开安全，无列表无流水；streak 断签归零
      语义沿用 walletState）
- [x] Worker：`GET /api/user/{uuid}/stats`（UUID 正则校验；路径形状像
      stats 但 UUID 非法显式 400，不落 SPA 兜底回 HTML）
- [x] `FeedCard.tsx` 从 FeedPage 抽出（posts 行组件，FeedPage 改引用）；
      ProfileHome 动态 tab 复用
- [x] `ProfileHome.tsx` Tab 化：头部之下 `.profile-tabs` 三 tab——档案
      （照片墙/skills/goals/资料字段/self 访客名单）/ 动态（带数量徽标，
      fetchFeed 按 userId 过滤）/ 成就。成就 self 形态：打卡区（连续 +
      累计，点击经 `onOpenCheckin` 回调打开 MePage 已有 CheckinCard
      弹层，本组件不自管弹层）、里程碑徽章、计数卡（星币/粉丝/招呼/
      礼物）、奖励流水（fetchWallet history，reason 本地化 + 时间）、
      收到的礼物列表（gift-row 移入成就 tab）；other 形态：仅数字网格
      （fetchUserStats），无打卡无里程碑无列表。`showActions` 与
      embedded 解耦只看 `!isSelf`；成就数据首次进 tab 才懒加载
- [x] `MePage.tsx`：删动态入口行（me-feed-row）与 myPosts 自算，动态
      数量由 ProfileHome 动态 tab 徽标承担；两统计卡下即 ProfileHome
      三 tab；传 `onOpenCheckin`
- [x] i18n 27 键 ×5（tab 标签/成就区标题/计数标签/9 个里程碑名/6 个
      流水 reason）；隐私说明 ×5 补「他人可查看你的公开数字」一句；
      CSS `.profile-tabs`/`.profile-tab(-count)`/`.ach-*` 落 me-* 区块；
      sw.js v12 → v13；protocol.ts 未动、Chat.tsx 未动
- [x] 验证：npm run build（tsc strict 两份 tsconfig + vite）通过；
      wrangler dev（:8790）Python 冒烟全过——非法 UUID 400、无档案
      全零、打卡后 balance/streak/cdays 变化、重复打卡 409 且 cdays
      不重复、关注/送礼/打招呼后 fans/gifts/greets 计数正确、取关
      归零、me-delete 后全零隐私闭环。前端三 tab 手测待浏览器回归。

## 阶段 24：照片墙描述 + 查看器 + 注销账户收敛（已完成 2026-12-01）

- [x] 照片描述（caption）：`GlobalPhoto.caption?`（≤60 字，
      `MAX_PHOTO_CAPTION_CHARS`）；目录 DO `savePhoto` 支持「只改描述」
      （body 不带 image = 描述更新，槽必须已存在，绝不凭空造照片；
      caption 经 cleanField 清洗裁切）；`getUserPhotos` 返回整对象
      （含 caption），缺槽 null
- [x] 主页照片墙查看态（ProfileHome）：档案 tab 照片格可点，打开全屏
      查看器（黑底 fixed 层 z-90）——左上角返回、左右 ‹ › 循环切换、
      底部一行文字描述；多张才出切换按钮
- [x] 设置照片墙编辑态（Settings）：已传几张摆几格（每格 = 删除 × +
      描述框，失焦即存），末尾只补一个「+」空槽（指向第一个空位），
      传满 6 张不再出现空槽
- [x] 注销账户收敛：编辑面板去掉「换个身份」；`Settings` 新 prop
      `allowDeleteAccount`（缺省 false），全局只有「我的 → 设置」
      （App tab-shell 实例）为真；聊天页顶栏设置面板无注销入口；
      点击弹独立二次确认弹窗（取消 / 确认注销），确认才执行
      onResetIdentity（现有链路：删全局档案 → 换访客 id → 回 splash）
- [x] i18n：changeIdentity ×5 改「注销账户/Delete account/…」；
      新增 photoCaptionPlaceholder / photoPrev / photoNext ×5；
      CSS 追加 `.photo-slot` / `.photo-caption-input` / `.photo-cell--view`
      / `.photo-viewer*` / `.overlay--confirm` / `.confirm-*`
- [x] 验证：npm run build 通过；Python 冒烟全过——上传带描述、只改
      描述、空槽改描述 400、超 60 字裁切、HTML 清洗、删槽、deleteMe
      全清。


## 阶段 25：搭子页 = 全站用户列表 + 全站顶部走马灯推送（已完成 2026-12-01）

- [x] 目录 DO `GET /discover`：`storage.list` user: 前缀全量 → displayName
      非空（清洗兜底「无名氏」保证非空）→ updatedAt 降序 → limit（默认/
      cap 200）；脱敏 DiscoverUser——绝不回传头像 dataURL（仅预设色带
      avatar），bio 裁 120 字快照
- [x] 共享类型 `DiscoverUser` / `DiscoverResponse`（src/shared/types.ts）；
      Worker `GET /api/discover` 公开只读转发；api.ts `fetchDiscover()`
- [x] `DiscoverPage.tsx`（♡ tab 新内容）：顶部标题 + 筛选区（性别/
      国家 COUNTRY_CODES×regionName/年龄段五档）+ 精确搜索（昵称或
      visitorId 全等）+ 用户列表（过滤自己）；行 = 56px 头像 + 左下国旗
      角标 + 昵称 + 性别符号（♂蓝/♀粉，other/private/缺省不显示）+
      两行截断 bio + 「打招呼」直发（默认问候语 greetDefaultText，5✦，
      不弹输入框；行内提示 greetSent/余额不足/filtered；成功本地置灰）；
      行其余部位开 profileTarget overlay。BuddiesPage.tsx 组件保留无入口
- [x] `PushTicker.tsx`：全站顶部走马灯浮层——自轮询 inbox 30s，首拉只
      记基线（localStorage，不回放历史），新条目逐条入队，CSS
      ticker-rtl 8s linear 单次滚过即消失（onAnimationEnd 出队 + 8.5s
      兜底）；z-60 盖弹层(50)低于照片查看器(90)，pointer-events none；
      App tab-shell 与房间分支各挂一次（Landing 不挂），Chat.tsx 零改动；
      InboxPanel `entryText` export 复用
- [x] i18n 16 键 ×5（discoverTitle/filter×4/ageRange×5/searchPlaceholder/
      discoverEmpty/discoverLoadFailed/greetDefaultText/discoverGreetHint）；
      CSS 追加 `.discover-*`/`.gender-sym--male|female`/`.push-ticker`/
      `ticker-rtl`；sw.js v15 → v16
- [x] 打磨（审阅反馈）：全局裸 select 统一圆角/尺寸基线（radius-m，
      之前裸下拉无任何规则罩住呈系统直角）；筛选区间距放宽；国旗角标改
      圆形白描边小圆徽并贴近头像；设过上传头像的行 = 头像虚化铺底 +
      渐变压暗 + 文字翻白（与主页 hero 同语言）；打招呼按钮改 👋 圆形
      图标按钮（aria-label 保留文案）
- [x] 补丁（审阅反馈）：上传头像用户在列表不显示头像——/discover 脱敏
      从不回 dataURL（设计如此）。新增 `DiscoverUser.hasAvatar` 标记 +
      公开路由 GET /api/user/{uuid}/avatar（目录 DO /avatar 出 dataURL，
      Worker 解包成真图片响应 + content-type + cache-control 120s），
      列表行 <img loading="lazy"> 按视口懒加载、虚化背景同 URL 复用
      浏览器缓存；列表 JSON 保持轻（不嵌 200 张图）。国旗角标改 Android
      centerCrop 式：emoji 字号放大到旗面高度 ≥ 圆径（短边撑满不漏白），
      长边溢出居中裁剪。avatar 路由冒烟：非法/无头像 404 不落 SPA HTML，
      预设色仍直接随列表带 avatar 字段；dataURL 解包路径待部署后线上验
- [x] 验证：npm run build 通过；:8790 Python 冒烟——3 个不同
      gender/age/country 档案按 updatedAt 降序出现在 /api/discover、
      无 dataURL、bio 裁 120、limit=1/99999 生效且 cap 200、空昵称不出现
      （清洗兜底「无名氏」故列表无空名条目）、0 余额 greet 409
      insufficient_balance 回归通过。浏览器手测（筛选/搜索/走马灯滚入）
      待审阅回归。

## 阶段 26：真实用户反馈三连（已完成 2026-12-03，待审阅）

- [x] 动态列表首屏可见：ProfileHome 动态 tab 原来按全站最新 50 条窗口过滤
      自己的帖子（没发过帖的人窗口里没有 → 列表永远空，发过一条才「出现」）。
      新增目录 DO `/user-posts`（POST_PREFIX 全量倒序扫，按 userId 过滤取 30）
      + Worker 路由 GET /api/user/{uuid}/posts（非法 UUID 显式 400，防落 SPA
      HTML）+ api.ts fetchUserPosts()；ProfileHome 动态 tab 改直查作者。
      FeedPage 首屏加载态（posts===null 显示「动态加载中…」，不再空白）
- [x] 他人主页展示国籍：profile-head-chips 在性别符号后加国旗 chip
      （regionName，与我的页同款）
- [x] 房间 tab 创建房间入口改通栏主按钮（.link.create-link，var(--btn-grad)
      渐变、白字、10px 20px），建房费 10✦ 说明改白底描边 chip
- [x] sw.js v67；build 通过，deploy:test 完成

## 阶段 27：PC 响应式适配（已完成 2026-12-03，待审阅）

- [x] 方案：响应式（用户选定），手机样式零改动，桌面断点叠加：
      ≥900px——底部 TabBar 变左侧 200px 竖导航栏（按钮横排、active 粉纱底），
      .tab-shell padding-left 让位、主内容 640px 居中；聊天页 margin-left
      200px + 放宽到 720px；主页弹层（他人主页/我的）收成居中 640px 圆角
      卡片，底部操作条/返回钮跟着卡宽约束
- [x] ≥1200px——房间页右侧常驻在房成员列表 .chat-side（默认 display:none，
      复用 mention-row 行样式：头像+名字+AI 徽章，点人进主页），聊天主栏在
      左导航与成员栏之间铺开（margin-left 200px / margin-right 260px）
- [x] Chat.tsx 加 <aside className="chat-side">（occupants 复用，occupantCount
      空值兜底 occupants.length）；sw.js v68
- [x] 二版（用户审阅反馈「侧栏太小，参考 kayoujia.net」）：扒参考站 CSS 对齐
      桌面骨架——侧栏 232px 全高深色底（#221e29，ink 微紫同族）+ 奶白字，
      TabBar 加桌面品牌位 .tabbar-brand（serif 加宽字距），导航项横排
      图标18px+文字、hover 白 7%/选中白 12% 底；内容改左侧对齐
      （margin-left 232px + max-width 760px，不再居中）；主页弹层桌面从
      侧栏右侧展开（left:232px），返回钮/底部操作条按卡宽约束；sw.js v69
- [x] 三版（用户纠偏：只参考 kayoujia 布局、不参考配色——「咱们原先颜色
      风格很好」）：侧栏改回浅色底 --bg-elevated + 右描边，品牌名/导航项
      用回原色板（ink/muted，hover --bg 底，选中 --accent-soft 底 +
      --accent 字）；sw.js v70
- [x] 四版（用户反馈「item 大小不对/字体过小/都挤在上部，PC 要明亮大方」）：
      侧栏 232→248px、品牌 24px 底距拉开、导航项 16px 字 + 22px 图标 +
      12px 16px 内距 + gap 6px；内容区 760→880px、左右留白 48px、h1 36px、
      subtitle 17px、正文基准 16px；profile-home/chat/成员栏偏移同步 248px；
      sw.js v72
- [x] 五版（用户反馈「tab 文字太小放大 2 倍含图标；右侧内容小字太多」）：
      侧栏 248→380px，导航项 16→32px 字、22→44px 图标、品牌 36px、内距
      20px 24px；内容区整体 zoom 1.3（14-16px 密排连排版宽度一起放大，
      max-width 写 660px 实际约 858px，欢迎句等小字肉眼可见变大）；偏移
      同步 380px；sw.js v73
- [x] 六版（用户评 24px 大字版「像老人机」，要求再参考 kayoujia）：撤 zoom、
      撤放大路线，尺寸完全对齐参考站原规格——侧栏 232px（padding 22px 14px）/
      品牌 20px / 导航项 14.5px 字 + 18px 图标 + 10px 12px 内距，内容区
      max-width 760px + 28px 留白不缩放；偏移同步 232px；sw.js v77
- [x] 七版（用户反馈：①被删的首页 h1 美术更好，给侧栏品牌用上；②语言
      切换器只在首页，PC 应放侧栏）：.tabbar-brand 应用原 .page-top h1
      的蓝→紫→粉 background-clip 渐变字；TabBar 加可选 onLanguageChange
      渲染 .tabbar-lang（LanguageSwitcher 钉侧栏底部 margin-top:auto +
      分割线，kayoujia side-foot 位），App 传入写回 profile；桌面隐藏
      首页 page-top-actions（仅首页在用，内容即语言切换器）；sw.js v79

## 阶段 28：房间过期连带删帖 + 系统通知（2026-12-03）

- [x] 房间类型动态随房删除：目录 DO purgeExpired 真删了房间时调
      removePostsOf(slug)——扫 POST_PREFIX 帖子，roomRef.slug 命中过期房
      的删帖键 + 译文缓存键（同 feed-delete 清理路径），每帖给作者
      writeInboxEntry 落 kind "post_removed"（name=房间标题快照）；只在
      有房过期时才扫帖，常态零开销。注意闭房前 5 分钟的 closing 提醒照旧
- [x] InboxEntry kind 联合加 "post_removed"（shared/types.ts，注明
      纯系统通知无 fromId/slug）；MessagesPage rowAction 默认分支无
      fromId 即不可点，行内展示 🗑️ 符号（entryIcon 新分支）+
      inboxPostRemoved 文案
- [x] i18n inboxPostRemoved ×5（中/英/日/西/法，{room} 占位）；sw.js v86

## 阶段 29：社交动作统一 + 关注体系 + 礼物道具化（2026-12-03）

- [x] 简介行溢出修复：长简介把 flex 子项 dd 撑破容器宽度（整行灰底贴屏
      边）——`.profile-field dd { min-width: 0 }` 允许收缩换行
- [x] 动作统一为打招呼/关注/送礼三种：ProfileHome 撤房间语境「心动」按钮
      与 crush sheet（onCrush prop 删除，Chat 调用同步撤）；我的页撤
      「心动你」统计卡与 LikedYouPanel 弹层（liked_you 只剩历史兼容），
      关注/粉丝计数卡保留（点开 BuddiesPage 列表）；打招呼只在搭子页+
      他人主页，关注只在他人主页，送礼只在他人主页+聊天窗口 🎁（现状即满足）
- [x] 关注双方通知（产品拍板）：follow() 成功后被关注人收 follow_in
      「xx 关注了你」、关注人收 follow_out「你已关注 xx」；关注人名字
      用全局档案现值（无名氏兜底）
- [x] 粉丝感知 fan-out：新帖 follow_post（点击进作者主页）/ 开房
      follow_room（点击进房，system 私聊房跳过）/ 进房 follow_join
      （Room DO join 上报 /notify-fans，fanjoin: 键 1 小时去重防重连刷屏，
      AI 管理员不通知）；目录 DO fanOutToFollowers 用 state.waitUntil
      包裹不挡主路径，单粉丝限流满只丢该条
- [x] 关注黑名单：blk:{被关注人}:{粉丝} 键；follow() 命中拒 follow_blocked
      （403，客户端 errFollowBlocked 文案）；拉黑即解除对方对我的关注
      （fing/fer 双键齐删）；解除不恢复旧关注；入口=我的页粉丝列表行内
      「不允许关注/允许关注」切换（buddies fans 行带 blocked 标记）
- [x] 礼物道具化（守恒改版）：gift() 撤收礼自动到账（gift_recv 停用，
      仅历史流水兼容）——送礼扣 N✦、收礼人得实物道具；新 /gift-sell 按
      档把未卖礼物一次全卖、原价合计 credit（reason gift_sell，WalletReason
      新增），礼物键就地置 sold 不删（「我的礼物」历史保留）；成就 tab
      我的礼物行加「已卖出」小标 + 道具栏入口弹层（按档聚合未卖数量 +
      「卖出 +N✦」）；收礼通知改 inboxGiftItem 文案（报物品名+提示卖出）
- [x] 消息页新类型：follow_in/follow_out/follow_post 不可点→对方主页
      （fromId），follow_room/follow_join→进房（slug）；图标 👥/➕/📝/📣/📍；
      writeInboxEntry fromId/slug 白名单同步扩展；i18n ×5 全配齐；sw v87
