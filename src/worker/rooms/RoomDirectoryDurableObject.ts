import type { CreateRoomInput, OccupancyUpdate, RoomApiErrorCode, RoomsListResponse } from "../../shared/roomDirectory"
import {
  IMAGE_DATA_URL_PATTERN,
  MAX_AVATAR_DATAURL_CHARS,
  MAX_GOALS_CHARS,
  MAX_PHOTOS,
  MAX_PHOTO_CHARS,
  MAX_SKILLS_CHARS,
  isPresetAvatarColor,
  isValidVisitorId,
} from "../../shared/profile"
import { isRoomThemeId, type RoomThemeId } from "../../shared/roomThemes"
import { BUILTIN_ROOM_IDS } from "../../shared/rooms"
import type {
  GlobalPhoto,
  GlobalProfile,
  InboxEntry,
  InboxResponse,
  MatchConversation,
  Room,
} from "../../shared/types"
import {
  checkinReward,
  nextStreak,
  type CheckinRecord,
  type WalletHistoryEntry,
  type WalletState,
} from "../../shared/wallet"
import { findSpam } from "./moderation"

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
 * creator:{slug} → 创建者访客 id（阶段 16）。creatorId 绝不放进 Room 记录——
 * GET /api/room/:slug 会把 Room 原样发给所有客户端，泄露即可冒充房主；
 * 需要判断身份的场合只在服务端比对，对外只回 isCreator 瞬态布尔。
 */
const ROOM_PREFIX = "room:"
const OCC_PREFIX = "occ:"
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
 *   管理员经 /admin/avatars 只读查看。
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
/** 每人钱包流水滚动保留条数（新的顶掉旧的）；读回最近 20 条。 */
const MAX_BALHIST = 50
const WALLET_HISTORY_READ = 20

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

interface DirectoryEnv {}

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

  constructor(state: DurableObjectState, _env: DirectoryEnv) {
    this.state = state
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
    if (request.method === "POST" && url.pathname === "/me") return this.saveMe(request)
    if (request.method === "POST" && url.pathname === "/photo") return this.savePhoto(request)
    if (request.method === "POST" && url.pathname === "/me-delete") return this.deleteMe(request)
    if (request.method === "POST" && url.pathname === "/notify") return this.notify(request)
    if (request.method === "GET" && url.pathname === "/inbox") {
      return this.inbox(url.searchParams.get("visitorId") ?? "")
    }
    if (request.method === "POST" && url.pathname === "/inbox-read") {
      return this.markInboxRead(request)
    }
    if (request.method === "POST" && url.pathname === "/mod-quota") return this.modQuota(request)
    // 星币钱包（阶段 19A）：只由 Worker 转发，visitorId 即凭证
    if (request.method === "GET" && url.pathname === "/wallet") {
      return this.wallet(url.searchParams.get("visitorId") ?? "")
    }
    if (request.method === "POST" && url.pathname === "/checkin") return this.checkin(request)
    if (request.method === "POST" && url.pathname === "/mod-log") return this.saveModLog(request)
    if (request.method === "GET" && url.pathname === "/admin/avatars") return this.adminAvatars()
    if (request.method === "GET" && url.pathname === "/admin/avatar-image") {
      return this.adminAvatarImage(url.searchParams.get("visitorId") ?? "")
    }
    if (request.method === "POST" && url.pathname === "/admin/verdict") {
      return this.adminVerdict(request)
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
    const response: RoomsListResponse = {
      // 私密心动房（阶段 17）不进公开列表，只靠 /r/<slug> 直链进
      rooms: [...entries.values()]
        .filter((room) => !room.private)
        .sort((a, b) => b.createdAt - a.createdAt),
      occupancy,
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
    // 不命中/不带参数时返回原记录，不泄露任何创建者信息。
    const isCreator =
      creator !== "" && (await this.state.storage.get<string>(`${CREATOR_PREFIX}${slug}`)) === creator
    return json({ room: isCreator ? { ...room, isCreator: true } : room }, 200)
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
          ]),
        ),
      )
    }
    return entries.size - expired.length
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
  ): GlobalProfile {
    const profile: GlobalProfile = {
      visitorId,
      displayName: this.cleanField(input.displayName, 20) ?? "无名氏",
      avatarStatus: input.avatarStatus === "approved" || input.avatarStatus === "rejected" ? input.avatarStatus : "none",
      updatedAt: Date.now(),
    }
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
    return profile
  }

  /** GET /user：读全局档案，没有返回 { profile: null }（前端回退本地/房间档案）。 */
  private async getUser(visitorId: string): Promise<Response> {
    if (!isValidVisitorId(visitorId)) return errorResponse("bad_request", 400)
    const profile = await this.state.storage.get<GlobalProfile>(`${USER_PREFIX}${visitorId}`)
    return json({ profile: profile ?? null })
  }

  /** GET /user-photos：6 槽照片墙，缺槽为 null。 */
  private async getUserPhotos(visitorId: string): Promise<Response> {
    if (!isValidVisitorId(visitorId)) return errorResponse("bad_request", 400)
    const slots = await this.state.storage.list<GlobalPhoto>({
      prefix: `${PHOTO_PREFIX}${visitorId}:`,
    })
    const photos: Array<string | null> = []
    for (let i = 0; i < MAX_PHOTOS; i += 1) {
      const photo = slots.get(`${PHOTO_PREFIX}${visitorId}:${i}`)
      photos.push(photo?.image ?? null)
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
    const profile = this.sanitizeGlobalProfile(visitorId, body.profile)
    await this.state.storage.put(`${USER_PREFIX}${visitorId}`, profile)
    return json({ profile })
  }

  /** POST /photo：照片墙单槽覆盖写/删除。限流 + 形状校验后落键。 */
  private async savePhoto(request: Request): Promise<Response> {
    let body: { visitorId?: string; index?: number; image?: string | null }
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
    const image = body.image ?? null
    if (image !== null) {
      if (typeof image !== "string" || image.length > MAX_PHOTO_CHARS || !IMAGE_DATA_URL_PATTERN.test(image)) {
        return errorResponse("bg_invalid", 400)
      }
    }

    const now = Date.now()
    const rateKey = `${PHRATE_PREFIX}${visitorId}`
    const window = await this.loadWindow(rateKey, now, PHOTO_RATE_WINDOW_MS)
    if (window.length >= PHOTO_RATE_MAX) return errorResponse("rate_limited", 429)
    await this.state.storage.put(rateKey, [...window, now])

    const key = `${PHOTO_PREFIX}${visitorId}:${index}`
    if (image === null) await this.state.storage.delete(key)
    else await this.state.storage.put<GlobalPhoto>(key, { image, updatedAt: now })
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
    ]
    const balhist = await this.state.storage.list({ prefix: `${BALHIST_PREFIX}${visitorId}:` })
    for (const key of balhist.keys()) deletions.push(this.state.storage.delete(key))
    for (let i = 0; i < MAX_PHOTOS; i += 1) {
      deletions.push(this.state.storage.delete(`${PHOTO_PREFIX}${visitorId}:${i}`))
    }
    const notifs = await this.state.storage.list({ prefix: `${NOTIF_PREFIX}${visitorId}:` })
    for (const key of notifs.keys()) deletions.push(this.state.storage.delete(key))
    // 参与中的私聊房索引：只删索引（房间本身随 24 小时限时自然销毁）
    const mrooms = await this.state.storage.list<MRoomRecord>({ prefix: MROOM_PREFIX })
    for (const [key, record] of mrooms) {
      if (record.members.includes(visitorId)) deletions.push(this.state.storage.delete(key))
    }
    await Promise.all(deletions)
    return new Response(null, { status: 204 })
  }

  /**
   * POST /notify：Room DO 的 fire-and-forget 事件落收件箱（阶段 18）。
   * 只收白名单 kind；liked_you 匿名（name 置空）；每目标限流 10 条/分、
   * 滚动保留 50 条。绝不生成假事件——调用方只传真实发生的事。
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
      (kind !== "visit" && kind !== "liked_you" && kind !== "match")
    ) {
      return errorResponse("bad_request", 400)
    }

    const now = Date.now()
    const rateKey = `${MERATE_PREFIX}${visitorId}`
    const window = await this.loadWindow(rateKey, now, NOTIFY_RATE_WINDOW_MS)
    if (window.length >= NOTIFY_RATE_MAX) return errorResponse("rate_limited", 429)
    await this.state.storage.put(rateKey, [...window, now])

    const id = `${String(now).padStart(16, "0")}:${crypto.randomUUID()}`
    const record: InboxEntry = {
      id,
      kind,
      at: now,
      // 匿名心动只存「有人」，不带任何发起者信息（D7：也不存头像 dataURL）
      name: kind === "liked_you" ? "" : this.cleanField(entry.name, 20) ?? "",
      ...(kind !== "liked_you" && typeof entry.countryCode === "string" && /^[A-Za-z]{2}$/.test(entry.countryCode)
        ? { countryCode: entry.countryCode.toUpperCase() }
        : {}),
      ...(kind === "match" && typeof entry.matchSlug === "string" && /^[a-z0-9]{1,64}$/.test(entry.matchSlug)
        ? { matchSlug: entry.matchSlug }
        : {}),
      ...(kind === "match" ? { matchWithName: this.cleanField(entry.matchWithName, 20) ?? "" } : {}),
    }
    await this.state.storage.put(`${NOTIF_PREFIX}${visitorId}:${id}`, record)

    // 滚动保留最近 MAX_NOTIFS 条
    const entries = await this.state.storage.list<InboxEntry>({
      prefix: `${NOTIF_PREFIX}${visitorId}:`,
      reverse: true,
      limit: MAX_NOTIFS + 1,
    })
    const keys = [...entries.keys()]
    if (keys.length > MAX_NOTIFS) {
      await Promise.all(keys.slice(MAX_NOTIFS).map((key) => this.state.storage.delete(key)))
    }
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
    const balance = ((await this.state.storage.get<number>(`${BAL_PREFIX}${visitorId}`)) ?? 0) + reward
    const id = `${String(now).padStart(16, "0")}:${crypto.randomUUID()}`
    await Promise.all([
      this.state.storage.put(`${BAL_PREFIX}${visitorId}`, balance),
      this.state.storage.put<CheckinRecord>(`${CHECKIN_PREFIX}${visitorId}`, { lastDay: today, streak }),
      this.state.storage.put<WalletHistoryEntry>(`${BALHIST_PREFIX}${visitorId}:${id}`, {
        at: now,
        delta: reward,
        balanceAfter: balance,
        reason: "checkin",
        day: today,
      }),
    ])

    // 滚动保留最近 MAX_BALHIST 条（仿 notify() 的收口写法）
    const entries = await this.state.storage.list({
      prefix: `${BALHIST_PREFIX}${visitorId}:`,
      reverse: true,
      limit: MAX_BALHIST + 1,
    })
    const keys = [...entries.keys()]
    if (keys.length > MAX_BALHIST) {
      await Promise.all(keys.slice(MAX_BALHIST).map((key) => this.state.storage.delete(key)))
    }
    return json({ ok: true, wallet: await this.walletState(visitorId) }, 201)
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
