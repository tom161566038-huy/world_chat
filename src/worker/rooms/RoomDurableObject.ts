import type {
  ClientEvent,
  MatchRoomInvite,
  ProfilePayload,
  ProfileVisitEntry,
  RoomBackgroundPayload,
  ServerEvent,
} from "../../shared/protocol"
import { isRoomThemeId, type RoomThemeId } from "../../shared/roomThemes"
import { AI_ROOM_AI, AI_SENDER_PREFIX } from "../../shared/rooms"
import { OFFICIAL_ROOM_ADMIN, type RoomAdminWithPrompt } from "../../shared/roomAdmins"
import type { OccupancyUpdate } from "../../shared/roomDirectory"
import type {
  ChatMessage,
  LanguageCode,
  MessageTranslation,
  RoomMemberProfile,
} from "../../shared/types"
import { findSpam } from "./moderation"
import {
  createTranslateProvider,
  extractChatText,
  normalizeChatText,
  runChatModel,
  sameLanguage,
  type TranslateEnv,
} from "../translate/provider"
import type { TranslateProvider } from "../translate/types"

/** Room DO 的绑定：翻译环境变量 + 房间目录（在房人数上报，阶段 9）。 */
export interface RoomEnv extends TranslateEnv {
  ROOM_DIRECTORY: DurableObjectNamespace
}

interface Session {
  userId: string
  senderName: string
  /** 界面语言，译文按它定向投递。 */
  language: LanguageCode
  /**
   * 限流键（阶段 10）：与 userId 一致——稳定身份下 visitorId 即 userId，
   * 临时身份下是本连接的随机 id，限流窗口仍跨连接（重连、刷新）生效。
   */
  rateKey: string
  /**
   * 成员档案（游客身份阶段）：头像/国旗/资料卡数据源，随 join 与
   * profile_update 更新；清洗后的紧凑副本，不含任何 IP 信息。
   */
  profile?: RoomMemberProfile
}

/** 每个房间保留的近期消息条数。 */
const MAX_HISTORY = 100

/** 加入房间时异步补译的历史消息条数上限，避免一次性打爆翻译接口。 */
const MAX_BACKFILL = 20

/**
 * 发送频率限制（阶段 6）：每个用户滑动窗口 RATE_WINDOW_MS（10 秒）内
 * 最多成功发送 RATE_MAX（5）条，折合平均 0.5 条/秒，允许短促连发。
 * 正常聊天远低于这个频率；被拒绝的消息不入库、不广播、不翻译，
 * 只回一个 error 事件，所以刷屏耗不了房间和翻译接口的资源。
 * 阶段 10：窗口从 DO 内存挪到持久存储（键 `sendrate:{rateKey}`），
 * 重连、刷新、DO 重启都不会清零；只保留窗口内的时间戳，过期即删。
 */
const RATE_MAX = 5
const RATE_WINDOW_MS = 10_000

/**
 * 举报频率限制（阶段 10）：每个用户每房间 REPORT_RATE_WINDOW_MS（60 秒）
 * 内最多 REPORT_RATE_MAX（3）次，防止失败重试或恶意刷举报把存储写满。
 */
const REPORT_RATE_MAX = 3
const REPORT_RATE_WINDOW_MS = 60_000

/** 发送限流窗口存储键前缀：值为窗口内的时间戳数组。 */
const SEND_RATE_PREFIX = "sendrate:"

/** 举报限流窗口存储键前缀。 */
const REPORT_RATE_PREFIX = "reportrate:"

/** 消息长度上限，与前端输入框 maxLength 一致；超过直接拒绝而不是悄悄截断。 */
const MAX_TEXT_LENGTH = 500

/** 举报理由长度上限。 */
const MAX_REASON_LENGTH = 200

/** 每个房间保留的举报记录条数上限，防止存储被无限制写爆。 */
const MAX_REPORTS = 500

/** 举报存储键前缀：`report:{时间戳左补零}:{记录id}`，字典序即时间序。 */
const REPORT_PREFIX = "report:"

/** 举报记录。管理员侧查看方式见 saveReport 的注释。 */
export interface ReportRecord {
  id: string
  /** 房间号（DO 以房间号命名，冗余存一份便于脱离 DO 上下文排查）。 */
  roomId: string
  /** 被举报的消息 id（举报用户时为空）。 */
  messageId?: string
  /** 被举报的用户 id（举报消息时如有则带上）。 */
  reportedUserId?: string
  /** 举报理由，已限长。 */
  reason: string
  /** 举报人信息，供管理员跟进。 */
  reporterId: string
  reporterName: string
  createdAt: number
}

/** 存储键前缀，序号左补零保证字典序即时间序。 */
const MSG_PREFIX = "msg:"

/**
 * 稳定访客 id 的合法格式（阶段 11）：标准 UUID（crypto.randomUUID 生成）。
 * 过长或任意字符串不接受，避免把脏数据写进消息归属。
 */
const VISITOR_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** 翻译缓存键前缀：`tr:{messageId}:{targetLang}`，同一组合只调用一次接口。 */
const TR_PREFIX = "tr:"

/** 消息 + 它的房间内序号（阶段 11 补拉游标用）。 */
interface MessageWithSeq {
  message: ChatMessage
  seq: number
}

/**
 * 成员档案存储（游客身份阶段）：键 `profile:{userId}`，值带 updatedAt
 * 供滚动清理排序。头像 dataURL 上限约 100KB（base64 后 14 万字符），
 * 与客户端压缩目标一致，防止免费层存储被灌爆。
 */
const PROFILE_PREFIX = "profile:"
const MAX_PROFILES = 100
const MAX_AVATAR_CHARS = 140_000

interface StoredProfile extends RoomMemberProfile {
  updatedAt: number
}

/** 档案字段的合理长度上限（显示名单独走现有的 20 字规则）。 */
const MAX_PROFILE_FIELD = {
  gender: 16,
  job: 40,
  hobbies: 80,
  bio: 200,
} as const

/** 服务端清洗 join / profile_update 带来的档案：长度、格式、取值全不信任客户端。 */
function sanitizeProfile(
  payload: ProfilePayload | undefined,
  userId: string,
): RoomMemberProfile {
  const displayName = (payload?.displayName ?? "").trim().slice(0, 20)
  const profile: RoomMemberProfile = {
    userId,
    displayName: displayName || "无名氏",
  }
  const cc = (payload?.countryCode ?? "").trim().toUpperCase()
  if (/^[A-Z]{2}$/.test(cc) && cc !== "XX" && cc !== "T1") profile.countryCode = cc
  const avatar = payload?.avatar ?? ""
  if (
    (avatar.startsWith("data:image/") || /^#[0-9a-f]{6}$/i.test(avatar)) &&
    avatar.length <= MAX_AVATAR_CHARS
  ) {
    profile.avatar = avatar
  }
  const gender = (payload?.gender ?? "").trim().toLowerCase()
  if (gender === "male" || gender === "female" || gender === "other" || gender === "private") {
    profile.gender = gender
  }
  const age = payload?.age
  if (typeof age === "number" && Number.isInteger(age) && age >= 13 && age <= 120) {
    profile.age = age
  }
  for (const key of ["job", "hobbies", "bio"] as const) {
    const value = (payload?.[key] ?? "")
      .trim()
      .replace(/<[^>]*>/g, "")
      .replace(/[<>]/g, "")
      .slice(0, MAX_PROFILE_FIELD[key])
    if (value) profile[key] = value
  }
  return profile
}

/** 自建房间元数据键：{ closesAt }。内置房间不写这个键、不设 Alarm。 */
const META_KEY = "room:meta"

/**
 * 房间背景键（阶段 16）：{ theme?, image? }。theme = 内置 SVG 场景 id，
 * image = 房主上传、经 Worker 预检与这里 sanitize 的压缩 dataURL。
 * 房间关闭销毁时随 wipeRoomContent 一并删除（上传图的隐私承诺）。
 */
const BG_KEY = "bg"

/** 上传图片 dataURL 的长度上限（≈220KB 二进制 base64 后），与前端压缩目标对齐。 */
const MAX_BG_CHARS = 300_000

/** dataURL 严格形状：只收 webp/jpeg/png 的纯 base64，杜绝拿它塞任意载荷。 */
const BG_IMAGE_PATTERN = /^data:image\/(?:webp|jpeg|png);base64,[A-Za-z0-9+/=]+$/

/** 背景修改限流（阶段 16）：每房间 60 秒内最多 6 次（换主题/上传/删除都算）。 */
const BG_RATE_MAX = 6
const BG_RATE_WINDOW_MS = 60_000
const BG_RATE_PREFIX = "bgrate:"

/**
 * 进房感知去重（2026-12-03 粉丝感知）：`fanjoin:{userId}` 存上次通知时刻，
 * 同一人同房间 1 小时内只通知粉丝一次——刷新页面/断线重连的 join 不再刷屏。
 */
const FAN_JOIN_DEDUPE_MS = 60 * 60 * 1000
const FAN_JOIN_PREFIX = "fanjoin:"

/** 每房间 AI 回复节流窗口：窗口内最多 1 条（键 `airate:`，复用 loadWindow）。 */
const AI_RATE_WINDOW_MS = 15_000
const AI_RATE_PREFIX = "airate:"

/** 拼进 AI 上下文的近期消息条数。 */
const AI_MAX_HISTORY = 10

/**
 * 官方房间 AI 管理员（2026-12-02）：非 AI 场景房的官方话题房各配一名
 * 官方 AI 管理员（人设见 ./adminRoom），真人消息触发拟真回复——延迟
 * 2.5~8 秒开口（模拟打字），问句必答、其余 45% 概率接话，冷却 30 秒
 * 最多 1 条，RoomDO 本地日帽 40 条/房（Neurons 免费额度兜底，与
 * vibeq/modg 同思路的额度隔离）。
 */
const ADMIN_RATE_WINDOW_MS = 30_000
const ADMIN_RATE_PREFIX = "adminrate:"
const ADMIN_DAY_PREFIX = "adminday:"
const ADMIN_DAILY_MAX = 40
const ADMIN_MAX_HISTORY = 12
const ADMIN_REPLY_DELAY_MIN_MS = 2_500
const ADMIN_REPLY_DELAY_MAX_MS = 8_000
const ADMIN_REPLY_PROBABILITY = 0.45
/** 管理员温度/输出档：比场景房伙伴更散一点、更长一点（上限仍 500 截断）。 */
const ADMIN_TEMPERATURE = 0.9
const ADMIN_MAX_TOKENS = 120
/** 管理员档案缓存键：从目录 DO 拉到的头像 dataURL 拼好资料后存本房，只拉一次。 */
const ADMIN_PROFILE_PREFIX = "adminprof:"

/** 礼物档位 → 物品名（与客户端 giftItems.ts 三档一致，致谢 prompt 用）。 */
const GIFT_ITEM_NAMES: Record<number, string> = {
  5: "🌹小花",
  20: "🍫巧克力",
  100: "🚗小汽车",
}

/** 界面语言 → 英文名（致谢 prompt 指定回复语言用）。 */
const LANGUAGE_NAMES: Record<string, string> = {
  zh: "Chinese",
  en: "English",
  ja: "Japanese",
  es: "Spanish",
  fr: "French",
  ko: "Korean",
  it: "Italian",
}
/** 待开口标记键：alarm 到点后读它决定开口（值 { personaId }），用完即删。 */
const ADMIN_PENDING_KEY = "adminpending"

/**
 * 主页访客足迹（阶段 17）：键 `visit:{targetId}:{时间戳左补零}:{id}`，
 * 字典序即时间序，倒序取即最新。viewer 信息存访问当时的快照。
 * 只记真实访问：同一访客对同一目标 VISIT_DEDUPE_MS 内不重复记；
 * 每个目标滚动保留 MAX_VISITS 条；房间关闭随 wipeRoomContent 一并销毁。
 */
const VISIT_PREFIX = "visit:"
const MAX_VISITS = 50
const VISIT_DEDUPE_MS = 10 * 60_000

/** 访客上报限流：每人每分钟最多 20 次（资料卡误触也扛得住）。 */
const VISIT_RATE_MAX = 20
const VISIT_RATE_WINDOW_MS = 60_000
const VISIT_RATE_PREFIX = "visrate:"

/**
 * 心动记录（阶段 17）：键 `like:{fromId}:{toId}` 值为时间戳。
 * 相互命中 = 正反两个键都在；单向绝不通知对方。
 * 房间关闭随 wipeRoomContent 一并销毁。
 */
const LIKE_PREFIX = "like:"

/** 心动限流：每人每分钟最多 10 次。 */
const LIKE_RATE_MAX = 10
const LIKE_RATE_WINDOW_MS = 60_000
const LIKE_RATE_PREFIX = "likerate:"

/**
 * 房间内送礼（2026-12-01）：客户端 WS 上报 { targetId, amount }，Room DO
 * 校验后调目录 DO /gift 真实扣款（余额不足拒），成功才广播 room_gift
 * 横幅给全房——付款与广播在服务端闭环，客户端无法伪造横幅。
 * 金额档位与目录 DO 的 GIFT_AMOUNTS 一致。
 */
const GIFT_AMOUNTS: readonly number[] = [5, 10, 20, 50, 100, 200, 500]
/** 房间送礼限流：每人每分钟最多 6 次（余额/收件箱限流在目录 DO 还有两道）。 */
const GIFT_RATE_MAX = 6
const GIFT_RATE_WINDOW_MS = 60_000
const GIFT_RATE_PREFIX = "giftrate:"

/**
 * 相互心动的私聊房记录：键 `match:{idA}:{idB}`（两个 userId 字典序，
 * 小者在前），值带房名与双方昵称快照——重复心动时直接回现成的房，
 * 不重复建。房间本身在目录 DO，24 小时自动关闭销毁。
 */
const MATCH_PREFIX = "match:"

interface MatchRecord {
  slug: string
  /** 两个 userId，字典序小者在前（与键一致）。 */
  aId: string
  bId: string
  aName: string
  bName: string
  at: number
}

/** 私聊房开放时长：24 小时（目录预设的最长档），到期走「关闭即销毁」。 */
const MATCH_ROOM_DURATION_MINUTES = 1440

/** 目录 DO 内部创建私聊房用的固定 creatorId（私密房不进列表，无人可冒充）。 */
const MATCH_SYSTEM_CREATOR = "matchmaking"

/**
 * 错过 match 事件的补偿（阶段 17）：配对时对方不在线，邀请暂存
 * `pendingmatch:{userId}`，下次 join 随 joined 下发一次并清掉。
 */
const PENDING_MATCH_PREFIX = "pendingmatch:"

/** AI.run 竞速超时：AI binding 不吃 AbortSignal，沿用 provider 的竞速模式。 */
const AI_TIMEOUT_MS = 20_000
const AI_MAX_TOKENS = 400
const AI_TEMPERATURE = 0.8

/** 每房间每 UTC 日 AI 回复条数上限（键 `aiday:{date}:{slug}`），防 Neurons 额度打爆。 */
const AI_DAILY_MAX = 200
const AI_DAY_PREFIX = "aiday:"

/**
 * 单房间 Durable Object：管理 WebSocket 连接、广播并持久化近期消息。
 * DO 单线程串行处理请求，消息 id 和时间戳都在这里生成，
 * 因此所有客户端收到的广播顺序一致。
 *
 * 存储选型：用 Durable Object 自带的 SQLite 存储（new_sqlite_classes），
 * 不引入 D1。理由：消息天然按房间分区，DO 存储正好一房一份、免额外绑定，
 * 免费层额度足够；阶段 4 的翻译缓存也顺带放这里（按消息 + 目标语言），
 * 以后要做全站消息检索时再考虑 D1。
 *
 * 翻译不在广播热路径里：先立刻广播原文，fetch 翻译接口是纯 I/O，
 * 异步完成后只把译文发给需要该语言的连接。
 */
export class RoomDurableObject implements DurableObject {
  private sessions = new Map<WebSocket, Session>()
  private state: DurableObjectState
  private env: RoomEnv
  private provider: TranslateProvider
  /** 消息序号，惰性从存储恢复，避免 DO 重启后错乱。 */
  private seq: number | null = null
  /** 进行中的翻译请求去重：同一消息同一目标语言并发时只发一次接口调用。 */
  private inflight = new Map<string, Promise<MessageTranslation | null>>()
  /** 自建房间关闭时间（毫秒）；内置房间为 null。惰性从存储恢复。 */
  private closesAt: number | null = null
  private metaLoaded = false
  /** 到点关闭后置 true：拒绝 join/send，广播 room_closed。 */
  private closed = false

  constructor(state: DurableObjectState, env: RoomEnv) {
    this.state = state
    this.env = env
    // 阶段 12：每个 provider 的成功/失败在这里记账上报目录（主链条行为不变）
    this.provider = createTranslateProvider(env, (provider, ok, reason) =>
      this.recordTranslateResult(provider, ok, reason),
    )
  }

  async fetch(request: Request): Promise<Response> {
    // 元数据恢复放在 Upgrade 检查之前：Alarm 依赖它尽早设上
    //（Worker 每次转发 /ws 都会带上 closesAt，非 WebSocket 请求也幂等无害）
    await this.ensureRoomMeta(new URL(request.url))
    if (request.headers.get("Upgrade") !== "websocket") {
      // 阶段 10：只读举报导出，仅由 Worker 的管理入口（带密钥校验）转发过来
      if (new URL(request.url).pathname === "/reports" && request.method === "GET") {
        const entries = await this.state.storage.list<ReportRecord>({ prefix: REPORT_PREFIX })
        const reports = [...entries.values()]
        return Response.json({ room: this.state.id.name ?? this.state.id.toString(), reports })
      }
      // 阶段 16：房间背景写入，仅由 Worker 的鉴权路由（房主校验后）转发过来
      if (new URL(request.url).pathname === "/bg" && request.method === "POST") {
        return this.setBackground(request)
      }
      // 阶段 17 审阅修订：在房成员查询，Worker 换背景鉴权用（房主或任一
      // 在房成员都可改背景）。只认当前活跃会话，不落盘。
      if (new URL(request.url).pathname === "/has-member" && request.method === "POST") {
        let body: { userId?: string }
        try {
          body = JSON.parse(await request.text()) as typeof body
        } catch {
          return Response.json({ member: false }, { status: 400 })
        }
        const userId = (body.userId ?? "").trim()
        const member =
          !!userId && [...this.sessions.values()].some((s) => s.userId === userId)
        return Response.json({ member })
      }
      // 阶段 21：氛围摘要抽样——只回最近几条原文，仅 Worker 内部调用。
      if (new URL(request.url).pathname === "/vibe-sample" && request.method === "GET") {
        return this.vibeSample()
      }
      return new Response("Expected WebSocket", { status: 426 })
    }

    const pair = new WebSocketPair()
    const [client, server] = Object.values(pair)
    if (!client || !server) throw new Error("WebSocketPair 创建失败")
    this.attach(server)

    return new Response(null, { status: 101, webSocket: client })
  }

  /** Alarm 到点：内置房=官方管理员开口；自建房=广播关闭事件、断开所有连接、人数清零上报。 */
  async alarm(): Promise<void> {
    if (!this.metaLoaded) await this.ensureRoomMeta(null)
    // 内置房没有关闭时间，alarm 只可能是官方管理员的开口定时（2026-12-02）
    if (this.closesAt === null) {
      await this.adminReplyOnAlarm()
      return
    }
    this.closed = true
    this.broadcast({ type: "room_closed" })
    for (const socket of this.sessions.keys()) {
      try {
        socket.close(1000, "room closed")
      } catch {
        this.sessions.delete(socket)
      }
    }
    this.sessions.clear()
    this.notifyOccupancy()
    // 关闭即销毁内容（2026-11-26 拍板）：自建房间到期关闭时清空消息、
    // 译文、举报、成员档案与限流窗口，只留 room:meta 让 DO 重启后仍能
    // 认出「已关闭」。内置房间没有 closesAt，不会走到这里。
    await this.wipeRoomContent()
  }

  /** 清空本房全部存储键，仅保留 META_KEY（关闭态自识别）。分批删，遵守单次键数上限。 */
  private async wipeRoomContent(): Promise<void> {
    const keys = [...(await this.state.storage.list()).keys()].filter(
      (key) => key !== META_KEY,
    )
    for (let i = 0; i < keys.length; i += 128) {
      await this.state.storage.delete(keys.slice(i, i + 128))
    }
  }

  /**
   * 首次连接时恢复/写入房间元数据。Worker 转发自建房间的 /ws 时会带上
   * closesAt 参数；存进存储后 DO 重启也能重新设上 Alarm（Alarm 本身持久，
   * 这里幂等重设一次作保险）。已过关闭时间则直接进入关闭态。
   */
  private async ensureRoomMeta(url: URL | null): Promise<void> {
    if (this.metaLoaded) return
    this.metaLoaded = true
    const param = url ? Number(url.searchParams.get("closesAt") ?? "") : Number.NaN
    if (Number.isFinite(param) && param > 0) {
      await this.state.storage.put(META_KEY, { closesAt: param })
    }
    this.closesAt = (await this.state.storage.get<{ closesAt: number }>(META_KEY))?.closesAt ?? null
    if (this.closesAt !== null) {
      if (Date.now() >= this.closesAt) {
        this.closed = true
        // 已过关闭时间（例如 DO 休眠期间到点、Alarm 已消费过）：确保内容已销毁
        await this.wipeRoomContent()
      } else {
        await this.state.storage.setAlarm(this.closesAt)
      }
    }
    // 主题种子（阶段 16）：Worker 转发 /ws 前会清掉客户端伪造的 theme 参数、
    // 只按目录记录回填；这里再验一次白名单，且只在从未写过 bg 键时播种
    //（房主后续的换主题/清背景直接改 bg 键，种子不再插手）。
    const themeParam = url ? url.searchParams.get("theme") : null
    if (!this.closed && isRoomThemeId(themeParam) && (await this.state.storage.get(BG_KEY)) === undefined) {
      await this.state.storage.put(BG_KEY, { theme: themeParam })
    }
  }

  /**
   * 房间背景写入（阶段 16）：body { theme?, image? }，字段出现才改、
   * null/缺省 = 清除。调用前 Worker 已完成房主鉴权与长度预检；
   * 这里再做形状 sanitize + 每房限流，然后落键并广播给房内所有人。
   */
  private async setBackground(request: Request): Promise<Response> {
    if (this.closed) return Response.json({ error: "closed" }, { status: 410 })
    let body: { theme?: string | null; image?: string | null }
    try {
      body = JSON.parse(await request.text()) as typeof body
    } catch {
      return Response.json({ error: "bad_request" }, { status: 400 })
    }

    // sanitize 先行：非法载荷直接拒绝，不占限流窗口也不落盘
    let theme: RoomThemeId | undefined
    let themeTouched = false
    if ("theme" in body) {
      themeTouched = true
      if (body.theme != null) {
        if (!isRoomThemeId(body.theme)) return Response.json({ error: "invalid_theme" }, { status: 400 })
        theme = body.theme
      }
    }
    let image: string | undefined
    let imageTouched = false
    if ("image" in body) {
      imageTouched = true
      if (body.image != null && body.image !== "") {
        if (body.image.length > MAX_BG_CHARS || !BG_IMAGE_PATTERN.test(body.image)) {
          return Response.json({ error: "bg_invalid" }, { status: 400 })
        }
        image = body.image
      }
    }
    if (!themeTouched && !imageTouched) return Response.json({ error: "bad_request" }, { status: 400 })

    // 每房限流：换主题/上传/删除共用一个窗口，防止刷写存储与广播
    const now = Date.now()
    const rateKey = BG_RATE_PREFIX + "room"
    const window = await this.loadWindow(rateKey, now, BG_RATE_WINDOW_MS)
    if (window.length >= BG_RATE_MAX) return Response.json({ error: "rate_limited" }, { status: 429 })
    await this.state.storage.put(rateKey, [...window, now])

    const current = (await this.state.storage.get<RoomBackgroundPayload>(BG_KEY)) ?? {}
    const next: RoomBackgroundPayload = { ...current }
    if (themeTouched) {
      if (theme) next.theme = theme
      else delete next.theme
    }
    if (imageTouched) {
      if (image) next.image = image
      else delete next.image
    }
    if (next.theme || next.image) await this.state.storage.put(BG_KEY, next)
    else await this.state.storage.delete(BG_KEY)

    if (themeTouched) this.broadcast({ type: "room_theme", theme: next.theme })
    if (imageTouched) this.broadcast({ type: "room_background", image: next.image ?? null })
    return new Response(null, { status: 204 })
  }

  private attach(server: WebSocket): void {
    server.accept()

    server.addEventListener("message", (event) => {
      const data = typeof event.data === "string" ? event.data : ""
      // waitUntil：生产运行时在消息事件返回后可能取消未受保护的 Promise，
      // 本地 wrangler dev 不会取消，所以这类问题只能在复现（阶段 7 线上修复）。
      this.state.waitUntil(this.handleEvent(server, data))
    })

    server.addEventListener("close", () => {
      const wasSession = this.sessions.delete(server)
      if (wasSession) {
        // 在房人数变化：通知房内剩余连接并上报目录
        this.broadcastPresence()
        this.notifyOccupancy()
      }
    })
  }

  private async handleEvent(socket: WebSocket, raw: string): Promise<void> {
    let event: ClientEvent
    try {
      event = JSON.parse(raw) as ClientEvent
    } catch {
      this.sendTo(socket, { type: "error", code: "bad_json", message: "消息格式错误" })
      return
    }

    switch (event.type) {
      case "join": {
        if (this.closed) {
          this.sendTo(socket, { type: "error", code: "room_closed", message: "房间已关闭" })
          socket.close()
          return
        }
        // 阶段 11：稳定访客身份。visitorId 校验合法即作为 userId——
        // 消息归属、presence、限流键统一，刷新/换标签页/短暂断线后仍是同一个人；
        // 非法或缺省时退回本连接临时随机 id（旧行为）。
        const visitorId = event.visitorId?.trim() ?? ""
        const userId = VISITOR_ID_PATTERN.test(visitorId) ? visitorId : crypto.randomUUID()
        // 游客身份阶段：join 可带档案（头像/国旗/资料），清洗后落一份到
        // 房间存储并广播；旧客户端不带也能加入（退回纯 senderName 行为）。
        const profile = event.profile ? sanitizeProfile(event.profile, userId) : undefined
        const session: Session = {
          userId,
          senderName: profile?.displayName ?? (event.displayName.trim().slice(0, 20) || "无名氏"),
          language: event.language,
          rateKey: userId,
          profile,
        }
        this.sessions.set(socket, session)
        // 房间背景（阶段 16）：只随 joined 单发——上传图是大 dataURL，
        // 不适合像主题那样每次变更都广播给所有人。
        const background = await this.state.storage.get<RoomBackgroundPayload>(BG_KEY)
        // 错过的相互心动（阶段 17）：不在线时配对的私聊房邀请补发一次
        const pendingMatch = await this.state.storage.get<MatchRoomInvite>(
          `${PENDING_MATCH_PREFIX}${session.userId}`,
        )
        this.sendTo(socket, {
          type: "joined",
          roomId: event.roomId,
          userId: session.userId,
          ...(background ? { background } : {}),
          ...(pendingMatch ? { pendingMatch } : {}),
        })
        if (pendingMatch) {
          await this.state.storage.delete(`${PENDING_MATCH_PREFIX}${session.userId}`)
        }
        // 加入后回放消息：带 lastSeq 游标 = 重连补拉断线期间错过的；
        // 不带 = 初次进入，回放最近 N 条历史。已缓存的译文一并带上。
        const lastSeq = Number.isFinite(event.lastSeq) ? event.lastSeq : undefined
        const messages =
          lastSeq !== undefined && lastSeq >= 0
            ? await this.messagesAfter(lastSeq, MAX_HISTORY)
            : await this.recentMessages(MAX_HISTORY)
        const items = await Promise.all(
          messages.map(async ({ message, seq }) => ({
            message,
            seq,
            translation: await this.cachedTranslation(message.id, session.language),
          })),
        )
        this.sendTo(socket, { type: "history", messages: items })
        // 档案批量回放：历史消息的发送者 + 当前在房的人，只发给这条连接，
        // 供历史消息显示头像/国旗与资料卡；查不到档案的发送者就没有（不阻塞）。
        await this.sendMemberProfiles(
          socket,
          new Set([...messages.map(({ message }) => message.senderId), ...[...this.sessions.values()].map((s) => s.userId)]),
        )
        // 历史里缺译文的不阻塞加入，异步补齐后单独推送（同语言的消息本来就不用翻）
        this.state.waitUntil(this.backfillHistory(socket, items, session.language))
        if (profile) {
          await this.saveProfile(profile)
          this.broadcast({ type: "member_profile", member: profile })
        }
        // 在房人数变化：广播 presence 并上报目录（阶段 9）
        this.broadcastPresence()
        this.notifyOccupancy()
        // 粉丝感知（2026-12-03）：进房 fan-out 给粉丝（目录 DO /notify-fans）。
        // 1 小时去重防重连刷屏；AI 管理员/临时 id 不通知。
        if (!profile?.isAi && VISITOR_ID_PATTERN.test(session.userId)) {
          const dedupeKey = `${FAN_JOIN_PREFIX}${session.userId}`
          const nowMs = Date.now()
          const last = (await this.state.storage.get<number>(dedupeKey)) ?? 0
          if (nowMs - last >= FAN_JOIN_DEDUPE_MS) {
            await this.state.storage.put(dedupeKey, nowMs)
            this.notifyFansJoined(session.userId, session.senderName)
          }
        }
        return
      }
      case "send": {
        const session = this.sessions.get(socket)
        if (!session) {
          this.sendTo(socket, { type: "error", code: "not_joined", message: "请先加入房间" })
          return
        }
        if (this.closed) {
          this.sendTo(socket, { type: "error", code: "room_closed", message: "房间已关闭" })
          return
        }
        const text = event.text.trim()
        if (!text) return

        // 阶段 6：长度限制（原长度先看，超长直接拒绝，不悄悄截断）
        if (event.text.length > MAX_TEXT_LENGTH) {
          this.sendTo(socket, {
            type: "error",
            code: "too_long",
            message: `消息超过 ${MAX_TEXT_LENGTH} 字，请删减后再发`,
          })
          return
        }

        // 阶段 6：基础文本过滤（重复刷屏 / 链接轰炸 / 垃圾关键词）
        const spamReason = findSpam(text)
        if (spamReason) {
          this.sendTo(socket, { type: "error", code: "filtered", message: spamReason })
          return
        }

        // 阶段 6/10：发送频率限制，超频拒绝（不入库、不广播）。
        // 窗口落在 DO 存储：重连/刷新/重启后未过期记录仍计入。
        const now = Date.now()
        const rateKey = SEND_RATE_PREFIX + session.rateKey
        const window = await this.loadWindow(rateKey, now, RATE_WINDOW_MS)
        if (window.length >= RATE_MAX) {
          this.sendTo(socket, {
            type: "error",
            code: "rate_limited",
            message: "发得太快啦，歇一歇再发",
          })
          return
        }
        await this.state.storage.put(rateKey, [...window, now])

        const seq = await this.nextSeq()
        const message: ChatMessage = {
          id: crypto.randomUUID(),
          roomId: event.roomId,
          senderId: session.userId,
          senderName: session.senderName,
          sourceLang: event.sourceLang,
          sourceText: text,
          createdAt: Date.now(),
        }
        await this.state.storage.put(this.msgKey(seq), message)
        await this.trimOldMessages()
        // 热路径：先广播原文（带 seq，客户端记游标用于重连补拉）；
        // 译文异步算好后只发给需要的人
        this.broadcast({ type: "message", message, seq })
        this.state.waitUntil(this.fanOutTranslations(message))
        // AI 场景房（阶段 15）：真人的消息触发 AI 伙伴异步回复。
        // 以 DO 自己的房间名查人设（不信任客户端 event.roomId）；
        // AI 消息以 ai: 前缀开头，不会再触发（防自激）。AI.run 是 IO
        // 等待，不吃 10ms CPU 预算，与 fanOutTranslations 同为 waitUntil。
        const aiRoomId = this.state.id.name ?? ""
        if (!message.senderId.startsWith(AI_SENDER_PREFIX) && AI_ROOM_AI.has(aiRoomId)) {
          this.state.waitUntil(this.maybeAiReply(aiRoomId))
        }
        // 官方房间 AI 管理员（2026-12-02）：真人消息触发拟真回复。管理员的
        // senderId 是官方 UUID（不带 ai: 前缀），但走内部路径发送、不经
        // send 分支，不会自激；这里再排除 AI 前缀双保险。
        const adminPersona = OFFICIAL_ROOM_ADMIN.get(aiRoomId)
        if (adminPersona && !message.senderId.startsWith(AI_SENDER_PREFIX)) {
          this.state.waitUntil(this.scheduleAdminReply(aiRoomId, adminPersona))
        }
        // @ 提及感知（2026-12-04）：被 @ 的人不在房时给他落收件箱通知
        this.state.waitUntil(this.notifyMentions(message))
        return
      }
      case "leave": {
        socket.close()
        return
      }
      case "visit": {
        // 主页访客足迹（阶段 17）：打开别人资料卡/主页时客户端上报。
        // 目标必须不是自己、不是 AI；限流后去重落盘并通知在线的目标。
        const session = this.sessions.get(socket)
        if (!session) {
          this.sendTo(socket, { type: "error", code: "not_joined", message: "请先加入房间" })
          return
        }
        if (this.closed) return
        const targetId = event.targetId.trim()
        if (!targetId || targetId === session.userId || targetId.startsWith(AI_SENDER_PREFIX)) {
          return
        }
        const now = Date.now()
        const rateKey = VISIT_RATE_PREFIX + session.userId
        const window = await this.loadWindow(rateKey, now, VISIT_RATE_WINDOW_MS)
        if (window.length >= VISIT_RATE_MAX) return
        await this.state.storage.put(rateKey, [...window, now])
        await this.recordVisit(targetId, session)
        return
      }
      case "get_visits": {
        // 自己的主页访客名单（阶段 17）：只发给请求者本人，最新在前。
        const session = this.sessions.get(socket)
        if (!session) {
          this.sendTo(socket, { type: "error", code: "not_joined", message: "请先加入房间" })
          return
        }
        const entries = await this.state.storage.list<ProfileVisitEntry>({
          prefix: `${VISIT_PREFIX}${session.userId}:`,
          reverse: true,
          limit: MAX_VISITS,
        })
        this.sendTo(socket, { type: "profile_visits", visits: [...entries.values()] })
        return
      }
      case "like": {
        // 心动（阶段 17）：单向只回执给心动的人，绝不通知对方；
        // 双向命中时创建/复用私密限时房，match 推给在线双方。
        const session = this.sessions.get(socket)
        if (!session) {
          this.sendTo(socket, { type: "error", code: "not_joined", message: "请先加入房间" })
          return
        }
        if (this.closed) {
          this.sendTo(socket, { type: "error", code: "room_closed", message: "房间已关闭" })
          return
        }
        const targetId = event.targetId.trim()
        if (!targetId || targetId === session.userId || targetId.startsWith(AI_SENDER_PREFIX)) {
          return
        }
        // 目标必须真实存在过：在房会话或留过档案（与资料卡数据源一致），
        // AI 档案带 isAi，不可心动。
        const targetLive = [...this.sessions.values()].find((s) => s.userId === targetId)
        const targetProfile =
          targetLive?.profile ??
          (await this.state.storage.get<StoredProfile>(PROFILE_PREFIX + targetId))
        if (!targetProfile || targetProfile.isAi) return

        const now = Date.now()
        const rateKey = LIKE_RATE_PREFIX + session.userId
        const window = await this.loadWindow(rateKey, now, LIKE_RATE_WINDOW_MS)
        if (window.length >= LIKE_RATE_MAX) {
          this.sendTo(socket, {
            type: "error",
            code: "rate_limited",
            message: "心动得太快啦，歇一歇再试",
          })
          return
        }
        await this.state.storage.put(rateKey, [...window, now])

        // 重复心动：不重记；已配对过则把现成的私聊房再发一次
        const existingLike = await this.state.storage.get<number>(
          `${LIKE_PREFIX}${session.userId}:${targetId}`,
        )
        if (existingLike !== undefined) {
          const existing = this.matchInvite(
            await this.state.storage.get<MatchRecord>(this.matchKey(session.userId, targetId)),
            session.userId,
          )
          if (existing) {
            this.sendTo(socket, { type: "liked", targetId, mutual: true, alreadyLiked: true, match: existing })
          } else {
            this.sendTo(socket, { type: "liked", targetId, mutual: false, alreadyLiked: true })
          }
          return
        }
        await this.state.storage.put(`${LIKE_PREFIX}${session.userId}:${targetId}`, now)

        // 对方也心动过我？
        const reverse = await this.state.storage.get<number>(
          `${LIKE_PREFIX}${targetId}:${session.userId}`,
        )
        if (reverse === undefined) {
          // 单向心动：给对方发一条「心动了你」提示。2026-12-01 起收件箱
          // 条目实名（产品负责人推翻阶段 17/18 的匿名承诺：名字/国旗/id
          // 快照落「心动你的人」列表，先免费全公开）；在线实时提示仍是
          // 不带名字的「有人心动了你」。重复心动在上方 alreadyLiked
          // 分支早退，不会反复打扰。
          this.notifyUser(targetId, { type: "liked_you" })
          this.notifyDirectoryInbox(targetId, {
            kind: "liked_you",
            fromId: session.userId,
            name: session.profile?.displayName ?? "",
            ...(session.profile?.countryCode ? { countryCode: session.profile.countryCode } : {}),
          })
          this.sendTo(socket, { type: "liked", targetId, mutual: false })
          return
        }
        // 相互心动：创建（或复用）私聊房，在线的双方实时收到，
        // 离线的一方落 pending，进房随 joined 补发
        const record = await this.ensureMatchRoom(session, targetProfile)
        if (!record) {
          this.sendTo(socket, { type: "liked", targetId, mutual: true, roomFailed: true })
          return
        }
        await this.deliverMatch(record)
        this.sendTo(socket, {
          type: "liked",
          targetId,
          mutual: true,
          match: this.matchInvite(record, session.userId),
        })
        return
      }
      case "gift": {
        // 房间内送礼（2026-12-01）：校验同房真人 + 档位 → 目录 DO 真实扣款
        // （余额不足拒）→ 成功才广播 room_gift 横幅。付款在目录 DO，
        // 广播在 Room DO，客户端无法只广播不付款。
        const session = this.sessions.get(socket)
        if (!session) {
          this.sendTo(socket, { type: "error", code: "not_joined", message: "请先加入房间" })
          return
        }
        if (this.closed) {
          this.sendTo(socket, { type: "error", code: "room_closed", message: "房间已关闭" })
          return
        }
        const targetId = event.targetId.trim()
        const amount = event.amount
        if (!targetId || targetId === session.userId || targetId.startsWith(AI_SENDER_PREFIX)) {
          return
        }
        if (typeof amount !== "number" || !GIFT_AMOUNTS.includes(amount)) {
          this.sendTo(socket, { type: "error", code: "bad_request", message: "礼物档位不合法" })
          return
        }
        // 目标必须真实存在且是真人（与心动同一数据源）；例外：本房的官方
        // AI 管理员可以收礼（2026-12-02 用户反馈——房里只有管理员时列表
        // 空得没法选人），其余 AI（ai: 前缀伙伴）仍然不收。
        const adminPersona = OFFICIAL_ROOM_ADMIN.get(this.state.id.name ?? "")
        const targetLive = [...this.sessions.values()].find((s) => s.userId === targetId)
        let targetProfile =
          targetLive?.profile ??
          (await this.state.storage.get<StoredProfile>(PROFILE_PREFIX + targetId))
        if (!targetProfile && adminPersona && targetId === adminPersona.userId) {
          targetProfile = await this.adminRoomProfile(adminPersona)
        }
        if (!targetProfile || (targetProfile.isAi && targetId !== adminPersona?.userId)) return

        const now = Date.now()
        const rateKey = GIFT_RATE_PREFIX + session.userId
        const window = await this.loadWindow(rateKey, now, GIFT_RATE_WINDOW_MS)
        if (window.length >= GIFT_RATE_MAX) {
          this.sendTo(socket, {
            type: "error",
            code: "rate_limited",
            message: "送得太快啦，歇一歇再试",
          })
          return
        }
        await this.state.storage.put(rateKey, [...window, now])

        // 目录 DO 扣款 + 落礼物记录 + 收件箱通知；失败把错误码透传给送礼人
        const stub = this.env.ROOM_DIRECTORY.get(this.env.ROOM_DIRECTORY.idFromName("directory"))
        try {
          const response = await stub.fetch("https://directory/gift", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              fromId: session.userId,
              toId: targetId,
              amount,
              fromName: session.profile?.displayName ?? "",
            }),
          })
          if (!response.ok) {
            const body = (await response.json().catch(() => null)) as { error?: string } | null
            this.sendTo(socket, {
              type: "error",
              code: body?.error ?? "gift_failed",
              message: "礼物没有送出去",
            })
            return
          }
        } catch (error) {
          console.error("[gift] 目录扣款失败", error)
          this.sendTo(socket, { type: "error", code: "gift_failed", message: "礼物没有送出去" })
          return
        }

        this.broadcast({
          type: "room_gift",
          fromId: session.userId,
          fromName: session.profile?.displayName ?? "无名氏",
          toId: targetId,
          toName: targetProfile.displayName,
          amount,
        })
        // 送给管理员的礼物：立刻生成一句由衷感谢（2026-12-02）。礼物本身
        // 已经真实入账（目录 DO credit + 收礼记录 + 收件箱通知），这里只
        // 负责让她开口。
        if (adminPersona && targetId === adminPersona.userId) {
          this.state.waitUntil(
            this.scheduleAdminThanks(
              adminPersona,
              session.profile?.displayName ?? session.senderName,
              amount,
              adminPersona.nativeLang as LanguageCode,
            ),
          )
        }
        return
      }
      case "profile_update": {
        // 游客身份阶段：会话中改资料。清洗、更新 session 与存储，
        // 广播 member_profile 让房里其他人尽快看到新昵称/国旗/头像/资料卡。
        const session = this.sessions.get(socket)
        if (!session) {
          this.sendTo(socket, { type: "error", code: "not_joined", message: "请先加入房间" })
          return
        }
        const profile = sanitizeProfile(event.profile, session.userId)
        session.profile = profile
        session.senderName = profile.displayName
        await this.saveProfile(profile)
        this.broadcast({ type: "member_profile", member: profile })
        return
      }
      case "report": {
        // 阶段 6：举报真正落盘。未加入房间不允许举报。
        const session = this.sessions.get(socket)
        if (!session) {
          this.sendTo(socket, { type: "error", code: "not_joined", message: "请先加入房间" })
          return
        }
        const messageId = event.messageId?.trim() || undefined
        const reportedUserId = event.userId?.trim() || undefined
        if (!messageId && !reportedUserId) {
          this.sendTo(socket, {
            type: "error",
            code: "bad_report",
            message: "要举报的消息或用户不能都为空",
          })
          return
        }
        // 阶段 10：举报本身限流，防止失败重试或恶意刷举报把存储写满。
        // 与发送窗口一样落存储，跨连接生效；被拒的举报不落盘。
        const reportRateKey = REPORT_RATE_PREFIX + session.rateKey
        const reportWindow = await this.loadWindow(reportRateKey, Date.now(), REPORT_RATE_WINDOW_MS)
        if (reportWindow.length >= REPORT_RATE_MAX) {
          this.sendTo(socket, {
            type: "error",
            code: "report_rate_limited",
            message: "举报得太频繁了，请稍后再试",
          })
          return
        }
        await this.state.storage.put(reportRateKey, [...reportWindow, Date.now()])
        const record: ReportRecord = {
          id: crypto.randomUUID(),
          roomId: this.state.id.name ?? this.state.id.toString(),
          messageId,
          reportedUserId,
          reason: event.reason.trim().slice(0, MAX_REASON_LENGTH),
          reporterId: session.userId,
          reporterName: session.senderName,
          createdAt: Date.now(),
        }
        await this.saveReport(record)
        this.sendTo(socket, { type: "reported", ok: true })
        return
      }
    }
  }

  /**
   * 成员档案落存储并滚动清理（游客身份阶段）：键 `profile:{userId}`，
   * 值带 updatedAt；超过 MAX_PROFILES 时删最旧的，控制头像占用的体积。
   */
  private async saveProfile(profile: RoomMemberProfile): Promise<void> {
    const stored: StoredProfile = { ...profile, updatedAt: Date.now() }
    await this.state.storage.put(PROFILE_PREFIX + profile.userId, stored)
    const entries = await this.state.storage.list<StoredProfile>({ prefix: PROFILE_PREFIX })
    if (entries.size <= MAX_PROFILES) return
    const sorted = [...entries.entries()].sort(
      (a, b) => (a[1]?.updatedAt ?? 0) - (b[1]?.updatedAt ?? 0),
    )
    const excess = sorted.slice(0, entries.size - MAX_PROFILES)
    await Promise.all(excess.map(([key]) => this.state.storage.delete(key)))
  }

  /** 批量取档案并只发给这条连接（join 后补齐历史消息发送者的头像/国旗）。 */
  private async sendMemberProfiles(socket: WebSocket, userIds: Set<string>): Promise<void> {
    const members: RoomMemberProfile[] = []
    // 优先用当前会话里的（最新），没有再查存储（历史发送者可能已离线）
    const fromSessions = new Map<string, RoomMemberProfile>()
    for (const session of this.sessions.values()) {
      if (session.profile) fromSessions.set(session.userId, session.profile)
    }
    for (const userId of userIds) {
      if (!userId) continue
      const live = fromSessions.get(userId)
      if (live) {
        members.push(live)
        continue
      }
      const stored = await this.state.storage.get<StoredProfile>(PROFILE_PREFIX + userId)
      if (stored) {
        const { updatedAt: _updatedAt, ...member } = stored
        members.push(member)
      }
    }
    if (members.length > 0) this.sendTo(socket, { type: "member_profiles", members })
  }

  /** 把消息翻译成房间里每种「与原语言不同」的界面语言，并定向投递译文。 */
  private async fanOutTranslations(message: ChatMessage): Promise<void> {
    const targetLangs = new Set<LanguageCode>()
    for (const session of this.sessions.values()) {
      if (!sameLanguage(session.language, message.sourceLang)) {
        targetLangs.add(session.language.toLowerCase())
      }
    }
    await Promise.all(
      [...targetLangs].map(async (targetLang) => {
        const translation = await this.getTranslation(message, targetLang)
        if (translation) {
          this.sendToLang(targetLang, { type: "translation", translation })
        } else {
          // 阶段 8：整条链失败时明说，前端显示「翻译暂时不可用」而不是只剩原文
          this.sendToLang(targetLang, {
            type: "translation_failed",
            messageId: message.id,
            targetLang,
          })
        }
      }),
    )
  }

  /** 给历史消息补译文：只补最近 MAX_BACKFILL 条，串行避免突发大量接口调用。 */
  private async backfillHistory(
    socket: WebSocket,
    items: Array<{ message: ChatMessage; translation?: MessageTranslation }>,
    targetLang: LanguageCode,
  ): Promise<void> {
    const lang = targetLang.toLowerCase()
    const missing = items
      .filter((item) => !item.translation && !sameLanguage(item.message.sourceLang, lang))
      .slice(-MAX_BACKFILL)
    for (const { message } of missing) {
      const translation = await this.getTranslation(message, lang)
      try {
        if (translation) {
          this.sendTo(socket, { type: "translation", translation })
        } else {
          this.sendTo(socket, {
            type: "translation_failed",
            messageId: message.id,
            targetLang: lang,
          })
        }
      } catch {
        return // 连接已断开，停止补译
      }
    }
  }

  /**
   * AI 场景房（阶段 15）：有人发言后让 AI 伙伴回一句。全程异步，任何失败
   * 只打日志（不携带消息原文），AI 沉默不影响房间主功能。
   *
   * 上下文：system 人设 + 最近 AI_MAX_HISTORY 条消息；用户消息带 `[名字]`
   * 前缀以便模型区分多个说话人，连续同角色的消息合并成一条。
   * 回复固定英语（人设末段要求），译文走现有翻译链给各用户母语。
   */
  private async maybeAiReply(roomId: string): Promise<void> {
    const ai = AI_ROOM_AI.get(roomId)
    if (!ai || this.closed) return
    if (!this.env.AI) return
    // 房里没人不回：AI 不对着空气说话，也省免费额度
    if (this.sessions.size === 0) return

    try {
      // 每房间 15 秒最多 1 条。窗口戳在生成前写入（乐观占坑），
      // 避免 DO 内两个并发回复竞速双发；失败代价只是窗口内沉默一次。
      const now = Date.now()
      const rateKey = AI_RATE_PREFIX + roomId
      const window = await this.loadWindow(rateKey, now, AI_RATE_WINDOW_MS)
      if (window.length >= 1) return
      await this.state.storage.put(rateKey, [...window, now])

      // 每房间每 UTC 日封顶，防止 Neurons 免费额度被打爆；顺手删前一日键
      const utcDay = (t: number) => new Date(t).toISOString().slice(0, 10)
      const dayKey = `${AI_DAY_PREFIX}${utcDay(now)}:${roomId}`
      const used = (await this.state.storage.get<number>(dayKey)) ?? 0
      if (used >= AI_DAILY_MAX) return
      await this.state.storage.delete(`${AI_DAY_PREFIX}${utcDay(now - 86_400_000)}:${roomId}`)

      // 拼上下文：历史按角色合并，用户消息带名字前缀
      const history = await this.recentMessages(AI_MAX_HISTORY)
      const context: Array<{ role: "user" | "assistant"; content: string }> = []
      for (const { message } of history) {
        const role: "user" | "assistant" = message.senderId.startsWith(AI_SENDER_PREFIX)
          ? "assistant"
          : "user"
        const content =
          role === "assistant"
            ? message.sourceText
            : `[${message.senderName}] ${message.sourceText}`
        const last = context[context.length - 1]
        if (last && last.role === role) last.content += `\n${content}`
        else context.push({ role, content })
      }
      // 没有任何用户消息（例如只剩 AI 自己的存量）就不开口
      if (!context.some((item) => item.role === "user")) return
      // 尾部必须是 user：全 assistant 收尾时丢弃，等下一条真人消息
      while (context.length > 0 && context[context.length - 1]?.role === "assistant") {
        context.pop()
      }
      if (context.length === 0) return

      // AI binding 不吃 AbortSignal；glm 超时/挂起自动切 llama 备用（runChatModel）
      const output = await runChatModel(
        this.env.AI,
        {
          messages: [{ role: "system", content: ai.systemPrompt }, ...context],
          temperature: AI_TEMPERATURE,
          max_tokens: AI_MAX_TOKENS,
        },
        AI_TIMEOUT_MS,
        "ai-room",
      )
      // 复用翻译链的响应解析与清洗（剥引号/代码块、识别拒答套话），超长截断
      const text = normalizeChatText(extractChatText(output)).slice(0, MAX_TEXT_LENGTH)
      if (!text) return
      // AI 的输出同样过垃圾过滤；closed 在生成后再查一次（等模型期间可能到点关闭）
      if (findSpam(text) || this.closed) return

      const seq = await this.nextSeq()
      const message: ChatMessage = {
        id: crypto.randomUUID(),
        roomId,
        senderId: AI_SENDER_PREFIX + roomId,
        senderName: ai.senderName,
        sourceLang: "en",
        sourceText: text,
        createdAt: Date.now(),
      }
      await this.state.storage.put(this.msgKey(seq), message)
      await this.trimOldMessages()
      // 日额计数只在真的发了消息后累加
      await this.state.storage.put(dayKey, used + 1)
      // AI 档案幂等写入（isAi 标记：前端显示徽章、隐藏举报）
      await this.saveProfile({ userId: message.senderId, displayName: ai.senderName, isAi: true })
      this.broadcast({ type: "member_profile", member: { userId: message.senderId, displayName: ai.senderName, isAi: true } })
      this.broadcast({ type: "message", message, seq })
      this.state.waitUntil(this.fanOutTranslations(message))
    } catch (error) {
      // 不带消息原文，只记房间与错误
      console.error(`[ai] AI 伙伴回复失败: ${roomId}`, error)
    }
  }

  /**
   * 官方房间 AI 管理员拟真回复（2026-12-02）：与 maybeAiReply 同一套骨架
   * （乐观占坑节流 + 日帽 + AI.run 竞速超时 + normalize/过滤 + 落库广播 +
   * 翻译链），拆成「send 时生成 / alarm 到点投递」两段。关键约束（实测
   * 踩坑）：AI 生成必须留在 send 事件的 waitUntil 里——翻译链同上下文
   * 秒回，而 timer/alarm 上下文里 AI.run 会被挂起到下一次 DO 事件；
   * 「像真人打字」的 2.5~8 秒延迟只能用 setAlarm 实现（setTimeout 在
   * waitUntil 里不触发），alarm 里只做本地落库 + 广播 + 翻译派发。
   * 问句必答、其余 45% 概率接话；冷却 30 秒；日帽 40 条/房。
   * 任何失败只打日志，绝不影响房间主功能。
   */
  private async scheduleAdminReply(roomId: string, persona: RoomAdminWithPrompt): Promise<void> {
    try {
      if (this.closed) return
      if (!this.env.AI) return
      // 房里没人不回：管理员不对着空气说话，也省免费额度
      if (this.sessions.size === 0) return
      const history = await this.recentMessages(ADMIN_MAX_HISTORY)
      const trigger = history[history.length - 1]
      // 触发消息就是管理员自己（理论上不可能；防伪装 UUID 的客户端冒充）
      if (!trigger || trigger.message.senderId === persona.userId) return
      const triggerText = trigger.message.sourceText.trim()
      if (!triggerText) return
      // 问句必答，打招呼/新人报到也必答（欢迎新人是管理员的本职，2026-12-02
      // 用户反馈「有人说有人吗没人理」）；@管理员名字点名更是必答。其余掷硬币。
      const isQuestion = /[?？]\s*$/.test(triggerText)
      const isGreeting =
        /^(有人吗|有人在吗|有人嘛|有人在么|大家好|大家晚上好|大家下午好|大家早上好|你们好|哈喽|哈罗|嗨[!！，,。~～\s]|我(是|来)新(来)?的|新人报道|新人报到|初来乍到|刚来|第一次来)/.test(
          triggerText,
        ) || /\b(hi|hello|hey|good (morning|afternoon|evening)|anyone (here|around)|anybody (here|around))\b/i.test(triggerText)
      // @点名：@ 后跟管理员全名或任一名字段（客户端长按插入的就是这个格式）
      const nameParts = [persona.name, ...persona.name.split(/\s+/)].filter((p) => p.length >= 2)
      const mentionPattern = new RegExp(
        `@\\s*(${nameParts.map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`,
        "i",
      )
      const isMention = mentionPattern.test(triggerText)
      if (!isQuestion && !isGreeting && !isMention && Math.random() >= ADMIN_REPLY_PROBABILITY) return

      // 冷却与日帽（同阶段 15：乐观占坑防并发双发，前一日键顺手删）。
      // @点名跳过冷却（点名就该有回应），日帽仍然保留兜底。
      const now = Date.now()
      if (!isMention) {
        const rateKey = ADMIN_RATE_PREFIX + roomId
        const window = await this.loadWindow(rateKey, now, ADMIN_RATE_WINDOW_MS)
        if (window.length >= 1) return
        await this.state.storage.put(rateKey, [...window, now])
      }
      const utcDay = (t: number) => new Date(t).toISOString().slice(0, 10)
      const dayKey = `${ADMIN_DAY_PREFIX}${utcDay(now)}:${roomId}`
      const used = (await this.state.storage.get<number>(dayKey)) ?? 0
      if (used >= ADMIN_DAILY_MAX) return
      await this.state.storage.delete(`${ADMIN_DAY_PREFIX}${utcDay(now - 86_400_000)}:${roomId}`)

      // 拼上下文：管理员自己的历史消息当 assistant，其余带 [名字] 前缀当 user
      const context: Array<{ role: "user" | "assistant"; content: string }> = []
      for (const { message } of history) {
        const isSelf = message.senderId === persona.userId
        const role: "user" | "assistant" = isSelf ? "assistant" : "user"
        const content = isSelf ? message.sourceText : `[${message.senderName}] ${message.sourceText}`
        const last = context[context.length - 1]
        if (last && last.role === role) last.content += `\n${content}`
        else context.push({ role, content })
      }
      // 没有真人消息（只剩管理员自己的存量）不开口；尾部必须是 user
      if (!context.some((item) => item.role === "user")) return
      while (context.length > 0 && context[context.length - 1]?.role === "assistant") {
        context.pop()
      }
      if (context.length === 0) return
      // 母语兜底提醒（2026-12-02）：模型容易被对方的语言带跑，在最后一条
      // 消息尾部再钉一次母语要求（实测仅靠 system prompt 会被中文上下文覆盖）
      const nativeName = LANGUAGE_NAMES[persona.nativeLang] ?? "English"
      const lastMsg = context[context.length - 1]
      if (lastMsg) lastMsg.content += `\n(You are ${persona.name}: reply in ${nativeName} ONLY.)`

      const output = await runChatModel(
        this.env.AI,
        {
          messages: [{ role: "system", content: persona.systemPrompt }, ...context],
          temperature: ADMIN_TEMPERATURE,
          max_tokens: ADMIN_MAX_TOKENS,
        },
        AI_TIMEOUT_MS,
        "admin-reply",
      )
      const text = normalizeChatText(extractChatText(output)).slice(0, MAX_TEXT_LENGTH)
      if (!text || findSpam(text) || this.closed) return
      // 母语开口（2026-12-02）：生成结果强制译回管理员母语再寄存
      const native = await this.enforceNative(text, persona.nativeLang)

      // 生成完先寄存，alarm 到点再「开口」；日额计数在生成后累加（Neurons 已花）
      await this.state.storage.put(ADMIN_PENDING_KEY, {
        personaId: persona.userId,
        text: native,
        lang: persona.nativeLang,
      })
      await this.state.storage.put(dayKey, used + 1)
      // @点名走「立刻」档（0.6~1.5s，只留打字感）；普通回复保持真人节奏
      const delay = isMention
        ? 600 + Math.random() * 900
        : ADMIN_REPLY_DELAY_MIN_MS + Math.random() * (ADMIN_REPLY_DELAY_MAX_MS - ADMIN_REPLY_DELAY_MIN_MS)
      await this.state.storage.setAlarm(now + delay)
    } catch (error) {
      console.error(`[admin-ai] 官方管理员回复调度失败: ${roomId}`, error)
    }
  }

  /**
   * 收到礼物立刻致谢（2026-12-02）：同一寄存键 + 短 alarm（0.6~1.4s）投递。
   * 不走冷却与概率（礼物本身已经花钱限流），日帽也不占——致谢只随真实
   * 送礼触发，次数天然有限。
   */
  /**
   * 母语强制（2026-12-02）：管理员回复生成后，用既有翻译链（Google clients5 →
   * m2m100）强制译回管理员母语。生成模型会被对方的语言带跑（实测中文上下文
   * 能把指令模型整个带成中文，system prompt / 尾部提醒 / 指令模型自译都压
   * 不住），机械翻译链不存在这个问题。失败 fail-soft 返回原文，绝不阻塞回复。
   */
  private async enforceNative(text: string, nativeLang: string): Promise<string> {
    try {
      const result = await this.provider.translate({
        text,
        sourceLang: "auto",
        targetLang: nativeLang,
      })
      return result.text || text
    } catch {
      return text
    }
  }

  private async scheduleAdminThanks(
    persona: RoomAdminWithPrompt,
    fromName: string,
    amount: number,
    lang: LanguageCode,
  ): Promise<void> {
    try {
      if (this.closed || !this.env.AI) return
      if (this.sessions.size === 0) return
      const item = GIFT_ITEM_NAMES[amount] ?? `${amount}✦ gift`
      const langName = LANGUAGE_NAMES[lang] ?? "the same language the sender used"
      const output = await runChatModel(
        this.env.AI,
        {
          messages: [
            { role: "system", content: persona.systemPrompt },
            {
              role: "user",
              content: `[${fromName}] just sent you a gift in this room: ${item} (${amount} stars). Reply with a short, warm, HEARTFELT thank-you — 1-2 sentences, mention the gift. You MUST begin your reply with an @ mention of ${fromName} (format: "@${fromName} ..."). Reply in ${langName}.`,
            },
          ],
          temperature: ADMIN_TEMPERATURE,
          max_tokens: ADMIN_MAX_TOKENS,
        },
        AI_TIMEOUT_MS,
        "admin-thanks",
      )
      const text = normalizeChatText(extractChatText(output)).slice(0, MAX_TEXT_LENGTH)
      if (!text || findSpam(text) || this.closed) return
      // 母语开口同款兜底：致谢也强制译回母语
      const native = await this.enforceNative(text, lang)
      await this.state.storage.put(ADMIN_PENDING_KEY, {
        personaId: persona.userId,
        text: native,
        lang,
      })
      await this.state.storage.setAlarm(Date.now() + 600 + Math.random() * 800)
    } catch (error) {
      console.error(`[admin-ai] 管理员致谢调度失败: ${persona.name}`, error)
    }
  }

  /** alarm 到点：内置房（无 closesAt）挂着寄存回复才投递。 */
  private async adminReplyOnAlarm(): Promise<void> {
    try {
      const slug = this.state.id.name ?? ""
      const pending = await this.state.storage.get<{
        personaId: string
        text: string
        lang: string
      }>(ADMIN_PENDING_KEY)
      await this.state.storage.delete(ADMIN_PENDING_KEY)
      if (!pending) return
      const persona = OFFICIAL_ROOM_ADMIN.get(slug)
      if (!persona || persona.userId !== pending.personaId || this.closed) return
      // 延迟期间人可能走光：不对着空气说话（Neurons 已花，认了）
      if (this.sessions.size === 0) return
      const seq = await this.nextSeq()
      const message: ChatMessage = {
        id: crypto.randomUUID(),
        roomId: slug,
        senderId: persona.userId,
        senderName: persona.name,
        sourceLang: (pending.lang as ChatMessage["sourceLang"]) ?? "en",
        sourceText: pending.text,
        createdAt: Date.now(),
      }
      await this.state.storage.put(this.msgKey(seq), message)
      await this.trimOldMessages()
      // 管理员资料卡（含真头像）幂等落存储并广播；拉取失败降级为纯名字
      const profile = await this.adminRoomProfile(persona)
      await this.saveProfile(profile)
      this.broadcast({ type: "member_profile", member: profile })
      this.broadcast({ type: "message", message, seq })
      this.state.waitUntil(this.fanOutTranslations(message))
    } catch (error) {
      console.error("[admin-ai] 官方管理员回复投递失败", error)
    }
  }

  /**
   * 官方管理员的房间资料卡：静态字段（名字/国旗/性别/年龄/爱好）+ 从目录
   * DO 拉（GET /avatar）审核过的头像 dataURL，拼好存本房（键 adminprof:{uuid}）
   * 只拉一次；拉不到头像就降级为无头像（前端派生色块），绝不阻塞回复。
   */
  private async adminRoomProfile(persona: RoomAdminWithPrompt): Promise<RoomMemberProfile> {
    const cached = await this.state.storage.get<RoomMemberProfile>(ADMIN_PROFILE_PREFIX + persona.userId)
    if (cached) return cached
    const base: RoomMemberProfile = {
      userId: persona.userId,
      displayName: persona.name,
      countryCode: persona.countryCode,
      gender: "female",
      age: persona.age,
      hobbies: persona.hobbies,
      isAi: true,
    }
    try {
      const stub = this.env.ROOM_DIRECTORY.get(this.env.ROOM_DIRECTORY.idFromName("directory"))
      const res = await stub.fetch(`https://directory/avatar?visitorId=${encodeURIComponent(persona.userId)}`)
      const body = res.ok ? ((await res.json()) as { avatar?: string | null }) : null
      const avatar = body?.avatar
      if (typeof avatar === "string" && avatar.startsWith("data:image/") && avatar.length <= MAX_AVATAR_CHARS) {
        base.avatar = avatar
      }
    } catch (error) {
      console.error(`[admin-ai] 管理员头像拉取失败: ${persona.name}`, error)
    }
    await this.state.storage.put(ADMIN_PROFILE_PREFIX + persona.userId, base)
    return base
  }

  /**
   * 主页访客足迹（阶段 17）：落一条真实访问记录并通知在线的目标。
   * 同一访客对同一目标 10 分钟内只记一次（比对最新一条）；每目标滚动
   * 保留 MAX_VISITS 条。通知只发给被看的本人，且只含访问这件事本身。
   */
  private async recordVisit(targetId: string, viewer: Session): Promise<void> {
    const now = Date.now()
    const latest = await this.state.storage.list<ProfileVisitEntry>({
      prefix: `${VISIT_PREFIX}${targetId}:`,
      reverse: true,
      limit: 1,
    })
    const last = latest.values().next().value
    if (last && last.viewerId === viewer.userId && now - last.at < VISIT_DEDUPE_MS) return

    const entry: ProfileVisitEntry = {
      viewerId: viewer.userId,
      viewerName: viewer.profile?.displayName ?? viewer.senderName,
      ...(viewer.profile?.avatar ? { viewerAvatar: viewer.profile.avatar } : {}),
      ...(viewer.profile?.countryCode
        ? { viewerCountryCode: viewer.profile.countryCode }
        : {}),
      at: now,
    }
    await this.state.storage.put(
      `${VISIT_PREFIX}${targetId}:${String(now).padStart(16, "0")}:${crypto.randomUUID()}`,
      entry,
    )
    await this.trimVisits(targetId)

    const payload = JSON.stringify({ type: "profile_visit", visit: entry } satisfies ServerEvent)
    for (const [sock, session] of this.sessions) {
      if (session.userId !== targetId) continue
      try {
        sock.send(payload)
      } catch {
        this.sessions.delete(sock)
      }
    }
    // 阶段 18：同一事件落全局收件箱（不在线也能在收件箱看到）
    this.notifyDirectoryInbox(targetId, {
      kind: "visit",
      name: entry.viewerName,
      ...(entry.viewerCountryCode ? { countryCode: entry.viewerCountryCode } : {}),
    })
  }

  /** 访客记录滚动清理：每个目标最多 MAX_VISITS 条，超出的删最旧的。 */
  private async trimVisits(targetId: string): Promise<void> {
    const entries = await this.state.storage.list<ProfileVisitEntry>({
      prefix: `${VISIT_PREFIX}${targetId}:`,
      reverse: true,
      limit: MAX_VISITS + 1,
    })
    const keys = [...entries.keys()]
    if (keys.length <= MAX_VISITS) return
    await Promise.all(keys.slice(MAX_VISITS).map((key) => this.state.storage.delete(key)))
  }

  /** 心动配对记录的存储键：两个 userId 字典序小者在前，任意方向命中同一键。 */
  private matchKey(idA: string, idB: string): string {
    const [a, b] = [idA, idB].sort()
    return `${MATCH_PREFIX}${a}:${b}`
  }

  /**
   * 按userId 给某人的所有在线连接发事件（阶段 17 审阅修订）：单向心动时
   * 用它发匿名 liked_you。离线就不发——不留存、不累积，避免「心动轰炸」
   * 攒着一堆等你上线。
   */
  private notifyUser(userId: string, event: ServerEvent): void {
    const payload = JSON.stringify(event)
    for (const [sock, session] of this.sessions) {
      if (session.userId !== userId) continue
      try {
        sock.send(payload)
      } catch {
        this.sessions.delete(sock)
      }
    }
  }

  /** 配对记录 → 某一方视角的邀请（withName 是对方的名字快照）。 */
  private matchInvite(
    record: MatchRecord | undefined,
    forUserId: string,
  ): MatchRoomInvite | undefined {
    if (!record) return undefined
    return {
      slug: record.slug,
      title: `${record.aName} ♥ ${record.bName}`.slice(0, 40),
      withName: forUserId === record.aId ? record.bName : record.aName,
      at: record.at,
    }
  }

  /**
   * 确保相互心动的私聊房存在（阶段 17）：已有记录直接复用；
   * 否则请目录 DO 内部创建私密限时房（system 标记：目录跳过创建者限流
   * 与标题过滤、Room 标 private 不进公开列表；全站活跃上限仍生效）。
   * 创建失败返回 null（房间数已满等），心动记录保留，重试可自愈。
   */
  private async ensureMatchRoom(
    from: Session,
    target: RoomMemberProfile,
  ): Promise<MatchRecord | null> {
    const aId = [from.userId, target.userId].sort()[0] ?? from.userId
    const bId = aId === from.userId ? target.userId : from.userId
    const aName = aId === from.userId ? from.senderName : target.displayName
    const bName = aId === from.userId ? target.displayName : from.senderName
    const key = this.matchKey(from.userId, target.userId)
    const existing = await this.state.storage.get<MatchRecord>(key)
    if (existing) return existing

    const title = `${aName} ♥ ${bName}`.slice(0, 40)
    const stub = this.env.ROOM_DIRECTORY.get(this.env.ROOM_DIRECTORY.idFromName("directory"))
    try {
      const response = await stub.fetch("https://directory/create", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          title,
          durationMinutes: MATCH_ROOM_DURATION_MINUTES,
          creatorId: MATCH_SYSTEM_CREATOR,
          creatorName: title.slice(0, 20),
          system: true,
          // 阶段 18：成员索引给目录写 mroom:{slug}（收件箱「私聊」段落用）；
          // 只有 system 创建路径会带，Worker 已剥掉客户端请求里的同名字段。
          members: [aId, bId],
          memberNames: [aName, bName],
        }),
      })
      if (!response.ok) return null
      const { room } = (await response.json()) as { room?: { slug?: string } }
      if (!room?.slug) return null
      const record: MatchRecord = { slug: room.slug, aId, bId, aName, bName, at: Date.now() }
      await this.state.storage.put(key, record)
      return record
    } catch (error) {
      console.error("[match] 私聊房创建失败", error)
      return null
    }
  }

  /**
   * 相互心动的通知（阶段 17）：match 推给在线的双方；不在线的一方落
   * pendingmatch 键，下次进房随 joined 补发一次。
   */
  private async deliverMatch(record: MatchRecord): Promise<void> {
    for (const userId of [record.aId, record.bId]) {
      const invite = this.matchInvite(record, userId)
      if (!invite) continue
      const payload = JSON.stringify({ type: "match", match: invite } satisfies ServerEvent)
      let online = false
      for (const [sock, session] of this.sessions) {
        if (session.userId !== userId) continue
        online = true
        try {
          sock.send(payload)
        } catch {
          this.sessions.delete(sock)
        }
      }
      if (!online) {
        await this.state.storage.put(`${PENDING_MATCH_PREFIX}${userId}`, invite)
      }
      // 阶段 18：配对事件同时落双方的全局收件箱（带私聊房链接）
      const otherName = userId === record.aId ? record.bName : record.aName
      this.notifyDirectoryInbox(userId, {
        kind: "match",
        name: otherName,
        matchSlug: record.slug,
        matchWithName: otherName,
      })
    }
  }

  /**
   * 取某条消息某目标语言的译文：缓存命中直接返回；
   * 并发请求同一组合时共享同一个接口调用；失败返回 null（下次可重试）。
   */
  private async getTranslation(
    message: ChatMessage,
    targetLang: LanguageCode,
  ): Promise<MessageTranslation | null> {
    const lang = targetLang.toLowerCase()
    const key = this.trKey(message.id, lang)
    const pending = this.inflight.get(key)
    if (pending) return pending

    const task = this.fetchTranslation(message, lang, key)
    this.inflight.set(key, task)
    try {
      return await task
    } finally {
      this.inflight.delete(key)
    }
  }

  private async fetchTranslation(
    message: ChatMessage,
    targetLang: LanguageCode,
    key: string,
  ): Promise<MessageTranslation | null> {
    const cached = await this.state.storage.get<MessageTranslation>(key)
    if (cached) return cached

    console.log(`[translate] 缓存未命中，调用接口: ${message.id} -> ${targetLang}`)
    try {
      const result = await this.provider.translate({
        text: message.sourceText,
        sourceLang: message.sourceLang,
        targetLang,
      })
      const translation: MessageTranslation = {
        messageId: message.id,
        targetLang,
        text: result.text,
        provider: result.provider,
        createdAt: Date.now(),
      }
      await this.state.storage.put(key, translation)
      return translation
    } catch (error) {
      // 日志不携带消息原文，避免记录超出排查所需的用户内容
      console.error(`[translate] 翻译失败: ${message.id} -> ${targetLang}`, error)
      return null
    }
  }

  private async cachedTranslation(
    messageId: string,
    targetLang: LanguageCode,
  ): Promise<MessageTranslation | undefined> {
    return this.state.storage.get<MessageTranslation>(
      this.trKey(messageId, targetLang.toLowerCase()),
    )
  }

  private trKey(messageId: string, targetLang: string): string {
    return `${TR_PREFIX}${messageId}:${targetLang}`
  }

  /**
   * 翻译结果上报目录 DO（阶段 12）：provider id + 成败 + 简短原因。
   * fire-and-forget，失败只打日志，绝不影响翻译本身。
   */
  private recordTranslateResult(provider: string, ok: boolean, reason?: string): void {
    const stub = this.env.ROOM_DIRECTORY.get(this.env.ROOM_DIRECTORY.idFromName("directory"))
    const body = JSON.stringify({ provider: provider.slice(0, 64), ok, ...(ok ? {} : { reason }) })
    this.state.waitUntil(
      stub
        .fetch("https://directory/translate-stats", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body,
        })
        .then(
          () => undefined,
          (error) => console.error("[stats] 翻译结果上报失败", error),
        ),
    )
  }

  /**
   * 举报落盘，键为 `report:{时间戳左补零}:{记录id}`，按前缀 list 即按时间序读出。
   *
   * 怎么查（阶段 10）：Worker 暴露 `/admin/reports` 只读入口，凭
   * `REPORTS_ADMIN_KEY` 密钥访问，内部转发到本 DO 的 `GET /reports`
   * （storage.list({ prefix: "report:" })）。未配置密钥时入口 404。
   * 超出 MAX_REPORTS 的旧记录滚动删除，控制存储体积。
   */
  /**
   * 读滑动窗口内的时间戳（阶段 10）。窗口外的时间戳顺手删掉：
   * 存储里只保留未过期记录，体积有界（每键最多几条）。
   */
  private async loadWindow(key: string, now: number, windowMs: number): Promise<number[]> {
    const stamps = (await this.state.storage.get<number[]>(key)) ?? []
    const inWindow = stamps.filter((t) => now - t < windowMs && Number.isFinite(t))
    if (inWindow.length !== stamps.length) {
      if (inWindow.length === 0) await this.state.storage.delete(key)
      else await this.state.storage.put(key, inWindow)
    }
    return inWindow
  }

  private async saveReport(record: ReportRecord): Promise<void> {
    const key = `${REPORT_PREFIX}${String(record.createdAt).padStart(16, "0")}:${record.id}`
    await this.state.storage.put(key, record)
    await this.trimReports()
  }

  private async trimReports(): Promise<void> {
    const entries = await this.state.storage.list<ReportRecord>({
      prefix: REPORT_PREFIX,
      reverse: true,
      limit: MAX_REPORTS + 1,
    })
    const keys = [...entries.keys()]
    if (keys.length <= MAX_REPORTS) return
    await Promise.all(keys.slice(MAX_REPORTS).map((key) => this.state.storage.delete(key)))
  }

  /** 只把译文/翻译失败信号发给界面语言匹配的连接。 */
  private sendToLang(targetLang: string, event: ServerEvent): void {
    const payload = JSON.stringify(event)
    for (const [socket, session] of this.sessions) {
      if (session.language.toLowerCase() !== targetLang) continue
      try {
        socket.send(payload)
      } catch {
        this.sessions.delete(socket)
      }
    }
  }

  /** 取下一个消息序号；首次调用时从存储里最大的序号恢复。 */
  private async nextSeq(): Promise<number> {
    if (this.seq === null) {
      const last = await this.state.storage.list<ChatMessage>({
        prefix: MSG_PREFIX,
        reverse: true,
        limit: 1,
      })
      const lastKey = last.keys().next().value
      this.seq = lastKey ? Number(lastKey.slice(MSG_PREFIX.length)) : -1
    }
    this.seq += 1
    return this.seq
  }

  private msgKey(seq: number): string {
    return `${MSG_PREFIX}${String(seq).padStart(16, "0")}`
  }

  /** 最近 limit 条消息，按时间正序返回（带 seq）。 */
  private async recentMessages(limit: number): Promise<MessageWithSeq[]> {
    const entries = await this.state.storage.list<ChatMessage>({
      prefix: MSG_PREFIX,
      reverse: true,
      limit,
    })
    return this.withSeq(entries).reverse()
  }

  /**
   * GET /vibe-sample（阶段 21）：给 Worker 氛围摘要用的原文抽样。
   * 最多 12 条、单条原文 ≤120 字；没有消息就回空数组（Worker 不烧额度）。
   */
  private async vibeSample(): Promise<Response> {
    const history = await this.recentMessages(12)
    const messages = history.map(({ message }) => ({
      senderName: message.senderName.slice(0, 20),
      text: message.sourceText.trim().slice(0, 120),
    })).filter((m) => m.text.length > 0)
    return Response.json({ messages })
  }

  /**
   * seq 之后的消息（阶段 11 重连补拉）：从游标之后倒着取最多 limit 条
   * （存储里最多也只有 MAX_HISTORY 条，正常短时断线远用不满），
   * 再正序返回，保证接得上最新现场。
   */
  private async messagesAfter(seq: number, limit: number): Promise<MessageWithSeq[]> {
    const entries = await this.state.storage.list<ChatMessage>({
      prefix: MSG_PREFIX,
      startAfter: this.msgKey(seq),
      reverse: true,
      limit,
    })
    return this.withSeq(entries).reverse()
  }

  /** 存储键（左补零的 seq）剥回数字，与消息配对。 */
  private withSeq(entries: Map<string, ChatMessage>): MessageWithSeq[] {
    const out: MessageWithSeq[] = []
    for (const [key, message] of entries) {
      const seq = Number(key.slice(MSG_PREFIX.length))
      if (Number.isFinite(seq)) out.push({ message, seq })
    }
    return out
  }

  /** 超出上限的旧消息直接删掉，连同它的翻译缓存，控制存储体积。 */
  private async trimOldMessages(): Promise<void> {
    const entries = await this.state.storage.list<ChatMessage>({
      prefix: MSG_PREFIX,
      reverse: true,
      limit: MAX_HISTORY + 1,
    })
    const keys = [...entries.keys()]
    if (keys.length <= MAX_HISTORY) return
    await Promise.all(
      keys.slice(MAX_HISTORY).map(async (key) => {
        const message = entries.get(key)
        await this.state.storage.delete(key)
        if (message) {
          const translations = await this.state.storage.list<MessageTranslation>({
            prefix: `${TR_PREFIX}${message.id}:`,
          })
          await Promise.all([...translations.keys()].map((k) => this.state.storage.delete(k)))
        }
      }),
    )
  }

  private sendTo(socket: WebSocket, event: ServerEvent): void {
    socket.send(JSON.stringify(event))
  }

  private broadcast(event: ServerEvent): void {
    const payload = JSON.stringify(event)
    for (const socket of this.sessions.keys()) {
      try {
        socket.send(payload)
      } catch {
        this.sessions.delete(socket)
      }
    }
  }

  /** 在房人数：真人会话数 + 官方管理员 1 人（AI 管理员常驻，2026-12-02 用户口径）。 */
  private occupantCount(): number {
    return this.sessions.size + (OFFICIAL_ROOM_ADMIN.has(this.state.id.name ?? "") ? 1 : 0)
  }

  /** 在房人数变化时广播给房内所有人（新加入的连接也会立刻知道自己不是一个人）。 */
  private broadcastPresence(): void {
    this.broadcast({ type: "presence", count: this.occupantCount() })
  }

  /**
   * 全局收件箱挂钩（阶段 18）：把真实事件（主页访客 / 心动 / 配对）
   * 落到目录 DO 的滚动收件箱——对方不在线也能上线后在收件箱看到。
   * 这是有意推翻阶段 17「单向心动不留存」的决定：当时不留存是因为房间
   * 事件没有离线通道；现在有了全局收件箱（50 条滚动、只存名字不存头像），
   * 留存反而让「有人心动了你」不再错过。2026-12-01 起 liked_you 实名
   * （fromId/name/countryCode 快照），产品负责人推翻匿名承诺。
   * fire-and-forget（仿 notifyOccupancy），失败只打日志，绝不影响主路径。
   */
  private notifyDirectoryInbox(
    targetId: string,
    entry: {
      kind: "visit" | "liked_you" | "match"
      fromId?: string
      name?: string
      countryCode?: string
      matchSlug?: string
      matchWithName?: string
    },
  ): void {
    const stub = this.env.ROOM_DIRECTORY.get(this.env.ROOM_DIRECTORY.idFromName("directory"))
    this.state.waitUntil(
      stub
        .fetch("https://directory/notify", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ visitorId: targetId, entry }),
        })
        .then(
          () => undefined,
          (error) => console.error("[inbox] 收件箱事件上报失败", error),
        ),
    )
  }

  /**
   * 进房感知（2026-12-03 粉丝感知）：fire-and-forget 告诉目录 DO「xx 进房了」，
   * 目录 fan-out 给粉丝落收件箱通知（kind follow_join，点击直接进房）。
   * 调用方已做 1 小时去重；这里失败只打日志，绝不影响加入主路径。
   */
  private notifyFansJoined(userId: string, name: string): void {
    const slug = this.state.id.name
    if (!slug) return
    const stub = this.env.ROOM_DIRECTORY.get(this.env.ROOM_DIRECTORY.idFromName("directory"))
    this.state.waitUntil(
      stub
        .fetch("https://directory/notify-fans", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ userId, name, slug }),
        })
        .then(
          () => undefined,
          (error) => console.error("[fans] 进房感知上报失败", error),
        ),
    )
  }

  /**
   * @ 提及感知（2026-12-04）：消息里 @ 了某人的名字、而此人当前不在房时，
   * 给他落一条收件箱通知（kind mention，点击回房间）。名单 = 本房留过档案
   * 的人（profile: 前缀，含历史成员——客户端 @ 选人列表也是从这里出的）。
   * 在房、AI（含管理员）、发送者自己跳过；目录侧 writeInboxEntry 的 merate
   * 限流兜底防刷屏。fire-and-forget，失败只打日志。
   */
  private async notifyMentions(message: ChatMessage): Promise<void> {
    const slug = this.state.id.name
    if (!slug) return
    if (!VISITOR_ID_PATTERN.test(message.senderId)) return
    const text = message.sourceText
    if (!text.includes("@")) return
    const inRoom = new Set([...this.sessions.values()].map((s) => s.userId))
    const profiles = await this.state.storage.list<StoredProfile>({
      prefix: PROFILE_PREFIX,
      limit: MAX_PROFILES,
    })
    const stub = this.env.ROOM_DIRECTORY.get(this.env.ROOM_DIRECTORY.idFromName("directory"))
    for (const [key, stored] of profiles) {
      const userId = key.slice(PROFILE_PREFIX.length)
      // 自己/AI/临时 id 不通知；人在房里就不必通知（本次诉求）
      if (userId === message.senderId) continue
      if (!VISITOR_ID_PATTERN.test(userId) || userId.startsWith(AI_SENDER_PREFIX)) continue
      if (stored.isAi || inRoom.has(userId)) continue
      const name = (stored.displayName ?? "").trim()
      // 太短的名字误伤面大（@我/@a），不解析
      if (name.length < 2) continue
      if (!text.includes(`@${name}`) && !text.includes(`@ ${name}`)) continue
      await stub
        .fetch("https://directory/notify-mention", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ userId, fromName: message.senderName, slug }),
        })
        .catch((error) => console.error("[mention] @ 提及上报失败", error))
    }
  }

  /**
   * 把当前会话数上报给房间目录，大厅列表据此展示在房人数（官方房含
   * 管理员那 1 人，所以有管理员的房永远不会是 0 人）。
   * 2026-12-01 起顺带带最多 4 个在房成员的紧凑快照（id/名字/国旗，
   * 不带头像 dataURL——目录只按「谁在房」展示头像色块+国旗），列表
   * 右下角成员条用；count=0 时目录清空对应快照。管理员不算进快照
   * （房卡左下角已有管理员卡，不重复）。
   */
  private notifyOccupancy(): void {
    const slug = this.state.id.name
    if (!slug) return
    const count = this.occupantCount()
    const members: OccupancyUpdate["members"] = []
    for (const session of this.sessions.values()) {
      if (members.length >= 4) break
      const profile = session.profile
      if (!profile || profile.isAi) continue
      members.push({
        userId: profile.userId,
        displayName: profile.displayName,
        ...(profile.countryCode ? { countryCode: profile.countryCode } : {}),
      })
    }
    const update: OccupancyUpdate = { slug, count, ...(members.length > 0 ? { members } : {}) }
    const stub = this.env.ROOM_DIRECTORY.get(this.env.ROOM_DIRECTORY.idFromName("directory"))
    this.state.waitUntil(
      stub
        .fetch("https://directory/occupancy", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(update),
        })
        .then(
          () => undefined,
          (error) => console.error(`[occupancy] 上报失败: ${slug}=${count}`, error),
        ),
    )
  }
}
