import type {
  CreateRoomInput,
  OccupancyUpdate,
  RoomApiErrorCode,
  RoomMemberChip,
  RoomVibeRecord,
  RoomsListResponse,
} from "../../shared/roomDirectory"
import {
  IMAGE_DATA_URL_PATTERN,
  MAX_AVATAR_DATAURL_CHARS,
  MAX_GOALS_CHARS,
  MAX_HERO_IMAGE_CHARS,
  MAX_PHOTOS,
  MAX_PHOTO_CAPTION_CHARS,
  MAX_PHOTO_CHARS,
  MAX_SKILLS_CHARS,
  isPresetAvatarColor,
  isValidVisitorId,
} from "../../shared/profile"
import { isRoomThemeId, type RoomThemeId } from "../../shared/roomThemes"
import type { UserStats } from "../../shared/achievements"
import { BUILTIN_ROOMS, BUILTIN_ROOM_IDS } from "../../shared/rooms"
import type {
  BuddiesResponse,
  DiscoverResponse,
  DiscoverUser,
  FeedPost,
  FeedResponse,
  FeedRoomRef,
  MyRoomsEntry,
  MyRoomsResponse,
  FollowEntry,
  FollowRecord,
  GiftRecord,
  GlobalPhoto,
  GlobalProfile,
  GreetRecord,
  InboxEntry,
  InboxResponse,
  LanguageCode,
  LikedYouEntry,
  LikedYouResponse,
  MatchConversation,
  Room,
} from "../../shared/types"
import {
  checkinReward,
  CREATE_ROOM_FEE,
  nextStreak,
  type CheckinRecord,
  type WalletHistoryEntry,
  type WalletReason,
  type WalletState,
} from "../../shared/wallet"
import { findSpam } from "./moderation"
import { createTranslateProvider, type TranslateEnv } from "../translate/provider"
import type { TranslateProvider } from "../translate/types"

/**
 * 自建房间目录（阶段 9）：单一实例（idFromName("directory")）的 SQLite DO。
 *
 * 职责：
 * - 创建自建房间：字段校验、生成 URL 安全 slug、每创建者限流、活跃房间总量上限；
 * - 房间列表：只返回未关闭的自建房间 + 全部房间的在房人数（内置房间由
 *   对应 Room DO 上报，目录只存数字，不持有连接）；
 * - 单房间查询：Worker 的 /ws 放行自建房间前先在这里核对存在与未关闭；
 * - 在房人数：Room DO 在会话数变化时 POST /occupancy；
 * - 翻译统计（阶段 12）：各 Room DO 的 provider 成功/失败 POST /translate-stats，
 *   按日（美国东部时间，与 Cloudflare 免费层重置一致）汇总，GET /stats 导出。
 *
 * 选型：不引入 D1。目录天然是全局单点小数据（上限 50 个活跃房间），
 * SQLite DO 一份存储就够，免额外绑定，也和消息存储的选型一致。
 * 关闭的房间记录在这里被懒清理；历史消息仍留在各自 Room DO 里（本阶段不归档）。
 */

/** 活跃（未关闭）自建房间上限，满了拒绝新创建。 */
const MAX_ACTIVE_ROOMS = 50

/** 同一创建者每小时最多创建的房间数。 */
const CREATE_RATE_MAX = 3
const CREATE_RATE_WINDOW_MS = 60 * 60 * 1000

/** 关闭时长预设（分钟），1 小时 / 3 小时（默认）/ 12 小时 / 24 小时（最长）。 */
export const DURATION_PRESETS_MINUTES: readonly number[] = [60, 180, 720, 1440]

const TITLE_MAX_CHARS = 40
const TOPIC_MAX_CHARS = 80
const NAME_MAX_CHARS = 20
const CREATOR_ID_MAX_CHARS = 64

/**
 * 存储键：room:{slug} → 房间记录；occ:{slug} → 在房人数；rate:{creatorId} → 创建时间戳；
 * creator:{slug} → 创建者访客 id（阶段 16）。creatorId 不写进 Room 记录，
 * 只由 GET /api/room/:slug 按需合并出 ownerId 回给客户端（2026-12-01 修订：
 * 房间左下角房主卡需要；非私密房才带。冒充房主仍不可能——真正的创建者
 * 校验只在服务端比对 creator 键，对外 isCreator 仍是瞬态布尔）。
 */
const ROOM_PREFIX = "room:"
const OCC_PREFIX = "occ:"
/** 在房成员快照（2026-12-01）：`members:{slug}` → RoomMemberChip[]，随占用上报覆盖写。 */
const MEMBERS_PREFIX = "members:"
const RATE_PREFIX = "rate:"
const CREATOR_PREFIX = "creator:"

/**
 * 翻译统计（阶段 12）：
 * - tstat:{YYYY-MM-DD}:{provider} → { ok, fail }，按日汇总；
 * - tfail:{YYYY-MM-DD}:{时间戳左补零}:{id} → { at, provider, reason }，失败摘要。
 * 日界用美国东部时间（America/New_York）——Cloudflare Workers 免费层按
 * 美东零点重置，和额度对齐，避免与北京时间混用。
 */
const TSTAT_PREFIX = "tstat:"
const TFAIL_PREFIX = "tfail:"

/**
 * 全局档案 / 照片墙 / 收件箱（阶段 18）。全部存这份单实例目录 DO，
 * 全走 HTTP 按需拉取——房间 join 广播热路径零变化（protocol.ts 不动）。
 * - user:{visitorId} → GlobalProfile（主页权威展示面，头像仅存过审图）；
 * - photo:{visitorId}:{0-5} → GlobalPhoto（6 槽覆盖写，dataURL ≤300k）；
 * - notif:{visitorId}:{时间戳左补零}:{id} → InboxEntry（滚动 50 条，
 *   字典序即时间序）；notifread:{visitorId} → 已读水位时间戳；
 * - mroom:{slug} → 心动私聊房成员索引（收件箱「私聊」段落数据源），
 *   房间过期随 purgeExpired 一并删除；
 * - merate:/phrate:{visitorId} → 通知/照片写入限流窗口（各 10 次/60 秒）；
 * - modq:{美东日}:{visitorId} / modg:{美东日} → 头像审核额度（5/日/人、
 *   300/日全局，与翻译共享 Workers AI 免费 10k Neurons，最坏占比 ~10%）；
 * - modlog:{时间戳}:{id} → 审核日志（verdict + 图片描述），滚动 200 条，
 *   管理员经 /admin/avatars 只读查看；
 * - vibe:{slug} → RoomVibeRecord（阶段 21 氛围摘要缓存）；
 * - vibeq:{美东日} → 氛围摘要 AI 调用日计数（全站 ≤50，与 modg 隔离）。
 */
const USER_PREFIX = "user:"
const PHOTO_PREFIX = "photo:"
const NOTIF_PREFIX = "notif:"
const NOTIF_READ_PREFIX = "notifread:"
const MROOM_PREFIX = "mroom:"
const MERATE_PREFIX = "merate:"
const PHRATE_PREFIX = "phrate:"
const MODQ_PREFIX = "modq:"
const MODG_PREFIX = "modg:"
const MODLOG_PREFIX = "modlog:"
const VIBE_PREFIX = "vibe:"
const VIBEQ_PREFIX = "vibeq:"

/**
 * 星币钱包（阶段 19A）：懒创建，老用户首次读全零默认态，无迁移。
 * - bal:{visitorId} → 余额（number）；
 * - checkin:{visitorId} → CheckinRecord（单键覆盖写，美东日界判重）；
 * - balhist:{visitorId}:{时间戳左补零}:{uuid} → WalletHistoryEntry
 *   （滚动 50 条，读回 20 条）。19A 无消费路径，只有打卡入账。
 */
const BAL_PREFIX = "bal:"
const CHECKIN_PREFIX = "checkin:"
const BALHIST_PREFIX = "balhist:"
/** 累计打卡天数（阶段 23）：checkin() 每日成功领取 +1，deleteMe 一并删。 */
const CDAYS_PREFIX = "cdays:"

/**
 * 关注体系 / 动态 / 礼物 / 打招呼（阶段 19B）。全部存这份单实例目录 DO，
 * 全走 HTTP 按需拉取（Worker 转发，visitorId 即凭证），join 热路径零变化。
 * - fing:{follower}:{followee} / fer:{followee}:{follower} → FollowRecord
 *   （双键族同值双写；列表分别 prefix `fing:{me}:` / `fer:{me}:`，上限
 *   MAX_FOLLOWING=200 / MAX_FANS=500 trim）；
 * - post:{时间戳左补零}:{uuid} → FeedPost（全站滚动 300 条，纯时间序）；
 * - postday:{美东日}:{visitorId} → 当日发帖数（限 5、前 3 帖有奖判定），
 *   写时顺手删前一日键（仿 modQuota）；
 * - gift:{toId}:{ts}:{uuid} → GiftRecord（按收礼人滚动 50 条）；
 * - greet:{toId}:{ts}:{uuid} → GreetRecord（按收件人滚动 50 条，回应时
 *   覆盖写同键置 answered）；
 * - frate:/grate:{visitorId} → 关注/打招呼滑动窗口（30 次/60s、6 次/60s）。
 * 名字/国旗均为事件当时快照，绝不存头像 dataURL（不造假底线）。
 */
const FING_PREFIX = "fing:"
const FER_PREFIX = "fer:"
const POST_PREFIX = "post:"
const POSTDAY_PREFIX = "postday:"
/** 译文缓存（2026-12-01）：{posttr|biotr}:{id}:{语言码} → {h: 原文哈希, t: 译文}；
 *  t 空串哨兵 = 「原文已是目标语言」（不展示译文）。哈希用于简介这类可变文本：
 *  用户改了简介，哈希对不上就自动重翻。帖子删除时顺手清 posttr。 */
const POSTTR_PREFIX = "posttr:"
const BIOTR_PREFIX = "biotr:"
/** 单次读请求最多新翻译的条数：Workers 免费层单请求 50 个子请求上限，
 *  超出的本轮先给原文，下一轮请求继续补缓存（渐进填充）。 */
const TR_MAX_PER_READ = 24
/** 翻译并发分批大小（clients5 一次一条 GET，小批并发别把共享入口打爆）。 */
const TR_BATCH = 6

/** FNV-1a 短哈希（36 进制）：译文缓存判「原文变没变」用，不追求密码学强度。 */
function textHash(text: string): string {
  let hash = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0).toString(36)
}
const GIFT_PREFIX = "gift:"
const GREET_PREFIX = "greet:"
const FRATE_PREFIX = "frate:"
const GRATE_PREFIX = "grate:"
const INVITE_RATE_PREFIX = "invrate:"
const CLOSENOTE_PREFIX = "closenote:"
/** 关注黑名单（2026-12-03）：blk:{被关注人}:{粉丝} → 拉黑时间戳。
 *  被关注人「不允许 xx 关注」落此键；关注路径检查，命中即拒。 */
const BLOCK_PREFIX = "blk:"

/** 每人收件箱滚动保留条数（新的顶掉旧的）。 */
const MAX_NOTIFS = 50
/** 收件箱写入限流（对每个目标）：60 秒最多 10 条。 */
const NOTIFY_RATE_MAX = 10
const NOTIFY_RATE_WINDOW_MS = 60_000
/** 照片墙写入限流：每人 60 秒最多 10 次（上传/删除都算）。 */
const PHOTO_RATE_MAX = 10
const PHOTO_RATE_WINDOW_MS = 60_000
/** 头像审核额度：每人每日 5 次、全站每日 300 次（美东日界，与免费额度重置对齐）。 */
const AVATAR_REVIEWS_PER_USER_DAILY = 5
const AVATAR_REVIEWS_GLOBAL_DAILY = 300
/** 审核日志滚动保留条数。 */
const MAX_MODLOG = 200
/**
 * 氛围摘要（阶段 21）：每房至少隔 30 分钟才可再调 AI；全站每日 ≤50 次
 * （与头像审核 modg 计数隔离，仍共享 Neurons 池）。
 */
const VIBE_REFRESH_MIN_MS = 30 * 60 * 1000
const VIBE_AI_DAILY_CAP = 50
/** 每人钱包流水滚动保留条数（新的顶掉旧的）；读回最近 20 条。 */
const MAX_BALHIST = 50
const WALLET_HISTORY_READ = 20

/** 阶段 19B：关注 / 粉丝 / 帖子 / 礼物 / 打招呼的滚动保留上限与读取条数。 */
const MAX_FOLLOWING = 200
const MAX_FANS = 500
const BUDDIES_READ = 50
const MAX_POSTS = 300
const FEED_READ = 50
const MAX_GIFTS = 50
const GIFTS_READ = 20
const MAX_GREETS = 50
/** 发帖：正文 ≤280 字；每日限 5 帖；每日前 3 帖各奖 +2✦。 */
const POST_MAX_CHARS = 280
const POST_DAILY_LIMIT = 5
/** 配图上限：4 张，单张压缩 dataURL ≤300k 字符（与照片墙压缩档对齐）。 */
const POST_IMAGE_MAX_COUNT = 4
const POST_IMAGE_MAX_CHARS = 300_000
const POST_BONUS_DAILY = 3
const POST_BONUS_AMOUNT = 2
/** 打招呼：附话 ≤60 字，发起固定花 5✦（对方回应免费）。 */
const GREET_MAX_CHARS = 60
const GREET_COST = 5
/** 礼物七档（2026-12-04 扩容；道具化：花 N✦ 买，收礼人得实物道具，按原价 N✦ 卖出变现）。 */
const GIFT_AMOUNTS: readonly number[] = [5, 10, 20, 50, 100, 200, 500]
/** 关注限流：60 秒最多 30 次；打招呼限流：60 秒最多 6 次（5✦ 之外再加一道）。 */
const FOLLOW_RATE_MAX = 30
const FOLLOW_RATE_WINDOW_MS = 60_000
const GREET_RATE_MAX = 6
const GREET_RATE_WINDOW_MS = 60_000
/** 邀请限流：60 秒最多 10 次（免费操作，防刷收件箱）。 */
const INVITE_RATE_MAX = 10
const INVITE_RATE_WINDOW_MS = 60_000
/** 关房前提醒窗口：closesAt 前 5 分钟（2026-12-01），每房只发一次。 */
const CLOSE_WARN_MS = 5 * 60_000

/** 全局档案文本字段限长（与房间档案 sanitizeProfile 的口径一致）。 */
const GLOBAL_FIELD_MAX = {
  gender: 16,
  job: 40,
  hobbies: 80,
  bio: 200,
} as const

/** 心动私聊房的成员索引记录（mroom:{slug}）。names 与 members 一一对应。 */
interface MRoomRecord {
  members: [string, string]
  names: [string, string]
  at: number
}

/** 审核日志条目（modlog:{时间戳}:{id}）。 */
interface ModerationLogEntry {
  at: number
  visitorId: string
  verdict: "approved" | "rejected" | "error"
  caption: string
}

/** 失败摘要滚动保留条数（跨日合计，新的顶掉旧的）。 */
const MAX_FAILURE_RECORDS = 50

/** stats 导出包含最近几天的汇总。 */
const STATS_DAYS = 7

/** 当前美国东部时间的日 key（YYYY-MM-DD，en-CA 格式恰好是这个形状）。 */
function easternDateKey(now = Date.now()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(now)
}

const SLUG_ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789"
const SLUG_LENGTH = 6

interface DirectoryEnv extends TranslateEnv {}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  })
}

function errorResponse(code: RoomApiErrorCode, status: number): Response {
  return json({ error: code }, status)
}

/** 字符数按 Unicode 码点算，避免 emoji 顶配额被双倍计费。 */
function charLength(text: string): number {
  return [...text].length
}

function generateSlug(): string {
  let slug = ""
  const bytes = crypto.getRandomValues(new Uint8Array(SLUG_LENGTH))
  for (const byte of bytes) slug += SLUG_ALPHABET[byte % SLUG_ALPHABET.length]
  return slug
}

export class RoomDirectoryDurableObject implements DurableObject {
  private state: DurableObjectState
  private env: DirectoryEnv
  /** 动态译文用的 provider（懒建，复用与聊天同一默认链条）。 */
  private feedTrProvider: TranslateProvider | null = null

  constructor(state: DurableObjectState, env: DirectoryEnv) {
    this.state = state
    this.env = env
  }

  private ensureTranslateProvider(): TranslateProvider {
    if (!this.feedTrProvider) this.feedTrProvider = createTranslateProvider(this.env)
    return this.feedTrProvider
  }

  /**
   * 批量「按观察者语言翻译 + 缓存」（feed 正文与搭子页简介共用，2026-12-01）：
   * - 缓存值 {h: 原文哈希, t: 译文}；t 空串 = 原文已是目标语言（无需展示译文）；
   * - 哈希对不上（原文改过）或没缓存 → 重新翻译；
   * - 翻译失败不缓存（下次请求重试），本轮该条无译文；
   * - 单请求最多新翻 TR_MAX_PER_READ 条（免费层子请求上限），其余渐进补齐。
   * 返回 cacheKey → 译文文本（undefined = 不展示译文）。
   */
  private async translateCached(
    items: Array<{ cacheKey: string; text: string }>,
    lang: string,
  ): Promise<Map<string, string | undefined>> {
    const result = new Map<string, string | undefined>()
    if (items.length === 0) return result
    const cached = await this.state.storage.get<{ h: string; t: string }>(items.map((i) => i.cacheKey))
    const pending: Array<{ item: { cacheKey: string; text: string }; hash: string }> = []
    for (const item of items) {
      const hash = textHash(item.text)
      const hit = cached.get(item.cacheKey)
      if (hit && hit.h === hash) result.set(item.cacheKey, hit.t || undefined)
      else pending.push({ item, hash })
    }
    const capped = pending.slice(0, TR_MAX_PER_READ)
    for (let i = 0; i < capped.length; i += TR_BATCH) {
      const settled = await Promise.all(
        capped.slice(i, i + TR_BATCH).map(async ({ item, hash }) => {
          try {
            const translated = await this.ensureTranslateProvider().translate({
              text: item.text,
              targetLang: lang as LanguageCode,
            })
            // 译文与原文相同 = 原本就是目标语言，存空串哨兵
            return { item, hash, text: translated.text === item.text ? "" : translated.text }
          } catch (error) {
            console.error(`[tr-cache] 翻译失败: ${item.cacheKey}`, error)
            return { item, hash, text: null }
          }
        }),
      )
      for (const { item, hash, text } of settled) {
        if (text === null) continue
        await this.state.storage.put(item.cacheKey, { h: hash, t: text })
        result.set(item.cacheKey, text || undefined)
      }
    }
    return result
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url)
    if (request.method === "POST" && url.pathname === "/create") return this.create(request)
    if (request.method === "GET" && url.pathname === "/list") return this.list()
    if (request.method === "POST" && url.pathname === "/occupancy") return this.occupancy(request)
    if (request.method === "POST" && url.pathname === "/translate-stats") {
      return this.recordTranslateStats(request)
    }
    if (request.method === "GET" && url.pathname === "/stats") return this.translateStats()
    if (request.method === "POST" && url.pathname === "/theme") return this.setTheme(request)
    if (request.method === "POST" && url.pathname === "/verify-creator") {
      return this.verifyCreator(request)
    }
    // 全局档案 / 照片墙 / 收件箱（阶段 18）：只由 Worker 转发（目录 DO 无公网入口），
    // visitorId 即凭证，与 join/creator 参数同级取舍；写路径全部限流 + 限容。
    if (request.method === "GET" && url.pathname === "/user") {
      return this.getUser(url.searchParams.get("visitorId") ?? "")
    }
    if (request.method === "GET" && url.pathname === "/user-photos") {
      return this.getUserPhotos(url.searchParams.get("visitorId") ?? "")
    }
    // 头像原图（阶段 25 补丁）：dataURL 原样出，Worker 解包成图片响应
    if (request.method === "GET" && url.pathname === "/avatar") {
      return this.getAvatar(url.searchParams.get("visitorId") ?? "")
    }
    if (request.method === "POST" && url.pathname === "/me") return this.saveMe(request)
    if (request.method === "POST" && url.pathname === "/photo") return this.savePhoto(request)
    if (request.method === "POST" && url.pathname === "/me-delete") return this.deleteMe(request)
    if (request.method === "POST" && url.pathname === "/notify") return this.notify(request)
    if (request.method === "GET" && url.pathname === "/inbox") {
      return this.inbox(url.searchParams.get("visitorId") ?? "")
    }
    // 「心动你的人」实名列表（2026-12-01）：收件箱 liked_you 按发起者去重
    if (request.method === "GET" && url.pathname === "/liked-you") {
      return this.likedYou(url.searchParams.get("visitorId") ?? "")
    }
    // 全站用户列表（阶段 25）：搭子页筛选 + 搜索的数据源，公开只读
    if (request.method === "GET" && url.pathname === "/discover") {
      return this.discover(
        url.searchParams.get("limit") ?? "",
        url.searchParams.get("lang") ?? "",
      )
    }
    if (request.method === "POST" && url.pathname === "/inbox-read") {
      return this.markInboxRead(request)
    }
    if (request.method === "POST" && url.pathname === "/mod-quota") return this.modQuota(request)
    // 氛围摘要（阶段 21）：只由 Worker 内部编排调用（目录无公网入口）
    if (request.method === "POST" && url.pathname === "/vibe-begin") return this.vibeBegin(request)
    if (request.method === "POST" && url.pathname === "/vibe") return this.vibePut(request)
    // 星币钱包（阶段 19A）：只由 Worker 转发，visitorId 即凭证
    if (request.method === "GET" && url.pathname === "/wallet") {
      return this.wallet(url.searchParams.get("visitorId") ?? "")
    }
    if (request.method === "POST" && url.pathname === "/checkin") return this.checkin(request)
    // 用户公开数字统计（阶段 23）：他人主页成就 tab 的数字网格数据源
    if (request.method === "GET" && url.pathname === "/user-stats") {
      return this.userStats(url.searchParams.get("visitorId") ?? "")
    }
    // 关注体系 / 动态 / 礼物 / 打招呼（阶段 19B）：只由 Worker 转发
    if (request.method === "POST" && url.pathname === "/follow") return this.follow(request)
    if (request.method === "POST" && url.pathname === "/unfollow") return this.unfollow(request)
    // 关注黑名单（2026-12-03）：「不允许 xx 关注」/解除
    if (request.method === "POST" && url.pathname === "/block") return this.block(request)
    // 粉丝感知（2026-12-03）：Room DO 上报进房事件，fan-out 给粉丝
    if (request.method === "POST" && url.pathname === "/notify-fans") return this.notifyFans(request)
    if (request.method === "POST" && url.pathname === "/notify-mention") return this.notifyMention(request)
    if (request.method === "GET" && url.pathname === "/buddies") {
      return this.buddies(url.searchParams.get("visitorId") ?? "")
    }
    // 发帖选房数据源（2026-12-01）：我建的、还没关闭的自建房
    if (request.method === "GET" && url.pathname === "/my-rooms") {
      return this.myRooms(url.searchParams.get("visitorId") ?? "")
    }
    if (request.method === "GET" && url.pathname === "/rel") {
      return this.relationship(url.searchParams.get("visitorId") ?? "", url.searchParams.get("target") ?? "")
    }
    if (request.method === "GET" && url.pathname === "/feed") return this.feedList(request)
    if (request.method === "POST" && url.pathname === "/feed") return this.feedPost(request)
    if (request.method === "GET" && url.pathname === "/user-posts") {
      return this.userPosts(url.searchParams.get("visitorId") ?? "")
    }
    if (request.method === "POST" && url.pathname === "/feed-delete") return this.feedDelete(request)
    if (request.method === "POST" && url.pathname === "/feed-edit") return this.feedEdit(request)
    if (request.method === "GET" && url.pathname === "/gifts") {
      return this.gifts(url.searchParams.get("visitorId") ?? "")
    }
    if (request.method === "POST" && url.pathname === "/gift") return this.gift(request)
    // 礼物道具栏变现（2026-12-03）：按档原价卖出
    if (request.method === "POST" && url.pathname === "/gift-sell") return this.giftSell(request)
    if (request.method === "POST" && url.pathname === "/greet") return this.greet(request)
    if (request.method === "POST" && url.pathname === "/invite") return this.invite(request)
    if (request.method === "POST" && url.pathname === "/greet-respond") {
      return this.greetRespond(request)
    }
    if (request.method === "POST" && url.pathname === "/mod-log") return this.saveModLog(request)
    if (request.method === "GET" && url.pathname === "/admin/avatars") return this.adminAvatars()
    if (request.method === "GET" && url.pathname === "/admin/avatar-image") {
      return this.adminAvatarImage(url.searchParams.get("visitorId") ?? "")
    }
    if (request.method === "POST" && url.pathname === "/admin/verdict") {
      return this.adminVerdict(request)
    }
    if (request.method === "POST" && url.pathname === "/admin/user-ai") {
      return this.adminSetAi(request)
    }
    const roomMatch = /^\/room\/([a-z0-9]+)$/.exec(url.pathname)
    if (request.method === "GET" && roomMatch) {
      return this.getRoom(roomMatch[1] ?? "", url.searchParams.get("creator") ?? "")
    }
    return errorResponse("not_found", 404)
  }

  private async create(request: Request): Promise<Response> {
    let input: CreateRoomInput
    try {
      input = JSON.parse(await request.text()) as CreateRoomInput
    } catch {
      return errorResponse("bad_request", 400)
    }

    const title = (input.title ?? "").trim()
    if (charLength(title) < 1 || charLength(title) > TITLE_MAX_CHARS) {
      return errorResponse("invalid_title", 400)
    }
    const topic = (input.topic ?? "").trim()
    if (charLength(topic) > TOPIC_MAX_CHARS) {
      return errorResponse("invalid_topic", 400)
    }
    /**
     * 阶段 17：system 标记 = Room DO 内部创建的心动私聊房。该字段只有
     * 内部调用能带（Worker 的 /api/rooms 会剥掉客户端请求里的 system/
     * private），因此这里可以信任它：跳过创建者限流与标题垃圾过滤
     * （标题由双方昵称拼成，昵称本就清洗限长；私密房也不进公开列表），
     * 但全站活跃房间上限仍然生效。
     */
    const system = input.system === true
    if (!system) {
      // 阶段 16：标题/话题补跑垃圾过滤——房间名是公开列表里的文字，
      // 和聊天消息一个待遇（命中返回 filtered，不入目录）。
      if (findSpam(title) || findSpam(topic)) return errorResponse("filtered", 400)
    }
    // 阶段 16：主题背景白名单校验（缺省 = 无背景）
    let theme: RoomThemeId | undefined
    if (input.theme !== undefined) {
      if (!isRoomThemeId(input.theme)) return errorResponse("invalid_theme", 400)
      theme = input.theme
    }
    if (!DURATION_PRESETS_MINUTES.includes(input.durationMinutes)) {
      return errorResponse("invalid_duration", 400)
    }
    const creatorName = (input.creatorName ?? "").trim().slice(0, NAME_MAX_CHARS)
    const creatorId = (input.creatorId ?? "").trim().slice(0, CREATOR_ID_MAX_CHARS)
    if (!creatorName || !creatorId) return errorResponse("bad_request", 400)

    const now = Date.now()

    // 创建者限流：滑动窗口记时间戳（system 私聊房跳过——配对不是刷房行为，
    // 且共享的内部 creatorId 互不挤兑）
    const rateKey = `${RATE_PREFIX}${creatorId}`
    const history = system
      ? []
      : ((await this.state.storage.get<number[]>(rateKey)) ?? []).filter(
          (ts) => now - ts < CREATE_RATE_WINDOW_MS,
        )
    if (!system && history.length >= CREATE_RATE_MAX) return errorResponse("rate_limited", 429)

    // 活跃房间上限（顺带懒清理已过期的记录）
    const active = await this.purgeExpired(now)
    if (active >= MAX_ACTIVE_ROOMS) return errorResponse("too_many_rooms", 409)

    // 生成不与内置/已有房间冲突的 slug
    let slug = ""
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const candidate = generateSlug()
      if (BUILTIN_ROOM_IDS.has(candidate)) continue
      if (await this.state.storage.get(`${ROOM_PREFIX}${candidate}`)) continue
      slug = candidate
      break
    }
    if (!slug) return errorResponse("too_many_rooms", 409)

    // 建房费用（2026-12-01）：非 system 房扣 10✦，余额不足拒建。放在全部
    // 校验之后——走到这里只剩目录写入，不再回滚（DO 写几乎不失败，真失败
    // 也只是目录少一条，流水里可查这笔扣款）。
    if (!system) {
      const charged = await this.debit(creatorId, CREATE_ROOM_FEE, "room_create", now)
      if (charged === null) return errorResponse("insufficient_balance", 402)
    }

    const room: Room = {
      id: slug,
      slug,
      title,
      topic,
      createdAt: now,
      kind: "user",
      closesAt: now + input.durationMinutes * 60_000,
      createdByName: creatorName,
      ...(system ? { private: true } : {}),
      ...(theme ? { theme } : {}),
    }
    await this.state.storage.put(`${ROOM_PREFIX}${slug}`, room)
    // 创建者 id 单独存（不进 Room 记录，见 CREATOR_PREFIX 注释）
    await this.state.storage.put(`${CREATOR_PREFIX}${slug}`, creatorId)
    // 阶段 18：system 私聊房带成员索引（Room DO 内部调用，可信），收件箱
    // 「私聊」段落靠它列出我参与的心动私聊房。members/memberNames 与
    // system 一样不信任客户端——非 system 请求一律忽略。
    if (system && Array.isArray(input.members) && input.members.length === 2) {
      const ids = input.members.map((id) => (typeof id === "string" ? id.trim().slice(0, CREATOR_ID_MAX_CHARS) : ""))
      const names = Array.isArray(input.memberNames)
        ? input.memberNames.map((name) => (typeof name === "string" ? name.trim().slice(0, NAME_MAX_CHARS) : ""))
        : []
      if (ids.every((id) => id) && ids[0] !== ids[1] && names.every((name) => name)) {
        const record: MRoomRecord = {
          members: [ids[0] ?? "", ids[1] ?? ""],
          names: [names[0] ?? "", names[1] ?? ""],
          at: now,
        }
        await this.state.storage.put(`${MROOM_PREFIX}${slug}`, record)
      }
    }
    history.push(now)
    await this.state.storage.put(rateKey, history)
    // 关房前 5 分钟提醒房主（2026-12-01）：排 earliest 闹钟
    await this.scheduleCloseAlarm()
    // 粉丝感知（2026-12-03，非 system 房）：开房给粉丝落通知
    // （kind follow_room，点击直接进房）
    if (!system) {
      this.fanOutToFollowers(creatorId, () => ({
        kind: "follow_room",
        name: creatorName,
        fromId: creatorId,
        slug,
      }))
    }
    return json({ room }, 201)
  }

  private async list(): Promise<Response> {
    await this.purgeExpired(Date.now())
    const entries = await this.state.storage.list<Room>({ prefix: ROOM_PREFIX })
    const occupancyEntries = await this.state.storage.list<number>({ prefix: OCC_PREFIX })
    const occupancy: Record<string, number> = {}
    for (const [key, count] of occupancyEntries) {
      if (typeof count === "number" && count > 0) occupancy[key.slice(OCC_PREFIX.length)] = count
    }
    // 氛围摘要：只回已有文案；刷新编排在 Worker waitUntil 里做，不挡列表
    const vibeEntries = await this.state.storage.list<RoomVibeRecord>({ prefix: VIBE_PREFIX })
    const vibes: Record<string, string> = {}
    for (const [key, record] of vibeEntries) {
      if (record && typeof record.text === "string" && record.text.trim()) {
        vibes[key.slice(VIBE_PREFIX.length)] = record.text.trim()
      }
    }
    // 在房成员快照（2026-12-01）：列表右下角成员头像条用
    const memberEntries = await this.state.storage.list<RoomMemberChip[]>({
      prefix: MEMBERS_PREFIX,
    })
    const members: Record<string, RoomMemberChip[]> = {}
    for (const [key, chips] of memberEntries) {
      if (Array.isArray(chips) && chips.length > 0) {
        members[key.slice(MEMBERS_PREFIX.length)] = chips
      }
    }
    // 房主 id（2026-12-01）：非私密自建房随列表带 ownerId，列表左下角房主卡用
    const creatorEntries = await this.state.storage.list<string>({ prefix: CREATOR_PREFIX })
    const creators = new Map<string, string>()
    for (const [key, creatorId] of creatorEntries) {
      creators.set(key.slice(CREATOR_PREFIX.length), creatorId)
    }
    const response: RoomsListResponse = {
      // 私密心动房（阶段 17）不进公开列表，只靠 /r/<slug> 直链进
      rooms: [...entries.values()]
        .filter((room) => !room.private)
        .map((room) => {
          const creatorId = creators.get(room.slug)
          return !room.private && creatorId ? { ...room, ownerId: creatorId } : room
        })
        .sort((a, b) => b.createdAt - a.createdAt),
      occupancy,
      vibes,
      members,
    }
    return json(response)
  }

  private async getRoom(slug: string, creator = ""): Promise<Response> {
    if (!slug || BUILTIN_ROOM_IDS.has(slug)) return errorResponse("not_found", 404)
    const room = await this.state.storage.get<Room>(`${ROOM_PREFIX}${slug}`)
    if (!room) return errorResponse("not_found", 404)
    if (room.closesAt !== undefined && Date.now() >= room.closesAt) {
      return errorResponse("closed", 410)
    }
    // ?creator= 命中时附 isCreator 瞬态布尔（前端显示背景管理入口）。
    // 房主 id（2026-12-01 修订）：非私密房随查询带 ownerId，房间左下角的
    // 房主卡（头像/名字/国旗）要用——公开性质同动态帖作者；私密心动房
    // 不带，维持不暴露成员口径。
    const creatorId = await this.state.storage.get<string>(`${CREATOR_PREFIX}${slug}`)
    const isCreator = creator !== "" && creatorId === creator
    const roomOut = !room.private && creatorId ? { ...room, ownerId: creatorId } : room
    return json({ room: isCreator ? { ...roomOut, isCreator: true } : roomOut }, 200)
  }

  /**
   * 房主换主题（阶段 16）：Worker 转发 POST /theme，body { slug, theme?, creatorId }。
   * theme 缺省 = 清除主题。鉴权通过才更新 Room 记录；随后 Worker 会再把
   * theme 同步到 Room DO 的 bg 键并广播（目录先写，DO 失败可重试自愈）。
   */
  private async setTheme(request: Request): Promise<Response> {
    let body: { slug?: string; theme?: string | null; creatorId?: string; viaMember?: boolean }
    try {
      body = JSON.parse(await request.text()) as typeof body
    } catch {
      return errorResponse("bad_request", 400)
    }
    const slug = (body.slug ?? "").trim()
    const creatorId = (body.creatorId ?? "").trim().slice(0, CREATOR_ID_MAX_CHARS)
    if (!slug || !creatorId || BUILTIN_ROOM_IDS.has(slug)) return errorResponse("bad_request", 400)

    const room = await this.state.storage.get<Room>(`${ROOM_PREFIX}${slug}`)
    if (!room) return errorResponse("not_found", 404)
    if (room.closesAt !== undefined && Date.now() >= room.closesAt) {
      return errorResponse("closed", 410)
    }
    // 阶段 17 审阅修订：Worker 已统一鉴权（房主 verify-creator 或在房成员
    // has-member），成员改主题时带 viaMember:true 放行。该字段只信任内部
    // 调用（目录 DO 无公网入口，与 system:true 同一信任模型）。
    if (!body.viaMember) {
      if ((await this.state.storage.get<string>(`${CREATOR_PREFIX}${slug}`)) !== creatorId) {
        return errorResponse("forbidden", 403)
      }
    }

    let theme: RoomThemeId | undefined
    if (body.theme != null) {
      if (!isRoomThemeId(body.theme)) return errorResponse("invalid_theme", 400)
      theme = body.theme
    }
    const next: Room = { ...room }
    if (theme) next.theme = theme
    else delete next.theme
    await this.state.storage.put(`${ROOM_PREFIX}${slug}`, next)
    return new Response(null, { status: 204 })
  }

  /**
   * 房主身份校验（阶段 16）：Worker 转发 POST /verify-creator，
   * body { slug, creatorId }；命中 204，否则 403（房间不存在 404）。
   * 上传自定义背景走这里（图片本体不经过目录，直进 Room DO）。
   */
  private async verifyCreator(request: Request): Promise<Response> {
    let body: { slug?: string; creatorId?: string }
    try {
      body = JSON.parse(await request.text()) as typeof body
    } catch {
      return errorResponse("bad_request", 400)
    }
    const slug = (body.slug ?? "").trim()
    const creatorId = (body.creatorId ?? "").trim().slice(0, CREATOR_ID_MAX_CHARS)
    if (!slug || !creatorId || BUILTIN_ROOM_IDS.has(slug)) return errorResponse("bad_request", 400)
    if (!(await this.state.storage.get<Room>(`${ROOM_PREFIX}${slug}`))) {
      return errorResponse("not_found", 404)
    }
    if ((await this.state.storage.get<string>(`${CREATOR_PREFIX}${slug}`)) !== creatorId) {
      return errorResponse("forbidden", 403)
    }
    return new Response(null, { status: 204 })
  }

  private async occupancy(request: Request): Promise<Response> {
    let update: OccupancyUpdate
    try {
      update = JSON.parse(await request.text()) as OccupancyUpdate
    } catch {
      return errorResponse("bad_request", 400)
    }
    const slug = (update.slug ?? "").trim()
    if (!slug) return errorResponse("bad_request", 400)
    // 只接受内置房间或真实存在的自建房间，防目录被灌垃圾键
    if (!BUILTIN_ROOM_IDS.has(slug) && !(await this.validUserRoom(slug))) {
      return errorResponse("not_found", 404)
    }
    const count = Math.max(0, Math.min(9999, Math.floor(update.count)))
    await this.state.storage.put(`${OCC_PREFIX}${slug}`, count)
    // 成员快照（2026-12-01）：清洗后最多存 4 个；没人在房/没带就删键
    const membersKey = `${MEMBERS_PREFIX}${slug}`
    const rawMembers = Array.isArray(update.members) ? update.members : []
    const members = rawMembers
      .filter(
        (m): m is NonNullable<OccupancyUpdate["members"]>[number] =>
          !!m && isValidVisitorId(m.userId) && typeof m.displayName === "string" && m.displayName.trim() !== "",
      )
      .slice(0, 4)
      .map((m) => ({
        userId: m.userId,
        displayName: m.displayName.trim().slice(0, 40),
        ...(typeof m.countryCode === "string" && /^[A-Za-z]{2}$/.test(m.countryCode)
          ? { countryCode: m.countryCode.toUpperCase() }
          : {}),
      }))
    if (count > 0 && members.length > 0) {
      await this.state.storage.put(membersKey, members)
    } else {
      await this.state.storage.delete(membersKey)
    }
    return new Response(null, { status: 204 })
  }

  private async validUserRoom(slug: string): Promise<boolean> {
    return (await this.state.storage.get(`${ROOM_PREFIX}${slug}`)) !== undefined
  }

  /**
   * 翻译结果记账（阶段 12）：{ provider, ok, reason? }。只来自各 Room DO 的
   * 内部上报（Worker 不对外转发这条路由）；provider 限长防灌键，reason 限长
   * 且只存错误摘要（provider 抛错时本身不含消息原文）。
   */
  private async recordTranslateStats(request: Request): Promise<Response> {
    let body: { provider?: string; ok?: boolean; reason?: string }
    try {
      body = JSON.parse(await request.text()) as typeof body
    } catch {
      return errorResponse("bad_request", 400)
    }
    const provider = (body.provider ?? "").trim().slice(0, 64)
    if (!provider || typeof body.ok !== "boolean") return errorResponse("bad_request", 400)

    const date = easternDateKey()
    const key = `${TSTAT_PREFIX}${date}:${provider}`
    const counters = (await this.state.storage.get<{ ok: number; fail: number }>(key)) ?? {
      ok: 0,
      fail: 0,
    }
    if (body.ok) counters.ok += 1
    else counters.fail += 1
    await this.state.storage.put(key, counters)

    if (!body.ok) {
      const at = Date.now()
      const reason = (body.reason ?? "").slice(0, 120)
      const failKey = `${TFAIL_PREFIX}${date}:${String(at).padStart(16, "0")}:${crypto.randomUUID()}`
      await this.state.storage.put(failKey, { at, provider, reason })
      await this.trimFailures()
    }
    return new Response(null, { status: 204 })
  }

  /** 失败摘要只留最近 MAX_FAILURE_RECORDS 条，新的顶掉旧的。 */
  private async trimFailures(): Promise<void> {
    const entries = await this.state.storage.list<{ at: number; provider: string; reason: string }>(
      { prefix: TFAIL_PREFIX, reverse: true, limit: MAX_FAILURE_RECORDS + 1 },
    )
    const keys = [...entries.keys()]
    if (keys.length <= MAX_FAILURE_RECORDS) return
    await Promise.all(keys.slice(MAX_FAILURE_RECORDS).map((key) => this.state.storage.delete(key)))
  }

  /**
   * 导出翻译统计（阶段 12）：最近 STATS_DAYS 天按 provider 的成功/失败汇总
   * + 最近 MAX_FAILURE_RECORDS 条失败摘要（新的在前）。日界为美国东部时间。
   * Workers 请求数没有免费官方用量 API，容量对照写在 DEPLOY.md，不硬接。
   */
  private async translateStats(): Promise<Response> {
    const statEntries = await this.state.storage.list<{ ok: number; fail: number }>({
      prefix: TSTAT_PREFIX,
    })
    // days: { "2026-11-15": { "google-clients5": { ok, fail }, … }, … }
    const days: Record<string, Record<string, { ok: number; fail: number }>> = {}
    for (const [key, counters] of statEntries) {
      const rest = key.slice(TSTAT_PREFIX.length)
      const date = rest.slice(0, rest.indexOf(":"))
      const provider = rest.slice(rest.indexOf(":") + 1)
      if (!date || !provider) continue
      ;(days[date] ??= {})[provider] = counters
    }
    // 最近 STATS_DAYS 天（含今天，可能没数据——照列出来便于对照空档）
    const today = easternDateKey()
    const recentDates = new Set(
      [...Array(STATS_DAYS).keys()].map((i) => easternDateKey(Date.now() - i * 86_400_000)),
    )
    const sortedDays = Object.keys(days)
      .filter((date) => recentDates.has(date))
      .sort()
      .reverse()
      .map((date) => ({
        date,
        providers: days[date] ?? {},
        total: Object.values(days[date] ?? {}).reduce((sum, c) => sum + c.ok + c.fail, 0),
      }))
    // 今天还没有任何记录时也列一行空的，方便对照「当日还没流量」和「当日没失败」
    if (!sortedDays.some((d) => d.date === today)) {
      sortedDays.unshift({ date: today, providers: {}, total: 0 })
    }
    const failEntries = await this.state.storage.list<{
      at: number
      provider: string
      reason: string
    }>({ prefix: TFAIL_PREFIX, reverse: true, limit: MAX_FAILURE_RECORDS })
    const failures = [...failEntries.values()]
    return json({ today, timezone: "America/New_York", days: sortedDays, failures })
  }

  /** 删除已过期的自建房间记录（及其人数键、创建者键），返回剩余活跃数。 */
  private async purgeExpired(now: number): Promise<number> {
    const entries = await this.state.storage.list<Room>({ prefix: ROOM_PREFIX })
    const expired: Room[] = []
    for (const room of entries.values()) {
      if (room.closesAt !== undefined && now >= room.closesAt) expired.push(room)
    }
    if (expired.length > 0) {
      await Promise.all(
        expired.map((room) =>
          Promise.all([
            this.state.storage.delete(`${ROOM_PREFIX}${room.slug}`),
            this.state.storage.delete(`${OCC_PREFIX}${room.slug}`),
            this.state.storage.delete(`${CREATOR_PREFIX}${room.slug}`),
            // 阶段 18：心动私聊房的成员索引随房一并清理
            this.state.storage.delete(`${MROOM_PREFIX}${room.slug}`),
            // 阶段 21：氛围摘要随房清理
            this.state.storage.delete(`${VIBE_PREFIX}${room.slug}`),
            // 关房前提醒标记随房清理（2026-12-01）
            this.state.storage.delete(`${CLOSENOTE_PREFIX}${room.slug}`),
          ]),
        ),
      )
      // 房间过期连带删帖（2026-12-03）：附带该房间的动态一并移除，
      // 并给作者落一条系统通知（kind "post_removed"）
      await this.removePostsOf(expired.map((room) => room.slug))
    }
    return entries.size - expired.length
  }

  /**
   * 房间过期删帖（2026-12-03）：帖子带 roomRef 快照，房间失效后帖子的
   * 进房入口已死——用户拍板这类帖子直接删掉并通知作者。删帖同 feed-delete
   * 的清理路径（帖键 + 译文缓存键），每帖给作者写一条收件箱系统通知。
   * 只在 purgeExpired 真删了房间时才调用，常态零开销。
   */
  private async removePostsOf(slugs: string[]): Promise<void> {
    const slugSet = new Set(slugs)
    const posts = await this.state.storage.list<FeedPost>({ prefix: POST_PREFIX })
    for (const [key, post] of posts) {
      if (!post.room || !slugSet.has(post.room.slug)) continue
      await this.state.storage.delete(key)
      const trKeys = [
        ...(await this.state.storage.list({ prefix: `${POSTTR_PREFIX}${key.slice(POST_PREFIX.length)}:` })).keys(),
      ]
      if (trKeys.length > 0) await this.state.storage.delete(trKeys)
      if (isValidVisitorId(post.userId)) {
        await this.writeInboxEntry(post.userId, {
          kind: "post_removed",
          name: post.room.title,
        })
      }
    }
  }

  /**
   * 关房前提醒（2026-12-01）：自建房关闭前 5 分钟给房主发一条收件箱提醒
   * （kind "closing"，带 slug，消息页点击回到自己房间）。每房只发一次——
   * 提醒过就落 closenote 标记。闹钟编排在 alarm()；本方法只排最早的一次。
   */
  private async scheduleCloseAlarm(): Promise<void> {
    const now = Date.now()
    let next: number | null = null
    const rooms = await this.state.storage.list<Room>({ prefix: ROOM_PREFIX })
    for (const room of rooms.values()) {
      if (room.closesAt === undefined) continue
      const trigger = room.closesAt - CLOSE_WARN_MS
      if (trigger <= now) continue
      if (await this.state.storage.get(`${CLOSENOTE_PREFIX}${room.slug}`)) continue
      if (next === null || trigger < next) next = trigger
    }
    if (next === null) return
    const current = await this.state.storage.getAlarm()
    if (current === null || next < current - 1000) {
      await this.state.storage.setAlarm(next)
    }
  }

  /** 目录 DO 闹钟：到点的房发关房提醒，顺带清扫过期房并排下一轮。 */
  async alarm(): Promise<void> {
    const now = Date.now()
    // 过期房先清（也兜底懒清扫的空档）
    await this.purgeExpired(now)
    const rooms = await this.state.storage.list<Room>({ prefix: ROOM_PREFIX })
    let next: number | null = null
    for (const room of rooms.values()) {
      if (room.closesAt === undefined) continue
      if (room.closesAt <= now) continue
      const trigger = room.closesAt - CLOSE_WARN_MS
      const noteKey = `${CLOSENOTE_PREFIX}${room.slug}`
      if (trigger <= now) {
        // 到提醒窗口了：只发一次（标记先行，防止收件箱限流导致重发循环）
        if (!(await this.state.storage.get(noteKey))) {
          await this.state.storage.put(noteKey, now)
          const creatorId = await this.state.storage.get<string>(`${CREATOR_PREFIX}${room.slug}`)
          if (creatorId && isValidVisitorId(creatorId)) {
            await this.writeInboxEntry(creatorId, {
              kind: "closing",
              name: room.title,
              slug: room.slug,
            })
          }
        }
      } else if (!(await this.state.storage.get(noteKey)) && (next === null || trigger < next)) {
        next = trigger
      }
    }
    if (next !== null) await this.state.storage.setAlarm(next)
  }

  /**
   * 读滑动窗口内的时间戳（与 Room DO 的 loadWindow 同款）：窗口外的顺手删，
   * 存储只保留未过期记录，体积有界。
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

  /** 文本字段统一清洗：剥 HTML 标签与尖括号、按码点限长；空值返回 undefined。 */
  private cleanField(value: unknown, max: number): string | undefined {
    if (typeof value !== "string") return undefined
    const cleaned = value
      .trim()
      .replace(/<[^>]*>/g, "")
      .replace(/[<>]/g, "")
    const chars = [...cleaned].slice(0, max).join("")
    return chars || undefined
  }

  /**
   * 清洗全局档案（阶段 18）：Worker 已做头像审核编排，这里对全部字段再
   * 防御性清洗一遍（目录 DO 是最终落键处，不信任任何上游）。
   * avatar 只收预设色或过审 dataURL；avatarStatus = rejected 时绝不落图片。
   */
  private sanitizeGlobalProfile(
    visitorId: string,
    input: Partial<GlobalProfile>,
    /** 存量档案（可无）：isAi 只从存量继承，客户端输入写不进来。 */
    existing?: GlobalProfile | null,
  ): GlobalProfile {
    const profile: GlobalProfile = {
      visitorId,
      displayName: this.cleanField(input.displayName, 20) ?? "无名氏",
      avatarStatus: input.avatarStatus === "approved" || input.avatarStatus === "rejected" ? input.avatarStatus : "none",
      updatedAt: Date.now(),
    }
    if (existing?.isAi) profile.isAi = true
    const cc = typeof input.countryCode === "string" ? input.countryCode.trim().toUpperCase() : ""
    if (/^[A-Z]{2}$/.test(cc) && cc !== "XX" && cc !== "T1") profile.countryCode = cc
    if (typeof input.age === "number" && Number.isInteger(input.age) && input.age >= 13 && input.age <= 120) {
      profile.age = input.age
    }
    const gender = typeof input.gender === "string" ? input.gender.trim().toLowerCase() : ""
    if (gender === "male" || gender === "female" || gender === "other" || gender === "private") {
      profile.gender = gender
    }
    for (const [key, max] of [
      ["job", GLOBAL_FIELD_MAX.job],
      ["hobbies", GLOBAL_FIELD_MAX.hobbies],
      ["bio", GLOBAL_FIELD_MAX.bio],
      ["skills", MAX_SKILLS_CHARS],
      ["goals", MAX_GOALS_CHARS],
    ] as const) {
      const value = this.cleanField(input[key], max)
      if (value) profile[key] = value
    }
    // 头像：过审 dataURL 或预设色才落键；被拒的图片绝不落盘（隐私承诺）
    if (typeof input.avatar === "string" && input.avatar) {
      const isApprovedImage =
        profile.avatarStatus === "approved" &&
        input.avatar.length <= MAX_AVATAR_DATAURL_CHARS &&
        IMAGE_DATA_URL_PATTERN.test(input.avatar)
      if (isApprovedImage || isPresetAvatarColor(input.avatar)) {
        profile.avatar = input.avatar
      }
    }
    if (profile.avatarStatus === "rejected" && profile.avatar && profile.avatar.startsWith("data:image/")) {
      delete profile.avatar
    }
    // 背景墙原图（2026-12-02）：与头像同审，只随 approved 档案落盘；
    // Worker 编排已保证未审新图传不进来，这里再卡形状/大小/状态三道
    if (
      profile.avatarStatus === "approved" &&
      typeof input.heroImage === "string" &&
      input.heroImage.length <= MAX_HERO_IMAGE_CHARS &&
      IMAGE_DATA_URL_PATTERN.test(input.heroImage)
    ) {
      profile.heroImage = input.heroImage
    }
    return profile
  }

  /** GET /user：读全局档案，没有返回 { profile: null }（前端回退本地/房间档案）。 */
  private async getUser(visitorId: string): Promise<Response> {
    if (!isValidVisitorId(visitorId)) return errorResponse("bad_request", 400)
    const profile = await this.state.storage.get<GlobalProfile>(`${USER_PREFIX}${visitorId}`)
    return json({ profile: profile ?? null })
  }

  /** GET /avatar：当前生效头像原图（dataURL 原样）；预设色/没有 → null。 */
  private async getAvatar(visitorId: string): Promise<Response> {
    if (!isValidVisitorId(visitorId)) return errorResponse("bad_request", 400)
    const profile = await this.state.storage.get<GlobalProfile>(`${USER_PREFIX}${visitorId}`)
    const avatar = profile?.avatar?.startsWith("data:image/") ? profile.avatar : null
    return json({ avatar })
  }

  /** GET /user-photos：6 槽照片墙（整对象含描述 caption），缺槽为 null。 */
  private async getUserPhotos(visitorId: string): Promise<Response> {
    if (!isValidVisitorId(visitorId)) return errorResponse("bad_request", 400)
    const slots = await this.state.storage.list<GlobalPhoto>({
      prefix: `${PHOTO_PREFIX}${visitorId}:`,
    })
    const photos: Array<GlobalPhoto | null> = []
    for (let i = 0; i < MAX_PHOTOS; i += 1) {
      const photo = slots.get(`${PHOTO_PREFIX}${visitorId}:${i}`)
      photos.push(photo ?? null)
    }
    return json({ photos })
  }

  /** POST /me：写全局档案（字段已由 Worker 清洗 + 审核编排，这里再防一遍）。 */
  private async saveMe(request: Request): Promise<Response> {
    let body: { visitorId?: string; profile?: Partial<GlobalProfile> }
    try {
      body = JSON.parse(await request.text()) as typeof body
    } catch {
      return errorResponse("bad_request", 400)
    }
    const visitorId = (body.visitorId ?? "").trim()
    if (!isValidVisitorId(visitorId) || !body.profile) return errorResponse("bad_request", 400)
    // 读现存档案只为保留 isAi（管理员标记）：白名单清洗会重建对象，
    // 不带着存量走，用户下次改资料就会把官方 AI 标记洗掉
    const existing = await this.state.storage.get<GlobalProfile>(`${USER_PREFIX}${visitorId}`)
    const profile = this.sanitizeGlobalProfile(visitorId, body.profile, existing)
    await this.state.storage.put(`${USER_PREFIX}${visitorId}`, profile)
    return json({ profile })
  }

  /** POST /photo：照片墙单槽覆盖写/删除。限流 + 形状校验后落键。 */
  private async savePhoto(request: Request): Promise<Response> {
    let body: { visitorId?: string; index?: number; image?: string | null; caption?: string }
    try {
      body = JSON.parse(await request.text()) as typeof body
    } catch {
      return errorResponse("bad_request", 400)
    }
    const visitorId = (body.visitorId ?? "").trim()
    const index = body.index
    if (!isValidVisitorId(visitorId) || typeof index !== "number" || !Number.isInteger(index) || index < 0 || index >= MAX_PHOTOS) {
      return errorResponse("bad_request", 400)
    }
    // image 缺省（undefined）= 只改描述；null = 删除；字符串 = 上传/覆盖
    const image = body.image
    if (typeof image === "string") {
      if (image.length > MAX_PHOTO_CHARS || !IMAGE_DATA_URL_PATTERN.test(image)) {
        return errorResponse("bg_invalid", 400)
      }
    }
    const caption = this.cleanField(body.caption, MAX_PHOTO_CAPTION_CHARS)

    const now = Date.now()
    const rateKey = `${PHRATE_PREFIX}${visitorId}`
    const window = await this.loadWindow(rateKey, now, PHOTO_RATE_WINDOW_MS)
    if (window.length >= PHOTO_RATE_MAX) return errorResponse("rate_limited", 429)
    await this.state.storage.put(rateKey, [...window, now])

    const key = `${PHOTO_PREFIX}${visitorId}:${index}`
    if (image === null) {
      await this.state.storage.delete(key)
    } else if (image === undefined) {
      // 只改描述：槽必须已存在（保留原图，绝不凭空造照片）
      const existing = await this.state.storage.get<GlobalPhoto>(key)
      if (!existing) return errorResponse("bad_request", 400)
      await this.state.storage.put<GlobalPhoto>(key, { ...existing, ...(caption ? { caption } : {}), updatedAt: now })
    } else {
      await this.state.storage.put<GlobalPhoto>(key, { image, ...(caption ? { caption } : {}), updatedAt: now })
    }
    return new Response(null, { status: 204 })
  }

  /**
   * POST /me-delete：「换个身份」的隐私承诺（×5）：全局档案、照片墙 6 槽、
   * 收件箱与已读水位、参与中的私聊房成员索引、星币钱包（余额/打卡记录/
   * 流水，阶段 19A）全部删除。
   */
  private async deleteMe(request: Request): Promise<Response> {
    let body: { visitorId?: string }
    try {
      body = JSON.parse(await request.text()) as typeof body
    } catch {
      return errorResponse("bad_request", 400)
    }
    const visitorId = (body.visitorId ?? "").trim()
    if (!isValidVisitorId(visitorId)) return errorResponse("bad_request", 400)

    const deletions: Array<Promise<unknown>> = [
      this.state.storage.delete(`${USER_PREFIX}${visitorId}`),
      this.state.storage.delete(`${NOTIF_READ_PREFIX}${visitorId}`),
      this.state.storage.delete(`${MERATE_PREFIX}${visitorId}`),
      this.state.storage.delete(`${PHRATE_PREFIX}${visitorId}`),
      // 阶段 19A：星币钱包三类键随身份一起删（余额/打卡记录/流水）
      this.state.storage.delete(`${BAL_PREFIX}${visitorId}`),
      this.state.storage.delete(`${CHECKIN_PREFIX}${visitorId}`),
      // 阶段 23：累计打卡天数键一并删（隐私闭环）
      this.state.storage.delete(`${CDAYS_PREFIX}${visitorId}`),
    ]
    const balhist = await this.state.storage.list({ prefix: `${BALHIST_PREFIX}${visitorId}:` })
    for (const key of balhist.keys()) deletions.push(this.state.storage.delete(key))
    for (let i = 0; i < MAX_PHOTOS; i += 1) {
      deletions.push(this.state.storage.delete(`${PHOTO_PREFIX}${visitorId}:${i}`))
    }
    const notifs = await this.state.storage.list({ prefix: `${NOTIF_PREFIX}${visitorId}:` })
    for (const key of notifs.keys()) deletions.push(this.state.storage.delete(key))
    // 阶段 19B：关注双向键、收到的礼物/招呼、限流窗口与发帖计数键。
    // 保留我送出的礼物/招呼（存于别人名下，是对方收到的真实事件，
    // 快照名先例同 createdByName）。
    const myPrefixes = [FING_PREFIX, FER_PREFIX, GREET_PREFIX, GIFT_PREFIX]
    for (const prefix of myPrefixes) {
      const own = await this.state.storage.list({ prefix: `${prefix}${visitorId}:` })
      for (const key of own.keys()) deletions.push(this.state.storage.delete(key))
    }
    deletions.push(
      this.state.storage.delete(`${FRATE_PREFIX}${visitorId}`),
      this.state.storage.delete(`${GRATE_PREFIX}${visitorId}`),
      this.state.storage.delete(`${POSTDAY_PREFIX}${easternDateKey()}:${visitorId}`),
      this.state.storage.delete(`${POSTDAY_PREFIX}${easternDateKey(Date.now() - 86_400_000)}:${visitorId}`),
    )
    // 别人名下指向我的关注键：全局扫 fing:/fer: 尾段=me（键量=用户数×上限，
    // 当前小流量可接受，不做反向索引）
    for (const prefix of [FING_PREFIX, FER_PREFIX]) {
      const all = await this.state.storage.list({ prefix })
      for (const key of all.keys()) {
        if (key.endsWith(`:${visitorId}`)) deletions.push(this.state.storage.delete(key))
      }
    }
    // 自己发的帖子（全站 ≤300 条，全扫代价可控）
    const posts = await this.state.storage.list<FeedPost>({ prefix: POST_PREFIX })
    for (const [key, post] of posts) {
      if (post.userId === visitorId) deletions.push(this.state.storage.delete(key))
    }
    // 参与中的私聊房索引：只删索引（房间本身随 24 小时限时自然销毁）
    const mrooms = await this.state.storage.list<MRoomRecord>({ prefix: MROOM_PREFIX })
    for (const [key, record] of mrooms) {
      if (record.members.includes(visitorId)) deletions.push(this.state.storage.delete(key))
    }
    await Promise.all(deletions)
    return new Response(null, { status: 204 })
  }

  /**
   * 收件箱写入（阶段 18，阶段 19B 从 notify() 抽出供 gift/greet 共用）：
   * 每目标限流 10 条/分 → 清洗快照字段 → 落键 → 滚动保留 50 条。
   * 目标限流满时返回 null（调用方决定是否把失败上抛——greet/gift 的主
   * 操作已成功时通知丢了可以接受，greet 发起路径会先写通知再扣款避免
   * 孤儿扣款）。绝不生成假事件——调用方只传真实发生的事。
   */
  private async writeInboxEntry(
    targetId: string,
    entry: Partial<InboxEntry> & { kind: InboxEntry["kind"] },
  ): Promise<InboxEntry | null> {
    const now = Date.now()
    const rateKey = `${MERATE_PREFIX}${targetId}`
    const window = await this.loadWindow(rateKey, now, NOTIFY_RATE_WINDOW_MS)
    if (window.length >= NOTIFY_RATE_MAX) return null
    await this.state.storage.put(rateKey, [...window, now])

    const kind = entry.kind
    const id = `${String(now).padStart(16, "0")}:${crypto.randomUUID()}`
    const record: InboxEntry = {
      id,
      kind,
      at: now,
      // 发起者名字/国旗快照（2026-12-01 起 liked_you 也实名——产品负责人
      // 推翻匿名承诺；历史匿名条目 name 为空串，心动列表按 fromId 过滤）
      name: this.cleanField(entry.name, 20) ?? "",
      ...(typeof entry.countryCode === "string" && /^[A-Za-z]{2}$/.test(entry.countryCode)
        ? { countryCode: entry.countryCode.toUpperCase() }
        : {}),
      ...(kind === "match" && typeof entry.matchSlug === "string" && /^[a-z0-9]{1,64}$/.test(entry.matchSlug)
        ? { matchSlug: entry.matchSlug }
        : {}),
      ...(kind === "match" ? { matchWithName: this.cleanField(entry.matchWithName, 20) ?? "" } : {}),
      // 礼物（阶段 19B）：星币数只收三档白名单
      ...(kind === "gift" && typeof entry.amount === "number" && GIFT_AMOUNTS.includes(entry.amount)
        ? { amount: entry.amount }
        : {}),
      // 礼物/打招呼/心动/邀请/关注系列带发起者 visitorId（点开对方主页用），必须是合法 UUID
      //（2026-12-04 起 mention 也带：name = @ 你的那个人）
      ...((kind === "gift" ||
        kind === "greet" ||
        kind === "liked_you" ||
        kind === "invite" ||
        kind === "follow_in" ||
        kind === "follow_out" ||
        kind === "follow_post" ||
        kind === "follow_join" ||
        kind === "mention") &&
      typeof entry.fromId === "string" &&
      isValidVisitorId(entry.fromId)
        ? { fromId: entry.fromId }
        : {}),
      // 邀请/关房提醒/粉丝感知进房/@ 提及带目标房间 slug（消息页点击直接进房）
      ...((kind === "invite" ||
        kind === "closing" ||
        kind === "follow_room" ||
        kind === "follow_join" ||
        kind === "mention") &&
      typeof entry.slug === "string" && /^[a-z0-9]{1,64}$/.test(entry.slug)
        ? { slug: entry.slug }
        : {}),
      // @ 提及带房间标题快照（2026-12-04，文案「xx 在《房》@了你」）
      ...(kind === "mention" && typeof entry.room === "string" ? { room: this.cleanField(entry.room, 60) ?? "" } : {}),
      ...(kind === "greet"
        ? {
            greetId: typeof entry.greetId === "string" && /^[0-9]{16}:[0-9a-f-]{36}$/.test(entry.greetId)
              ? entry.greetId
              : "",
            greetText: this.cleanField(entry.greetText, GREET_MAX_CHARS) ?? "",
          }
        : {}),
    }
    await this.state.storage.put(`${NOTIF_PREFIX}${targetId}:${id}`, record)

    // 滚动保留最近 MAX_NOTIFS 条
    const entries = await this.state.storage.list<InboxEntry>({
      prefix: `${NOTIF_PREFIX}${targetId}:`,
      reverse: true,
      limit: MAX_NOTIFS + 1,
    })
    const keys = [...entries.keys()]
    if (keys.length > MAX_NOTIFS) {
      await Promise.all(keys.slice(MAX_NOTIFS).map((key) => this.state.storage.delete(key)))
    }
    return record
  }

  /**
   * POST /notify：Room DO 的 fire-and-forget 事件落收件箱（阶段 18）。
   * 只收白名单 kind（阶段 19B 加 gift/greet：礼物与打招呼也是真实事件）。
   */
  private async notify(request: Request): Promise<Response> {
    let body: { visitorId?: string; entry?: Partial<InboxEntry> }
    try {
      body = JSON.parse(await request.text()) as typeof body
    } catch {
      return errorResponse("bad_request", 400)
    }
    const visitorId = (body.visitorId ?? "").trim()
    const entry = body.entry
    const kind = entry?.kind
    if (
      !isValidVisitorId(visitorId) ||
      !entry ||
      (kind !== "visit" && kind !== "liked_you" && kind !== "match" && kind !== "gift" && kind !== "greet")
    ) {
      return errorResponse("bad_request", 400)
    }
    const written = await this.writeInboxEntry(visitorId, entry as Partial<InboxEntry> & { kind: InboxEntry["kind"] })
    if (!written) return errorResponse("rate_limited", 429)
    return new Response(null, { status: 204 })
  }

  /** GET /inbox：通知列表（最新在前）+ 未读数 + 我参与的心动私聊会话。 */
  private async inbox(visitorId: string): Promise<Response> {
    if (!isValidVisitorId(visitorId)) return errorResponse("bad_request", 400)
    const entries = await this.state.storage.list<InboxEntry>({
      prefix: `${NOTIF_PREFIX}${visitorId}:`,
      reverse: true,
      limit: MAX_NOTIFS,
    })
    const watermark = (await this.state.storage.get<number>(`${NOTIF_READ_PREFIX}${visitorId}`)) ?? 0
    let unread = 0
    for (const entry of entries.values()) {
      if (entry.at > watermark) unread += 1
    }
    const mrooms = await this.state.storage.list<MRoomRecord>({ prefix: MROOM_PREFIX })
    const conversations: MatchConversation[] = []
    for (const [slug, record] of [...mrooms].sort((a, b) => b[1].at - a[1].at)) {
      const idx = record.members.indexOf(visitorId)
      if (idx < 0) continue
      const other = idx === 0 ? 1 : 0
      conversations.push({
        slug,
        title: `${record.names[0]} ♥ ${record.names[1]}`,
        withName: record.names[other] ?? "",
        createdAt: record.at,
      })
    }
    const response: InboxResponse = { entries: [...entries.values()], unread, conversations }
    return json(response)
  }

  /**
   * GET /liked-you：「心动你的人」实名列表（2026-12-01）。从收件箱
   * liked_you 条目按发起者去重（同一人多条只留最新一条），新的在前。
   * 历史匿名条目没有 fromId，不出现；名字快照为空时给占位名。
   */
  private async likedYou(visitorId: string): Promise<Response> {
    if (!isValidVisitorId(visitorId)) return errorResponse("bad_request", 400)
    const entries = await this.state.storage.list<InboxEntry>({
      prefix: `${NOTIF_PREFIX}${visitorId}:`,
      reverse: true,
      limit: MAX_NOTIFS,
    })
    const seen = new Set<string>()
    const likers: LikedYouEntry[] = []
    for (const entry of entries.values()) {
      if (entry.kind !== "liked_you" || !entry.fromId || seen.has(entry.fromId)) continue
      seen.add(entry.fromId)
      likers.push({
        userId: entry.fromId,
        name: entry.name || "?",
        ...(entry.countryCode ? { countryCode: entry.countryCode } : {}),
        at: entry.at,
      })
    }
    const response: LikedYouResponse = { likers }
    return json(response)
  }

  /** POST /inbox-read：已读水位推到当前时刻（打开收件箱时调用）。 */
  private async markInboxRead(request: Request): Promise<Response> {
    let body: { visitorId?: string }
    try {
      body = JSON.parse(await request.text()) as typeof body
    } catch {
      return errorResponse("bad_request", 400)
    }
    const visitorId = (body.visitorId ?? "").trim()
    if (!isValidVisitorId(visitorId)) return errorResponse("bad_request", 400)
    await this.state.storage.put(`${NOTIF_READ_PREFIX}${visitorId}`, Date.now())
    return new Response(null, { status: 204 })
  }

  /**
   * 合成钱包态（阶段 19A）：余额（缺省 0）+ 打卡记录 + 最近流水。
   * streak 语义见 WalletState：今天已领含今天；未领但昨天打过则存续；
   * 断签显示 0，下次从第 1 天重计。
   */
  private async walletState(visitorId: string): Promise<WalletState> {
    const today = easternDateKey()
    const yesterday = easternDateKey(Date.now() - 86_400_000)
    const [balance, record, history] = await Promise.all([
      this.state.storage.get<number>(`${BAL_PREFIX}${visitorId}`),
      this.state.storage.get<CheckinRecord>(`${CHECKIN_PREFIX}${visitorId}`),
      this.state.storage.list<WalletHistoryEntry>({
        prefix: `${BALHIST_PREFIX}${visitorId}:`,
        reverse: true,
        limit: WALLET_HISTORY_READ,
      }),
    ])
    const claimedToday = record?.lastDay === today
    const carriedOver = record !== undefined && record.lastDay === yesterday
    const streak = claimedToday ? record?.streak ?? 0 : carriedOver ? record?.streak ?? 0 : 0
    return {
      balance: typeof balance === "number" && Number.isFinite(balance) ? balance : 0,
      streak,
      claimedToday,
      nextReward: claimedToday ? 0 : checkinReward(streak + 1),
      history: [...history.values()],
    }
  }

  /** GET /wallet：读钱包态，没有记录返回全零默认态。 */
  private async wallet(visitorId: string): Promise<Response> {
    if (!isValidVisitorId(visitorId)) return errorResponse("bad_request", 400)
    return json(await this.walletState(visitorId))
  }

  /** 钱包流水只留最近 MAX_BALHIST 条（checkin/credit/debit 共用的收口）。 */
  private async trimBalhist(visitorId: string): Promise<void> {
    const entries = await this.state.storage.list({
      prefix: `${BALHIST_PREFIX}${visitorId}:`,
      reverse: true,
      limit: MAX_BALHIST + 1,
    })
    const keys = [...entries.keys()]
    if (keys.length > MAX_BALHIST) {
      await Promise.all(keys.slice(MAX_BALHIST).map((key) => this.state.storage.delete(key)))
    }
  }

  /** 记一笔流水键（credit/debit 共用），滚动 trim 由调用方（trimBalhist）收口。 */
  private async putBalhist(
    id: string,
    now: number,
    delta: number,
    balanceAfter: number,
    reason: WalletReason,
  ): Promise<void> {
    const key = `${BALHIST_PREFIX}${id}:${String(now).padStart(16, "0")}:${crypto.randomUUID()}`
    await this.state.storage.put<WalletHistoryEntry>(key, {
      at: now,
      delta,
      balanceAfter,
      reason,
      day: easternDateKey(now),
    })
  }

  /**
   * 星币入账（阶段 19B 抽取）：余额 +delta、落流水、trim。全部在目录 DO
   * 单线程内完成，无跨 DO 转账；调用方负责业务校验。
   */
  private async credit(id: string, delta: number, reason: WalletReason, now = Date.now()): Promise<void> {
    const balance = ((await this.state.storage.get<number>(`${BAL_PREFIX}${id}`)) ?? 0) + delta
    await this.state.storage.put(`${BAL_PREFIX}${id}`, balance)
    await this.putBalhist(id, now, delta, balance, reason)
    await this.trimBalhist(id)
  }

  /**
   * 星币扣款（阶段 19B 抽取）：余额不足返回 null（调用方映射
   * insufficient_balance），足够则扣款 + 落流水（delta 为负）+ trim。
   */
  private async debit(
    id: string,
    amount: number,
    reason: WalletReason,
    now = Date.now(),
  ): Promise<number | null> {
    const balance = (await this.state.storage.get<number>(`${BAL_PREFIX}${id}`)) ?? 0
    if (balance < amount) return null
    const next = balance - amount
    await this.state.storage.put(`${BAL_PREFIX}${id}`, next)
    await this.putBalhist(id, now, -amount, next, reason)
    await this.trimBalhist(id)
    return next
  }

  /**
   * POST /checkin：每日打卡领星币（阶段 19A）。DO 单线程 + 先读后写的
   * check-then-write 天然原子：今日已领 409 already_claimed；奖励曲线与
   * 连续天数判定全在 shared/wallet.ts 纯函数（服务端美东日界兜底，1/天）。
   */
  private async checkin(request: Request): Promise<Response> {
    let body: { visitorId?: string }
    try {
      body = JSON.parse(await request.text()) as typeof body
    } catch {
      return errorResponse("bad_request", 400)
    }
    const visitorId = (body.visitorId ?? "").trim()
    if (!isValidVisitorId(visitorId)) return errorResponse("bad_request", 400)

    const now = Date.now()
    const today = easternDateKey(now)
    const yesterday = easternDateKey(now - 86_400_000)
    const record =
      (await this.state.storage.get<CheckinRecord>(`${CHECKIN_PREFIX}${visitorId}`)) ?? null
    if (record && record.lastDay === today) return errorResponse("already_claimed", 409)

    const streak = nextStreak(record, today, yesterday)
    const reward = checkinReward(streak)
    await this.state.storage.put<CheckinRecord>(`${CHECKIN_PREFIX}${visitorId}`, {
      lastDay: today,
      streak,
    })
    // 累计打卡天数（阶段 23）：每日一次成功领取才 +1，天然去重
    const checkinDays = ((await this.state.storage.get<number>(`${CDAYS_PREFIX}${visitorId}`)) ?? 0) + 1
    await this.state.storage.put(`${CDAYS_PREFIX}${visitorId}`, checkinDays)
    await this.credit(visitorId, reward, "checkin", now)
    return json({ ok: true, wallet: await this.walletState(visitorId) }, 201)
  }

  /**
   * GET /user-stats（阶段 23）：用户公开数字统计，纯数字无列表无流水
   * （公开安全，他人主页成就 tab 只显示数字）。DO 单实例，4 次 prefix
   * list 只取 size，成本可忽略；无档案用户返回全零默认态。
   */
  private async userStats(visitorId: string): Promise<Response> {
    if (!isValidVisitorId(visitorId)) return errorResponse("bad_request", 400)
    const today = easternDateKey()
    const yesterday = easternDateKey(Date.now() - 86_400_000)
    const [balance, record, checkinDays, greets, fans, gifts] = await Promise.all([
      this.state.storage.get<number>(`${BAL_PREFIX}${visitorId}`),
      this.state.storage.get<CheckinRecord>(`${CHECKIN_PREFIX}${visitorId}`),
      this.state.storage.get<number>(`${CDAYS_PREFIX}${visitorId}`),
      this.state.storage.list({ prefix: `${GREET_PREFIX}${visitorId}:`, limit: MAX_GREETS + 1 }),
      this.state.storage.list({ prefix: `${FER_PREFIX}${visitorId}:`, limit: MAX_FANS + 1 }),
      this.state.storage.list({ prefix: `${GIFT_PREFIX}${visitorId}:`, limit: MAX_GIFTS + 1 }),
    ])
    // streak 断签归零语义沿用 walletState（今天已领含今天；昨天打过存续；断签 0）
    const claimedToday = record?.lastDay === today
    const carriedOver = record !== undefined && record.lastDay === yesterday
    const checkinStreak = claimedToday || carriedOver ? record?.streak ?? 0 : 0
    return json({
      balance: typeof balance === "number" && Number.isFinite(balance) ? balance : 0,
      checkinStreak,
      checkinDays: typeof checkinDays === "number" && Number.isFinite(checkinDays) ? checkinDays : 0,
      greets: greets.size,
      fans: fans.size,
      gifts: gifts.size,
    } satisfies UserStats)
  }

  /**
   * GET /user-posts（2026-12-03 真实用户反馈）：按作者直查动态，不再依赖
   * 「全站最新 50 条」窗口——帖子掉出窗口后他人主页动态 tab 就看不见了。
   * 全站帖子 ≤MAX_POSTS 条，全扫后按作者过滤（与注销清理同口径，代价可控），
   * 最新在前最多 30 条；不带翻译（feedList 的渐进翻译缓存按作者维度复用
   * 不了，先原文展示，FeedCard 自带查看原文兜底）。
   */
  private async userPosts(visitorId: string): Promise<Response> {
    if (!isValidVisitorId(visitorId)) return errorResponse("bad_request", 400)
    const entries = await this.state.storage.list<FeedPost>({
      prefix: POST_PREFIX,
      reverse: true,
      limit: MAX_POSTS,
    })
    const posts = [...entries.values()].filter((post) => post.userId === visitorId).slice(0, 30)
    return json({ posts } satisfies FeedResponse)
  }

  // ── 关注体系 / 动态 / 礼物 / 打招呼（阶段 19B）────────────────────

  /** 国旗快照清洗：两位字母大写，识别失败不带（与档案 sanitize 同口径）。 */
  private snapshotCountry(value: unknown): string | undefined {
    if (typeof value !== "string") return undefined
    const cc = value.trim().toUpperCase()
    return /^[A-Z]{2}$/.test(cc) && cc !== "XX" && cc !== "T1" ? cc : undefined
  }

  /**
   * POST /follow：单向关注（无需同意），fing/fer 双键族同值双写。
   * AI 伙伴与非法 id 过不了 UUID 校验；重复关注 already_following；
   * 关注上限 MAX_FOLLOWING=200（满了按限流拒绝）。
   */
  private async follow(request: Request): Promise<Response> {
    let body: { followerId?: string; followeeId?: string; name?: string; countryCode?: string }
    try {
      body = JSON.parse(await request.text()) as typeof body
    } catch {
      return errorResponse("bad_request", 400)
    }
    const followerId = (body.followerId ?? "").trim()
    const followeeId = (body.followeeId ?? "").trim()
    if (!isValidVisitorId(followerId) || !isValidVisitorId(followeeId)) {
      return errorResponse("bad_request", 400)
    }
    if (followerId === followeeId) return errorResponse("self_action", 400)

    const now = Date.now()
    const rateKey = `${FRATE_PREFIX}${followerId}`
    const window = await this.loadWindow(rateKey, now, FOLLOW_RATE_WINDOW_MS)
    if (window.length >= FOLLOW_RATE_MAX) return errorResponse("rate_limited", 429)
    await this.state.storage.put(rateKey, [...window, now])

    const fingKey = `${FING_PREFIX}${followerId}:${followeeId}`
    if (await this.state.storage.get(fingKey)) return errorResponse("already_following", 409)
    // 关注黑名单（2026-12-03）：被关注人「不允许 xx 关注」过的一律拒
    if (await this.state.storage.get(`${BLOCK_PREFIX}${followeeId}:${followerId}`)) {
      return errorResponse("follow_blocked", 403)
    }
    const mine = await this.state.storage.list({ prefix: `${FING_PREFIX}${followerId}:` })
    if (mine.size >= MAX_FOLLOWING) return errorResponse("rate_limited", 429)
    // 对方粉丝上限（防把别人灌成 500+ 粉的垃圾 magnet）
    const theirs = await this.state.storage.list({ prefix: `${FER_PREFIX}${followeeId}:` })
    if (theirs.size >= MAX_FANS) return errorResponse("rate_limited", 429)

    const record: FollowRecord = {
      at: now,
      name: this.cleanField(body.name, 20) ?? "无名氏",
      ...(this.snapshotCountry(body.countryCode) ? { countryCode: this.snapshotCountry(body.countryCode) } : {}),
    }
    await Promise.all([
      this.state.storage.put<FollowRecord>(fingKey, record),
      this.state.storage.put<FollowRecord>(`${FER_PREFIX}${followeeId}:${followerId}`, record),
    ])
    // 双方通知（2026-12-03，产品拍板）：被关注人收「xx 关注了你」，
    // 关注人收「你已关注 xx」确认。名字用全局档案现值（快照兜底）。
    const followeeProfile = await this.state.storage.get<GlobalProfile>(`${USER_PREFIX}${followeeId}`)
    await this.writeInboxEntry(followeeId, {
      kind: "follow_in",
      name: record.name,
      fromId: followerId,
      ...(record.countryCode ? { countryCode: record.countryCode } : {}),
    })
    await this.writeInboxEntry(followerId, {
      kind: "follow_out",
      name: followeeProfile?.displayName ?? "对方",
      fromId: followeeId,
    })
    return new Response(null, { status: 204 })
  }

  /**
   * POST /block（2026-12-03 关注黑名单）：me「不允许 target 关注我」。
   * 拉黑即解除对方对我的关注（fing/fer 双键族一起删）；解除只删 blk 键，
   * 不恢复旧关注（要重新关注）。
   */
  private async block(request: Request): Promise<Response> {
    let body: { me?: string; target?: string; blocked?: boolean }
    try {
      body = JSON.parse(await request.text()) as typeof body
    } catch {
      return errorResponse("bad_request", 400)
    }
    const me = (body.me ?? "").trim()
    const target = (body.target ?? "").trim()
    if (!isValidVisitorId(me) || !isValidVisitorId(target)) return errorResponse("bad_request", 400)
    if (me === target) return errorResponse("self_action", 400)
    const key = `${BLOCK_PREFIX}${me}:${target}`
    if (body.blocked === false) {
      await this.state.storage.delete(key)
      return json({ ok: true })
    }
    await this.state.storage.put(key, Date.now())
    const fingKey = `${FING_PREFIX}${target}:${me}`
    if (await this.state.storage.get(fingKey)) {
      await Promise.all([
        this.state.storage.delete(fingKey),
        this.state.storage.delete(`${FER_PREFIX}${me}:${target}`),
      ])
    }
    return json({ ok: true }, 201)
  }

  /**
   * 粉丝感知 fan-out（2026-12-03）：给 userId 的全部粉丝落一条收件箱通知。
   * 用 waitUntil 包着调用（帖子/建房/进房主路径不等它）；单个粉丝限流满
   * 只丢该条通知，不影响其余粉丝。
   */
  private fanOutToFollowers(
    userId: string,
    entry: () => Partial<InboxEntry> & { kind: InboxEntry["kind"] },
  ): void {
    const prefix = `${FER_PREFIX}${userId}:`
    this.state.waitUntil(
      this.state.storage
        .list({ prefix, limit: MAX_FANS })
        .then((fans) =>
          Promise.all(
            [...fans.keys()].map((key) => {
              const fanId = key.slice(prefix.length)
              if (!isValidVisitorId(fanId)) return Promise.resolve()
              return this.writeInboxEntry(fanId, entry())
            }),
          ),
        )
        .catch((error) => console.error("[fans] 粉丝感知通知失败", error)),
    )
  }

  /**
   * POST /notify-fans（2026-12-03）：Room DO fire-and-forget 上报「xx 进房了」，
   * fan-out 给粉丝（kind follow_join，点击直接进房）。
   */
  private async notifyFans(request: Request): Promise<Response> {
    let body: { userId?: string; name?: string; slug?: string }
    try {
      body = JSON.parse(await request.text()) as typeof body
    } catch {
      return errorResponse("bad_request", 400)
    }
    const userId = (body.userId ?? "").trim()
    const name = this.cleanField(body.name, 20)
    const slug = (body.slug ?? "").trim()
    if (!isValidVisitorId(userId) || !name || !/^[a-z0-9]{1,64}$/.test(slug)) {
      return errorResponse("bad_request", 400)
    }
    this.fanOutToFollowers(userId, () => ({ kind: "follow_join", name, fromId: userId, slug }))
    return json({ ok: true }, 201)
  }

  /**
   * POST /notify-mention（2026-12-04）：Room DO 上报「xx 在房间被 @ 了」
   * （被 @ 的人当前不在房），落 kind mention 收件箱条目（带房间 slug 与
   * 标题快照，点击回房间）。是否真的被 @ 由 Room DO 判定（名单 = 本房
   * 留过档案的人），这里只做形状校验 + 落库；writeInboxEntry 自带 merate
   * 限流防刷屏。房间查不到（过期删掉）就只发 slug，标题留空兜底。
   */
  private async notifyMention(request: Request): Promise<Response> {
    let body: { userId?: string; fromName?: string; slug?: string }
    try {
      body = JSON.parse(await request.text()) as typeof body
    } catch {
      return errorResponse("bad_request", 400)
    }
    const userId = (body.userId ?? "").trim()
    const fromName = this.cleanField(body.fromName, 20)
    const slug = (body.slug ?? "").trim()
    if (!isValidVisitorId(userId) || !fromName || !/^[a-z0-9]{1,64}$/.test(slug)) {
      return errorResponse("bad_request", 400)
    }
    const room = await this.state.storage.get<Room>(`${ROOM_PREFIX}${slug}`)
    // 官方内置房不在 room: 存储（lobby/travel/food/…），标题从共享表兜底
    const title =
      room?.title ?? BUILTIN_ROOMS.find((r) => r.slug === slug)?.title ?? slug
    await this.writeInboxEntry(userId, {
      kind: "mention",
      name: fromName,
      slug,
      room: title,
    })
    return json({ ok: true }, 201)
  }

  /** POST /unfollow：双向删键；本来就没关注 → not_following。 */
  private async unfollow(request: Request): Promise<Response> {
    let body: { followerId?: string; followeeId?: string }
    try {
      body = JSON.parse(await request.text()) as typeof body
    } catch {
      return errorResponse("bad_request", 400)
    }
    const followerId = (body.followerId ?? "").trim()
    const followeeId = (body.followeeId ?? "").trim()
    if (!isValidVisitorId(followerId) || !isValidVisitorId(followeeId)) {
      return errorResponse("bad_request", 400)
    }
    const fingKey = `${FING_PREFIX}${followerId}:${followeeId}`
    if (!(await this.state.storage.get(fingKey))) return errorResponse("not_following", 404)
    await Promise.all([
      this.state.storage.delete(fingKey),
      this.state.storage.delete(`${FER_PREFIX}${followeeId}:${followerId}`),
    ])
    return new Response(null, { status: 204 })
  }

  /** GET /buddies：我关注的人 + 关注我的人（各前 50，新的在前）。
   *  fans 行带 blocked 标记（2026-12-03 关注黑名单），粉丝列表行内可解除。 */
  private async buddies(me: string): Promise<Response> {
    if (!isValidVisitorId(me)) return errorResponse("bad_request", 400)
    const toEntries = async (prefix: string): Promise<FollowEntry[]> => {
      const entries = await this.state.storage.list<FollowRecord>({
        prefix,
        reverse: true,
        limit: BUDDIES_READ,
      })
      return [...entries].map(([key, record]) => ({
        userId: key.slice(prefix.length),
        name: record.name,
        ...(record.countryCode ? { countryCode: record.countryCode } : {}),
        at: record.at,
      }))
    }
    const following = await toEntries(`${FING_PREFIX}${me}:`)
    const fans = await toEntries(`${FER_PREFIX}${me}:`)
    // 拉黑名单一次读齐（前缀 = 我名下的 blk 键，量 = 拉黑人数）
    const blocks = await this.state.storage.list({ prefix: `${BLOCK_PREFIX}${me}:` })
    if (blocks.size > 0) {
      const blockedSet = new Set([...blocks.keys()].map((key) => key.slice(`${BLOCK_PREFIX}${me}:`.length)))
      for (const fan of fans) {
        if (blockedSet.has(fan.userId)) fan.blocked = true
      }
    }
    const response: BuddiesResponse = { following, fans }
    return json(response)
  }

  /**
   * GET /discover：全站用户列表（阶段 25）。全局档案键全量扫一遍
   * （目录 DO 单实例，量级 = 注册过档案的用户数，一次 list 可承受），
   * displayName 非空的按 updatedAt 降序取前 limit（默认/上限 200）。
   * 脱敏：绝不回传头像 dataURL（avatar 仅预设色时带，其余客户端 seed 色块）；
   * bio 裁 120 字快照。
   */
  /**
   * GET /discover?limit=&lang=：搭子页全站用户列表（档案 updatedAt 降序）。
   * 2026-12-01 起带 lang 时把简介按观察者语言翻译（translatedBio），名字
   * 保持本人原名不动；缓存 biotr:{userId}:{lang}，原文改动自动重翻。
   */
  private async discover(limitRaw: string, langRaw: string): Promise<Response> {
    const parsed = Number.parseInt(limitRaw, 10)
    const limit = Number.isInteger(parsed) && parsed > 0 ? Math.min(parsed, 200) : 200
    const lang = langRaw.trim().toLowerCase()
    const profiles = await this.state.storage.list<GlobalProfile>({ prefix: USER_PREFIX })
    const sorted = [...profiles.values()]
      .filter((profile) => profile.displayName.length > 0)
      .sort((a, b) => b.updatedAt - a.updatedAt)
    const users: DiscoverUser[] = sorted.slice(0, limit).map((profile) => ({
      userId: profile.visitorId,
      name: profile.displayName,
      ...(profile.countryCode ? { countryCode: profile.countryCode } : {}),
      ...(profile.gender ? { gender: profile.gender } : {}),
      ...(typeof profile.age === "number" ? { age: profile.age } : {}),
      ...(profile.bio ? { bio: profile.bio.slice(0, 120) } : {}),
      ...(profile.avatar && isPresetAvatarColor(profile.avatar) ? { avatar: profile.avatar } : {}),
      // 上传头像只给标记，图片本体走 /api/user/{id}/avatar 懒加载（列表 JSON 保持轻）
      ...(profile.avatar?.startsWith("data:image/") ? { hasAvatar: true } : {}),
    }))

    if (/^[a-z]{2,3}(-[a-z0-9-]{1,8}){0,2}$/.test(lang)) {
      const withBio = users.filter((user) => user.bio)
      const translated = await this.translateCached(
        withBio.map((user) => ({ cacheKey: `${BIOTR_PREFIX}${user.userId}:${lang}`, text: user.bio as string })),
        lang,
      )
      for (const user of withBio) {
        const text = translated.get(`${BIOTR_PREFIX}${user.userId}:${lang}`)
        if (text) user.translatedBio = text
      }
    }
    return json({ users } satisfies DiscoverResponse)
  }

  /**
   * GET /my-rooms?visitorId=：发帖附房间的候选列表——「我建的、生命期内」的
   * 自建房（2026-12-01）。新近创建的在前，附 slug+标题+关闭时间。
   */
  private async myRooms(visitorId: string): Promise<Response> {
    if (!isValidVisitorId(visitorId)) return errorResponse("bad_request", 400)
    const creators = await this.state.storage.list<string>({ prefix: CREATOR_PREFIX })
    const rooms: MyRoomsEntry[] = []
    const now = Date.now()
    for (const [key, creatorId] of creators) {
      if (creatorId !== visitorId) continue
      const slug = key.slice(CREATOR_PREFIX.length)
      const room = await this.state.storage.get<Room>(`${ROOM_PREFIX}${slug}`)
      if (!room || (room.closesAt !== undefined && now >= room.closesAt)) continue
      rooms.push({ slug: room.slug, title: room.title, closesAt: room.closesAt ?? now })
    }
    rooms.sort((a, b) => b.closesAt - a.closesAt)
    return json({ rooms } satisfies MyRoomsResponse)
  }

  /** GET /rel?visitorId=&target=：操作条状态——我是否关注了 target。 */
  private async relationship(me: string, target: string): Promise<Response> {
    if (!isValidVisitorId(me) || !isValidVisitorId(target)) return errorResponse("bad_request", 400)
    const following = (await this.state.storage.get(`${FING_PREFIX}${me}:${target}`)) !== undefined
    return json({ following })
  }

  /**
   * GET /feed?lang=：全站帖子流（最新在前，最多 50 条，纯时间序无推荐算法）。
   * 2026-12-01 起带 lang 参数时按观察者语言翻译正文（AI 管理员五人组帖子
   * 各种母语，观察者应一律看到自己语言的版本，与聊天同款体验）：
   * - 缓存 posttr:{postId}:{lang}，空串哨兵 = 原文已是目标语言；
   * - 译文与原文相同也归为哨兵（无需翻译）；失败不缓存，下次请求重试；
   * - 单请求最多新翻译 FEED_TR_MAX_PER_READ 条（免费层子请求上限），
   *   其余本轮给原文、后续请求渐进补齐。
   */
  private async feedList(request: Request): Promise<Response> {
    const entries = await this.state.storage.list<FeedPost>({
      prefix: POST_PREFIX,
      reverse: true,
      limit: FEED_READ,
    })
    const posts = [...entries.values()]
    const lang = (new URL(request.url).searchParams.get("lang") ?? "").trim().toLowerCase()
    if (!/^[a-z]{2,3}(-[a-z0-9-]{1,8}){0,2}$/.test(lang)) {
      return json({ posts } satisfies FeedResponse)
    }

    const translated = await this.translateCached(
      posts.map((post) => ({ cacheKey: `${POSTTR_PREFIX}${post.id}:${lang}`, text: post.text })),
      lang,
    )

    // 头像懒加载标记（2026-12-01）：快照只存预设色，上传头像按档案补 hasAvatar
    // （发帖后才传头像的人——如 AI 管理员组——动态里也能显示真头像）。
    // 同 DO 内 get 不算子请求；逐条读（批量 get 数组入参在 runtime 里拿不到值）。
    const hasAvatarById = new Map<string, boolean>()
    for (const post of posts) {
      if (post.avatar || hasAvatarById.has(post.userId)) continue
      const profile = await this.state.storage.get<GlobalProfile>(`${USER_PREFIX}${post.userId}`)
      hasAvatarById.set(post.userId, profile?.avatar?.startsWith("data:image/") === true)
    }

    const response: FeedResponse = {
      posts: posts.map((post) => {
        const text = translated.get(`${POSTTR_PREFIX}${post.id}:${lang}`)
        const hasAvatar = !post.avatar && hasAvatarById.get(post.userId) === true
        return {
          ...post,
          ...(text ? { translatedText: text } : {}),
          ...(hasAvatar ? { hasAvatar: true } : {}),
        }
      }),
    }
    return json(response)
  }

  /**
   * POST /feed：发帖。正文 ≤280 字 + findSpam；每日限 5 帖（美东日界，
   * 写时顺手删前一日计数键）；每日前 3 帖各奖 +2✦（credit post_bonus）。
   * 全站滚动保留 300 条；avatar 只在预设色时落盘（绝不存 dataURL）。
   * 配图（2026-12-01 发布页）：最多 4 张压缩 dataURL，单张 ≤300k 字符，
   * 只查形状不过 AI 审核（与照片墙 POST /api/me/photo 同底线）。
   */
  private async feedPost(request: Request): Promise<Response> {
    let body: {
      visitorId?: string
      name?: string
      countryCode?: string
      gender?: string
      avatar?: string
      text?: string
      images?: unknown
      roomSlug?: string
    }
    try {
      body = JSON.parse(await request.text()) as typeof body
    } catch {
      return errorResponse("bad_request", 400)
    }
    const visitorId = (body.visitorId ?? "").trim()
    if (!isValidVisitorId(visitorId)) return errorResponse("bad_request", 400)
    const text = this.cleanField(body.text, POST_MAX_CHARS)
    if (!text) return errorResponse("bad_request", 400)
    if (findSpam(text)) return errorResponse("filtered", 400)
    // 配图：形状校验（data:image/ 前缀 + 长度上限），超限整组丢弃不 500
    const rawImages = Array.isArray(body.images) ? body.images : []
    const images = rawImages
      .filter(
        (img): img is string =>
          typeof img === "string" &&
          img.startsWith("data:image/") &&
          img.length <= POST_IMAGE_MAX_CHARS,
      )
      .slice(0, POST_IMAGE_MAX_COUNT)

    const now = Date.now()
    const today = easternDateKey(now)
    const dayKey = `${POSTDAY_PREFIX}${today}:${visitorId}`
    const count = (await this.state.storage.get<number>(dayKey)) ?? 0
    if (count >= POST_DAILY_LIMIT) return errorResponse("daily_limit", 429)
    const rewarded = count < POST_BONUS_DAILY

    // 附带房间（2026-12-01）：必须是「发帖人自己建的、还在生命期内」的自建房，
    // 校验通过后只存 slug+标题快照（房间关了帖子仍在，进房由前端兜底提示）。
    let roomRef: FeedRoomRef | undefined
    const roomSlug = typeof body.roomSlug === "string" ? body.roomSlug.trim() : ""
    if (roomSlug) {
      if (!/^[a-z0-9]{3,16}$/.test(roomSlug)) return errorResponse("bad_request", 400)
      const room = await this.state.storage.get<Room>(`${ROOM_PREFIX}${roomSlug}`)
      if (!room || (room.closesAt !== undefined && Date.now() >= room.closesAt)) {
        return errorResponse("not_found", 404)
      }
      if ((await this.state.storage.get<string>(`${CREATOR_PREFIX}${roomSlug}`)) !== visitorId) {
        return errorResponse("forbidden", 403)
      }
      roomRef = { slug: roomSlug, title: room.title, closesAt: room.closesAt ?? now + 86_400_000 }
    }

    const id = `${String(now).padStart(16, "0")}:${crypto.randomUUID()}`
    const avatar = typeof body.avatar === "string" && isPresetAvatarColor(body.avatar) ? body.avatar : undefined
    const post: FeedPost = {
      id,
      userId: visitorId,
      name: this.cleanField(body.name, 20) ?? "无名氏",
      ...(this.snapshotCountry(body.countryCode) ? { countryCode: this.snapshotCountry(body.countryCode) } : {}),
      // 性别快照（2026-12-01 帖头性别符号用）：只收合法值
      ...(body.gender === "male" || body.gender === "female" || body.gender === "other"
        ? { gender: body.gender }
        : {}),
      ...(avatar ? { avatar } : {}),
      text,
      ...(images.length > 0 ? { images } : {}),
      ...(roomRef ? { room: roomRef } : {}),
      at: now,
    }
    await this.state.storage.put<FeedPost>(`${POST_PREFIX}${id}`, post)
    await this.state.storage.put(dayKey, count + 1)
    // 顺手删前一日发帖计数键（美东日界滚动，仿 modQuota）
    await this.state.storage.delete(`${POSTDAY_PREFIX}${easternDateKey(now - 86_400_000)}:${visitorId}`)

    // 滚动保留全站最近 MAX_POSTS 条；被顶掉的帖子顺手清掉它的译文缓存
    const entries = await this.state.storage.list({ prefix: POST_PREFIX, reverse: true, limit: MAX_POSTS + 1 })
    const keys = [...entries.keys()]
    if (keys.length > MAX_POSTS) {
      for (const key of keys.slice(MAX_POSTS)) {
        await this.state.storage.delete(key)
        const trKeys = [
          ...(await this.state.storage.list({ prefix: `${POSTTR_PREFIX}${key.slice(POST_PREFIX.length)}:` })).keys(),
        ]
        if (trKeys.length > 0) await this.state.storage.delete(trKeys)
      }
    }

    if (rewarded) await this.credit(visitorId, POST_BONUS_AMOUNT, "post_bonus", now)
    // 粉丝感知（2026-12-03）：新帖给粉丝落通知（kind follow_post，点击进作者主页）
    this.fanOutToFollowers(visitorId, () => ({
      kind: "follow_post",
      name: post.name,
      fromId: visitorId,
      ...(post.countryCode ? { countryCode: post.countryCode } : {}),
    }))
    return json({ ok: true, post, rewarded }, 201)
  }

  /** POST /feed-delete：删自己的帖；别人帖 forbidden，帖不存在 not_found。 */
  private async feedDelete(request: Request): Promise<Response> {
    let body: { visitorId?: string; postId?: string }
    try {
      body = JSON.parse(await request.text()) as typeof body
    } catch {
      return errorResponse("bad_request", 400)
    }
    const visitorId = (body.visitorId ?? "").trim()
    const postId = (body.postId ?? "").trim()
    if (!isValidVisitorId(visitorId) || !/^[0-9]{16}:[0-9a-f-]{36}$/.test(postId)) {
      return errorResponse("bad_request", 400)
    }
    const key = `${POST_PREFIX}${postId}`
    const post = await this.state.storage.get<FeedPost>(key)
    if (!post) return errorResponse("not_found", 404)
    if (post.userId !== visitorId) return errorResponse("forbidden", 403)
    await this.state.storage.delete(key)
    return new Response(null, { status: 204 })
  }

  /**
   * POST /feed-edit（2026-12-02）：编辑自己的帖（更新原帖，不发新帖）。
   * 可改正文 / 配图 / 附房间；不占用每日发帖限额、不发奖；`at` 保持原值
   * （编辑不把帖子顶到最前）。正文改动后按前缀清掉该帖全部译文缓存，
   * 下次 feedList 按新原文重译。roomSlug 空串 = 移除附带房间。
   */
  private async feedEdit(request: Request): Promise<Response> {
    let body: { visitorId?: string; postId?: string; text?: string; images?: unknown; roomSlug?: string }
    try {
      body = JSON.parse(await request.text()) as typeof body
    } catch {
      return errorResponse("bad_request", 400)
    }
    const visitorId = (body.visitorId ?? "").trim()
    const postId = (body.postId ?? "").trim()
    if (!isValidVisitorId(visitorId) || !/^[0-9]{16}:[0-9a-f-]{36}$/.test(postId)) {
      return errorResponse("bad_request", 400)
    }
    const key = `${POST_PREFIX}${postId}`
    const post = await this.state.storage.get<FeedPost>(key)
    if (!post) return errorResponse("not_found", 404)
    if (post.userId !== visitorId) return errorResponse("forbidden", 403)

    const text = this.cleanField(body.text, POST_MAX_CHARS)
    if (!text) return errorResponse("bad_request", 400)
    if (findSpam(text)) return errorResponse("filtered", 400)
    // 配图：与发帖同款形状校验（可整组清空）
    const rawImages = Array.isArray(body.images) ? body.images : []
    const images = rawImages
      .filter(
        (img): img is string =>
          typeof img === "string" && img.startsWith("data:image/") && img.length <= POST_IMAGE_MAX_CHARS,
      )
      .slice(0, POST_IMAGE_MAX_COUNT)

    // 附房间：空串/缺省 = 移除；给 slug 则与发帖同款三重校验（存在/生命期内/本人建）
    let roomRef: FeedRoomRef | undefined
    const roomSlug = typeof body.roomSlug === "string" ? body.roomSlug.trim() : ""
    if (roomSlug) {
      if (!/^[a-z0-9]{3,16}$/.test(roomSlug)) return errorResponse("bad_request", 400)
      const room = await this.state.storage.get<Room>(`${ROOM_PREFIX}${roomSlug}`)
      if (!room || (room.closesAt !== undefined && Date.now() >= room.closesAt)) {
        return errorResponse("not_found", 404)
      }
      if ((await this.state.storage.get<string>(`${CREATOR_PREFIX}${roomSlug}`)) !== visitorId) {
        return errorResponse("forbidden", 403)
      }
      roomRef = { slug: roomSlug, title: room.title, closesAt: room.closesAt ?? Date.now() + 86_400_000 }
    }

    const next: FeedPost = {
      ...post,
      text,
      ...(images.length > 0 ? { images } : {}),
      ...(roomRef ? { room: roomRef } : {}),
    }
    if (images.length === 0) delete next.images
    if (!roomRef) delete next.room
    await this.state.storage.put<FeedPost>(key, next)

    // 正文变了，旧译文全部作废（哨兵与各语言缓存一起清）
    const trKeys = [
      ...(await this.state.storage.list({ prefix: `${POSTTR_PREFIX}${postId}:` })).keys(),
    ]
    if (trKeys.length > 0) await this.state.storage.delete(trKeys)

    return json({ ok: true, post: next })
  }

  /** GET /gifts?visitorId=：我收到的礼物（主页礼物段，前 20 条，新的在前）。 */
  private async gifts(me: string): Promise<Response> {
    if (!isValidVisitorId(me)) return errorResponse("bad_request", 400)
    const entries = await this.state.storage.list<GiftRecord>({
      prefix: `${GIFT_PREFIX}${me}:`,
      reverse: true,
      limit: GIFTS_READ,
    })
    return json({ gifts: [...entries.values()] })
  }

  /**
   * POST /gift：送礼三档 5/20/100。2026-12-03 道具化改版：只扣送礼人
   * N✦，收礼人得实物道具（gift 键，不再自动到账）——按原价卖出才变现
   * （/gift-sell），送礼扣款 = 卖礼所得，星币全程守恒。debit 失败 =
   * insufficient_balance 且零副作用；成功后落 gift 键（按收礼人滚动
   * 50 条）+ 收件箱 gift 通知。全在 DO 单线程内完成。
   */
  private async gift(request: Request): Promise<Response> {
    let body: { fromId?: string; toId?: string; amount?: number; fromName?: string }
    try {
      body = JSON.parse(await request.text()) as typeof body
    } catch {
      return errorResponse("bad_request", 400)
    }
    const fromId = (body.fromId ?? "").trim()
    const toId = (body.toId ?? "").trim()
    const amount = body.amount
    if (!isValidVisitorId(fromId) || !isValidVisitorId(toId)) return errorResponse("bad_request", 400)
    if (fromId === toId) return errorResponse("self_action", 400)
    if (typeof amount !== "number" || !GIFT_AMOUNTS.includes(amount)) {
      return errorResponse("bad_request", 400)
    }
    const fromName = this.cleanField(body.fromName, 20) ?? "无名氏"

    const now = Date.now()
    if ((await this.debit(fromId, amount, "gift_send", now)) === null) {
      return errorResponse("insufficient_balance", 409)
    }
    const record: GiftRecord = {
      id: crypto.randomUUID(),
      fromId,
      toId,
      fromName,
      amount,
      at: now,
    }
    const key = `${GIFT_PREFIX}${toId}:${String(now).padStart(16, "0")}:${record.id}`
    await this.state.storage.put<GiftRecord>(key, record)
    // 滚动保留收礼人最近 MAX_GIFTS 条
    const entries = await this.state.storage.list({ prefix: `${GIFT_PREFIX}${toId}:`, reverse: true, limit: MAX_GIFTS + 1 })
    const keys = [...entries.keys()]
    if (keys.length > MAX_GIFTS) {
      await Promise.all(keys.slice(MAX_GIFTS).map((k) => this.state.storage.delete(k)))
    }
    await this.writeInboxEntry(toId, { kind: "gift", name: fromName, fromId, amount })
    return json({ ok: true }, 201)
  }

  /**
   * POST /gift-sell（2026-12-03 道具栏变现）：把收礼人名下某档未卖的礼物
   * 一次全卖，按原价合计 credit（reason gift_sell）。礼物键就地置 sold，
   * 不删键——「我的礼物」历史列表还要展示（卖出的标已卖出）。
   */
  private async giftSell(request: Request): Promise<Response> {
    let body: { visitorId?: string; amount?: number }
    try {
      body = JSON.parse(await request.text()) as typeof body
    } catch {
      return errorResponse("bad_request", 400)
    }
    const me = (body.visitorId ?? "").trim()
    const amount = body.amount
    if (!isValidVisitorId(me)) return errorResponse("bad_request", 400)
    if (typeof amount !== "number" || !GIFT_AMOUNTS.includes(amount)) {
      return errorResponse("bad_request", 400)
    }
    const entries = await this.state.storage.list<GiftRecord>({ prefix: `${GIFT_PREFIX}${me}:` })
    const sellKeys: string[] = []
    let total = 0
    for (const [key, record] of entries) {
      if (record.amount === amount && !record.sold) {
        sellKeys.push(key)
        total += amount
      }
    }
    if (sellKeys.length === 0) return errorResponse("not_found", 404)
    await Promise.all(
      sellKeys.map((key) => {
        const record = entries.get(key) as GiftRecord
        return this.state.storage.put<GiftRecord>(key, { ...record, sold: true })
      }),
    )
    await this.credit(me, total, "gift_sell", Date.now())
    return json({ ok: true, sold: sellKeys.length, total }, 201)
  }

  /**
   * POST /greet：打招呼（星币门槛制）。发起花 5✦ 附一句话（≤60 字）落对方
   * 收件箱；未回应可重试（同一键族每条新招呼独立）。顺序为 校验 → 限流 →
   * 余额预检 → 写收件箱（拿 notifId）→ 扣款 → 落 greet 键，任何一步失败
   * 都不产生孤儿扣款（DO 单线程保证中途无并发插入）。
   */
  private async greet(request: Request): Promise<Response> {
    let body: { fromId?: string; toId?: string; fromName?: string; countryCode?: string; text?: string }
    try {
      body = JSON.parse(await request.text()) as typeof body
    } catch {
      return errorResponse("bad_request", 400)
    }
    const fromId = (body.fromId ?? "").trim()
    const toId = (body.toId ?? "").trim()
    if (!isValidVisitorId(fromId) || !isValidVisitorId(toId)) return errorResponse("bad_request", 400)
    if (fromId === toId) return errorResponse("self_action", 400)
    const text = this.cleanField(body.text, GREET_MAX_CHARS)
    if (!text) return errorResponse("bad_request", 400)
    const fromName = this.cleanField(body.fromName, 20) ?? "无名氏"
    const countryCode = this.snapshotCountry(body.countryCode)

    const now = Date.now()
    // 同一天（美东日界）对同一人只能打一次招呼（2026-12-01）：打招呼只是
    // 通知不是开房，重复打没有意义。扫收件人 greet 键族（≤50 条）判重，
    // 放在限流/扣款之前——重复打不产生任何副作用。
    const today = easternDateKey(now)
    const existing = await this.state.storage.list<GreetRecord>({
      prefix: `${GREET_PREFIX}${toId}:`,
      limit: MAX_GREETS,
    })
    for (const record of existing.values()) {
      if (record.fromId === fromId && easternDateKey(record.at) === today) {
        return errorResponse("greet_duplicated", 409)
      }
    }

    const rateKey = `${GRATE_PREFIX}${fromId}`
    const window = await this.loadWindow(rateKey, now, GREET_RATE_WINDOW_MS)
    if (window.length >= GREET_RATE_MAX) return errorResponse("rate_limited", 429)
    await this.state.storage.put(rateKey, [...window, now])

    if (((await this.state.storage.get<number>(`${BAL_PREFIX}${fromId}`)) ?? 0) < GREET_COST) {
      return errorResponse("insufficient_balance", 409)
    }

    const gid = `${String(now).padStart(16, "0")}:${crypto.randomUUID()}`
    const entry = await this.writeInboxEntry(toId, {
      kind: "greet",
      name: fromName,
      ...(countryCode ? { countryCode } : {}),
      fromId,
      greetId: gid,
      greetText: text,
    })
    if (!entry) return errorResponse("rate_limited", 429)

    if ((await this.debit(fromId, GREET_COST, "greet_send", now)) === null) {
      return errorResponse("insufficient_balance", 409)
    }
    const record: GreetRecord = {
      id: gid,
      fromId,
      toId,
      fromName,
      ...(countryCode ? { countryCode } : {}),
      text,
      at: now,
      status: "pending",
      notifId: entry.id,
    }
    const key = `${GREET_PREFIX}${toId}:${gid}`
    await this.state.storage.put<GreetRecord>(key, record)
    // 滚动保留收件人最近 MAX_GREETS 条
    const entries = await this.state.storage.list({ prefix: `${GREET_PREFIX}${toId}:`, reverse: true, limit: MAX_GREETS + 1 })
    const keys = [...entries.keys()]
    if (keys.length > MAX_GREETS) {
      await Promise.all(keys.slice(MAX_GREETS).map((k) => this.state.storage.delete(k)))
    }
    return json({ ok: true }, 201)
  }

  /**
   * POST /invite：邀请对方进某个房间（2026-12-01，免费）。校验房间存在且
   * 未关闭；落对方收件箱 kind "invite"（带 slug），消息页点击直接进房。
   * 限流 invrate 10 次/分 + 收件箱自身写入限流兜底。
   */
  private async invite(request: Request): Promise<Response> {
    let body: { fromId?: string; toId?: string; slug?: string; fromName?: string; countryCode?: string }
    try {
      body = JSON.parse(await request.text()) as typeof body
    } catch {
      return errorResponse("bad_request", 400)
    }
    const fromId = (body.fromId ?? "").trim()
    const toId = (body.toId ?? "").trim()
    const slug = (body.slug ?? "").trim()
    if (!isValidVisitorId(fromId) || !isValidVisitorId(toId) || !/^[a-z0-9]{1,64}$/.test(slug)) {
      return errorResponse("bad_request", 400)
    }
    if (fromId === toId) return errorResponse("self_action", 400)

    // 房间必须存在且未关闭（closesAt 已过即关闭）；官方内置房间永远开放，
    // 不在目录存储里（2026-12-02 修：最近房间是官方房时邀请一直 404 报错）
    const now = Date.now()
    if (!BUILTIN_ROOM_IDS.has(slug)) {
      const room = await this.state.storage.get<Room>(`${ROOM_PREFIX}${slug}`)
      if (!room || (room.closesAt !== undefined && room.closesAt <= now)) {
        return errorResponse("not_found", 404)
      }
    }

    const rateKey = `${INVITE_RATE_PREFIX}${fromId}`
    const window = await this.loadWindow(rateKey, now, INVITE_RATE_WINDOW_MS)
    if (window.length >= INVITE_RATE_MAX) return errorResponse("rate_limited", 429)
    await this.state.storage.put(rateKey, [...window, now])

    const fromName = this.cleanField(body.fromName, 20) ?? "无名氏"
    const countryCode = this.snapshotCountry(body.countryCode)
    const entry = await this.writeInboxEntry(toId, {
      kind: "invite",
      name: fromName,
      ...(countryCode ? { countryCode } : {}),
      fromId,
      slug,
    })
    if (!entry) return errorResponse("rate_limited", 429)
    return json({ ok: true }, 201)
  }

  /**
   * POST /greet-respond：回应打招呼（免费——5✦ 已由发起方付）。须是发给
   * 我的 pending 记录；回应时目录 DO 内部调自己的 create() 建双方 24h
   * 私聊房（system:true + members/memberNames，复用 slug 生成/房间上限/
   * private/mroom 全套语义）。建房失败（如全站房满）不置 answered，保持
   * pending 可重试，无孤儿扣款（发起扣款发生在 /greet，与建房解耦）。
   * 成功后 greet 记录置 answered+slug、原收件箱条目就地改写 answered:true
   * （不另落新条目）、双方各落一条 kind "match" entry（收件箱「私聊」段
   * 自动出现，mroom 已由 create() 写好）。
   */
  private async greetRespond(request: Request): Promise<Response> {
    let body: { visitorId?: string; greetId?: string }
    try {
      body = JSON.parse(await request.text()) as typeof body
    } catch {
      return errorResponse("bad_request", 400)
    }
    const visitorId = (body.visitorId ?? "").trim()
    const greetId = (body.greetId ?? "").trim()
    if (!isValidVisitorId(visitorId) || !/^[0-9]{16}:[0-9a-f-]{36}$/.test(greetId)) {
      return errorResponse("bad_request", 400)
    }
    const key = `${GREET_PREFIX}${visitorId}:${greetId}`
    const record = await this.state.storage.get<GreetRecord>(key)
    if (!record) return errorResponse("not_found", 404)
    if (record.status === "answered") return errorResponse("greet_answered", 409)

    const myName = ((await this.state.storage.get<GlobalProfile>(`${USER_PREFIX}${visitorId}`))?.displayName) ?? "无名氏"
    const createResponse = await this.create(
      new Request("https://directory/create", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          title: `${record.fromName} ♥ ${myName}`,
          durationMinutes: 1440,
          creatorId: record.fromId,
          creatorName: myName,
          system: true,
          members: [record.fromId, visitorId],
          memberNames: [record.fromName, myName],
        }),
      }),
    )
    if (!createResponse.ok) {
      // 建房失败：保持 pending 可重试（不置 answered、不改收件箱）
      const err = ((await createResponse.json().catch(() => null)) as { error?: RoomApiErrorCode } | null)?.error
      return errorResponse(err ?? "too_many_rooms", createResponse.status)
    }
    const { room } = (await createResponse.json()) as { room: Room }
    const slug = room.slug

    await this.state.storage.put<GreetRecord>(key, { ...record, status: "answered", slug })

    // 原收件箱条目就地改写（不另落新条目），前端显示「已回应」静默文案
    const notifKey = `${NOTIF_PREFIX}${visitorId}:${record.notifId}`
    const inboxEntry = await this.state.storage.get<InboxEntry>(notifKey)
    if (inboxEntry) await this.state.storage.put<InboxEntry>(notifKey, { ...inboxEntry, answered: true })

    // 双方各落一条 match entry：收件箱「私聊」段落靠 mroom 自动出现该房
    await this.writeInboxEntry(visitorId, {
      kind: "match",
      name: record.fromName,
      matchSlug: slug,
      matchWithName: record.fromName,
    })
    await this.writeInboxEntry(record.fromId, {
      kind: "match",
      name: myName,
      matchSlug: slug,
      matchWithName: myName,
    })
    return json({ ok: true, slug }, 201)
  }

  /**
   * POST /vibe-begin：氛围摘要刷新闸门（阶段 21）。Worker 在调 AI 前调用。
   * - 单房 30 分钟节流（含上次失败）→ 409 rate_limited；
   * - 全站每日 AI 调用 ≤50（美东日界，键 vibeq，与头像 modg 隔离）→ 429；
   * - 通过则推进 refreshedAt（保留旧 text），返回 204。
   */
  private async vibeBegin(request: Request): Promise<Response> {
    let body: { slug?: string }
    try {
      body = JSON.parse(await request.text()) as typeof body
    } catch {
      return errorResponse("bad_request", 400)
    }
    const slug = (body.slug ?? "").trim()
    if (!slug) return errorResponse("bad_request", 400)
    // 只接受内置或仍活跃的自建房，防灌键
    if (!BUILTIN_ROOM_IDS.has(slug) && !(await this.validUserRoom(slug))) {
      return errorResponse("not_found", 404)
    }
    const now = Date.now()
    const vibeKey = `${VIBE_PREFIX}${slug}`
    const existing = await this.state.storage.get<RoomVibeRecord>(vibeKey)
    if (existing && now - existing.refreshedAt < VIBE_REFRESH_MIN_MS) {
      return errorResponse("rate_limited", 409)
    }
    const date = easternDateKey(now)
    const quotaKey = `${VIBEQ_PREFIX}${date}`
    const used = (await this.state.storage.get<number>(quotaKey)) ?? 0
    if (used >= VIBE_AI_DAILY_CAP) return errorResponse("quota_exhausted", 429)

    await this.state.storage.put(quotaKey, used + 1)
    // 顺手删前一日额度键（美东日界滚动）
    await this.state.storage.delete(`${VIBEQ_PREFIX}${easternDateKey(now - 86_400_000)}`)
    const next: RoomVibeRecord = {
      text: existing?.text ?? "",
      refreshedAt: now,
    }
    await this.state.storage.put(vibeKey, next)
    return new Response(null, { status: 204 })
  }

  /**
   * POST /vibe：写入成功生成的摘要文案。失败路径不调用本接口——
   * vibe-begin 已推进 refreshedAt，旧 text 继续对外展示。
   */
  private async vibePut(request: Request): Promise<Response> {
    let body: { slug?: string; text?: string }
    try {
      body = JSON.parse(await request.text()) as typeof body
    } catch {
      return errorResponse("bad_request", 400)
    }
    const slug = (body.slug ?? "").trim()
    const text = typeof body.text === "string" ? body.text.trim().slice(0, 80) : ""
    if (!slug || !text) return errorResponse("bad_request", 400)
    if (!BUILTIN_ROOM_IDS.has(slug) && !(await this.validUserRoom(slug))) {
      return errorResponse("not_found", 404)
    }
    const existing = await this.state.storage.get<RoomVibeRecord>(`${VIBE_PREFIX}${slug}`)
    const record: RoomVibeRecord = {
      text,
      refreshedAt: existing?.refreshedAt ?? Date.now(),
    }
    await this.state.storage.put(`${VIBE_PREFIX}${slug}`, record)
    return new Response(null, { status: 204 })
  }

  /**
   * POST /mod-quota：头像审核额度（Worker 在调 AI 前消费）。每ID每日 5 次、
   * 全站每日 300 次（美东日界，与 Cloudflare 免费额度重置对齐——审核与
   * 翻译共享 10k Neurons，封顶后最坏占 ~10%）。
   */
  private async modQuota(request: Request): Promise<Response> {
    let body: { visitorId?: string }
    try {
      body = JSON.parse(await request.text()) as typeof body
    } catch {
      return errorResponse("bad_request", 400)
    }
    const visitorId = (body.visitorId ?? "").trim()
    if (!isValidVisitorId(visitorId)) return errorResponse("bad_request", 400)
    const date = easternDateKey()
    const userKey = `${MODQ_PREFIX}${date}:${visitorId}`
    const globalKey = `${MODG_PREFIX}${date}`
    const [used, globalUsed] = await Promise.all([
      this.state.storage.get<number>(userKey),
      this.state.storage.get<number>(globalKey),
    ])
    if ((used ?? 0) >= AVATAR_REVIEWS_PER_USER_DAILY || (globalUsed ?? 0) >= AVATAR_REVIEWS_GLOBAL_DAILY) {
      return errorResponse("quota_exhausted", 429)
    }
    await this.state.storage.put(userKey, (used ?? 0) + 1)
    await this.state.storage.put(globalKey, (globalUsed ?? 0) + 1)
    // 顺手删前一日额度键（美东日界滚动）
    await Promise.all([
      this.state.storage.delete(`${MODQ_PREFIX}${easternDateKey(Date.now() - 86_400_000)}:${visitorId}`),
      this.state.storage.delete(`${MODG_PREFIX}${easternDateKey(Date.now() - 86_400_000)}`),
    ])
    return new Response(null, { status: 204 })
  }

  /** GET /admin/avatars：审核日志（最近 200 条，新的在前），管理员只读。 */
  private async adminAvatars(): Promise<Response> {
    const entries = await this.state.storage.list<ModerationLogEntry>({
      prefix: MODLOG_PREFIX,
      reverse: true,
      limit: MAX_MODLOG,
    })
    return json({ log: [...entries.values()] })
  }

  /** GET /admin/avatar-image：管理员查看某人当前生效的头像原图（复检用）。 */
  private async adminAvatarImage(visitorId: string): Promise<Response> {
    if (!isValidVisitorId(visitorId)) return errorResponse("bad_request", 400)
    const profile = await this.state.storage.get<GlobalProfile>(`${USER_PREFIX}${visitorId}`)
    return json({ avatar: profile?.avatar ?? null, avatarStatus: profile?.avatarStatus ?? "none" })
  }

  /** POST /admin/verdict：管理员复检后手工改判（rejected 时同步摘掉头像图）。 */
  private async adminVerdict(request: Request): Promise<Response> {
    let body: { visitorId?: string; avatarStatus?: string }
    try {
      body = JSON.parse(await request.text()) as typeof body
    } catch {
      return errorResponse("bad_request", 400)
    }
    const visitorId = (body.visitorId ?? "").trim()
    const status = body.avatarStatus
    if (!isValidVisitorId(visitorId) || (status !== "approved" && status !== "rejected" && status !== "none")) {
      return errorResponse("bad_request", 400)
    }
    const existing = await this.state.storage.get<GlobalProfile>(`${USER_PREFIX}${visitorId}`)
    if (!existing) return errorResponse("not_found", 404)
    const next: GlobalProfile = { ...existing, avatarStatus: status, updatedAt: Date.now() }
    if (status === "rejected" && next.avatar && next.avatar.startsWith("data:image/")) {
      delete next.avatar
    }
    await this.state.storage.put(`${USER_PREFIX}${visitorId}`, next)
    return new Response(null, { status: 204 })
  }

  /**
   * POST /admin/user-ai：官方 AI 管理员标记（2026-12-01）。isAi 不在
   * sanitizeGlobalProfile 白名单里——客户端永远写不进来，只有凭管理员
   * 密钥进来的本路由能打标/摘标。主页据此显示 AI 徽章（明确告知，不伪装真人）。
   */
  private async adminSetAi(request: Request): Promise<Response> {
    let body: { visitorId?: string; isAi?: boolean }
    try {
      body = JSON.parse(await request.text()) as typeof body
    } catch {
      return errorResponse("bad_request", 400)
    }
    const visitorId = (body.visitorId ?? "").trim()
    if (!isValidVisitorId(visitorId) || typeof body.isAi !== "boolean") {
      return errorResponse("bad_request", 400)
    }
    const existing = await this.state.storage.get<GlobalProfile>(`${USER_PREFIX}${visitorId}`)
    if (!existing) return errorResponse("not_found", 404)
    const next: GlobalProfile = { ...existing, updatedAt: Date.now() }
    if (body.isAi) next.isAi = true
    else delete next.isAi
    await this.state.storage.put(`${USER_PREFIX}${visitorId}`, next)
    return new Response(null, { status: 204 })
  }

  /** POST /mod-log：审核日志落盘（Worker 审核编排结束后上报），滚动 200 条。 */
  private async saveModLog(request: Request): Promise<Response> {
    let body: { visitorId?: string; verdict?: string; caption?: string }
    try {
      body = JSON.parse(await request.text()) as typeof body
    } catch {
      return errorResponse("bad_request", 400)
    }
    const visitorId = (body.visitorId ?? "").trim()
    const verdict = body.verdict
    if (
      !isValidVisitorId(visitorId) ||
      (verdict !== "approved" && verdict !== "rejected" && verdict !== "error")
    ) {
      return errorResponse("bad_request", 400)
    }
    const at = Date.now()
    const key = `${MODLOG_PREFIX}${String(at).padStart(16, "0")}:${crypto.randomUUID()}`
    const entry: ModerationLogEntry = {
      at,
      visitorId,
      verdict,
      caption: (body.caption ?? "").slice(0, 300),
    }
    await this.state.storage.put(key, entry)
    const entries = await this.state.storage.list({ prefix: MODLOG_PREFIX, reverse: true, limit: MAX_MODLOG + 1 })
    const keys = [...entries.keys()]
    if (keys.length > MAX_MODLOG) {
      await Promise.all(keys.slice(MAX_MODLOG).map((key) => this.state.storage.delete(key)))
    }
    return new Response(null, { status: 204 })
  }
}
