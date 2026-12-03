/**
 * 房间目录 HTTP API（阶段 9）：创建/查询自建房间、拉房间列表与在房人数。
 * 匿名访客 id（创建限流用）：随机 UUID 存 localStorage，与身份档案分开。
 * 阶段 18 起兼管全局档案/照片墙/收件箱（目录 DO 单实例，按需 HTTP 拉取）。
 */
import type { CreateRoomInput, RoomApiErrorCode, RoomsListResponse } from "../shared/roomDirectory"
import type { UserStats } from "../shared/achievements"
import type {
  BuddiesResponse,
  DiscoverUser,
  FeedPost,
  FeedResponse,
  GiftRecord,
  GlobalPhoto,
  GlobalProfile,
  InboxResponse,
  LikedYouEntry,
  MyRoomsEntry,
  Room,
} from "../shared/types"
import type { WalletState } from "../shared/wallet"

const VISITOR_KEY = "worldchat:visitorId"

export function getVisitorId(): string {
  let id = localStorage.getItem(VISITOR_KEY)
  if (!id) {
    id = crypto.randomUUID()
    localStorage.setItem(VISITOR_KEY, id)
  }
  return id
}

/**
 * 「更换身份」时一并清掉访客 id（阶段 11）：下次调用 getVisitorId 会重新生成，
 * 旧 id 不再算同一个访客（稳定身份与展示档案同生共死）。
 */
export function resetVisitorId(): void {
  localStorage.removeItem(VISITOR_KEY)
}

/**
 * 边缘国家码（游客身份阶段）：GET /api/geo 返回 ISO 3166-1 alpha-2。
 * 失败/识别不到返回 null——调用方不要因此清掉已有国家码。
 */
export async function fetchCountryCode(): Promise<string | null> {
  try {
    const res = await fetch("/api/geo")
    if (!res.ok) return null
    const body = (await res.json()) as { country?: string | null }
    const country = body.country ?? null
    return typeof country === "string" && /^[A-Za-z]{2}$/.test(country)
      ? country.toUpperCase()
      : null
  } catch {
    return null
  }
}

/** 拉列表：内置 + 自建房间的在房人数都在 occupancy 里；失败返回 null（UI 提示重试）。 */
export async function fetchRooms(): Promise<RoomsListResponse | null> {
  try {
    const res = await fetch("/api/rooms")
    if (!res.ok) return null
    return (await res.json()) as RoomsListResponse
  } catch {
    return null
  }
}

export type RoomLookup =
  | { status: "ok"; room: Room }
  | { status: "closed" }
  | { status: "not_found" }

/**
 * 查单个自建房间：/r/<slug> 进入时先核对，关掉的房间明确提示而不是连不上。
 * creator（可选）：带上访客 id 时，目录命中创建者会在 room.isCreator 附真，
 * 前端据此显示背景管理入口；不带则任何情况下都不出现该字段。
 */
export async function lookupRoom(slug: string, creator?: string): Promise<RoomLookup> {
  try {
    const query = creator ? `?creator=${encodeURIComponent(creator)}` : ""
    const res = await fetch(`/api/room/${encodeURIComponent(slug)}${query}`)
    if (res.ok) {
      const body = (await res.json()) as { room?: Room }
      if (body.room) return { status: "ok", room: body.room }
      return { status: "not_found" }
    }
    if (res.status === 410) return { status: "closed" }
    const body = (await res.json().catch(() => null)) as { error?: RoomApiErrorCode } | null
    return body?.error === "closed" ? { status: "closed" } : { status: "not_found" }
  } catch {
    return { status: "not_found" }
  }
}

export type CreateResult = { ok: true; room: Room } | { ok: false; code: RoomApiErrorCode }

export async function createRoom(input: CreateRoomInput): Promise<CreateResult> {
  try {
    const res = await fetch("/api/rooms", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
    })
    const body = (await res.json().catch(() => null)) as
      | { room?: Room; error?: RoomApiErrorCode }
      | null
    if (res.ok && body?.room) return { ok: true, room: body.room }
    return { ok: false, code: body?.error ?? "bad_request" }
  } catch {
    return { ok: false, code: "bad_request" }
  }
}

/**
 * 房间背景操作结果（阶段 16）：成功或带错误码（前端映射本地化文案）。
 */
export type RoomBgResult = { ok: true } | { ok: false; code: string }

/** 房主换主题（theme 传 undefined/null = 恢复默认无背景）。 */
export async function updateRoomTheme(
  slug: string,
  theme: string | null,
  creatorId: string,
): Promise<RoomBgResult> {
  try {
    const res = await fetch(`/api/room/${encodeURIComponent(slug)}/theme`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ theme, creatorId }),
    })
    if (res.ok) return { ok: true }
    const body = (await res.json().catch(() => null)) as { error?: string } | null
    return { ok: false, code: body?.error ?? "bad_request" }
  } catch {
    return { ok: false, code: "network" }
  }
}

/**
 * 房主上传自定义背景（image = 压缩 dataURL；null = 删除，回落主题/无背景）。
 * 成功后全房广播 room_background。
 */
export async function uploadRoomBackground(
  slug: string,
  image: string | null,
  creatorId: string,
): Promise<RoomBgResult> {
  try {
    const res = await fetch(`/api/room/${encodeURIComponent(slug)}/background`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ image, creatorId }),
    })
    if (res.ok) return { ok: true }
    const body = (await res.json().catch(() => null)) as { error?: string } | null
    return { ok: false, code: body?.error ?? "bad_request" }
  } catch {
    return { ok: false, code: "network" }
  }
}

// ── 全局档案 / 照片墙 / 收件箱（阶段 18）────────────────────────

/** GET /api/me：自己的全局档案；没有（从未保存过）返回 null。 */
export async function fetchMyProfile(visitorId: string): Promise<GlobalProfile | null> {
  try {
    const res = await fetch(`/api/me?visitor=${encodeURIComponent(visitorId)}`)
    if (!res.ok) return null
    return ((await res.json()) as { profile?: GlobalProfile | null }).profile ?? null
  } catch {
    return null
  }
}

/** GET /api/user/{uuid}：任意人的全局档案（主页权威展示面），没有返回 null。 */
export async function fetchUserProfile(visitorId: string): Promise<GlobalProfile | null> {
  try {
    const res = await fetch(`/api/user/${encodeURIComponent(visitorId)}`)
    if (!res.ok) return null
    return ((await res.json()) as { profile?: GlobalProfile | null }).profile ?? null
  } catch {
    return null
  }
}

/** GET /api/user/{uuid}/photos：6 槽照片墙（整对象含 caption），缺槽为 null。 */
export async function fetchUserPhotos(visitorId: string): Promise<Array<GlobalPhoto | null> | null> {
  try {
    const res = await fetch(`/api/user/${encodeURIComponent(visitorId)}/photos`)
    if (!res.ok) return null
    return ((await res.json()) as { photos?: Array<GlobalPhoto | null> }).photos ?? null
  } catch {
    return null
  }
}

/** POST /api/me 保存结果的头像状态：busy 仅出现在响应（审核服务暂不可用）。 */
export type SaveMeResult =
  | { ok: true; profile: GlobalProfile; avatarStatus: "approved" | "rejected" | "none" | "busy" }
  | { ok: false; code: string }

/**
 * POST /api/me：保存全局档案（含头像审核编排——服务端只在头像为新图时
 * 才走 AI 审核，已过审的同一张图复用结论不重复烧额度）。
 */
export async function saveMyProfile(
  visitorId: string,
  profile: Partial<GlobalProfile>,
): Promise<SaveMeResult> {
  try {
    const res = await fetch("/api/me", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ visitorId, profile }),
    })
    const body = (await res.json().catch(() => null)) as
      | { ok?: boolean; profile?: GlobalProfile; avatarStatus?: "approved" | "rejected" | "none" | "busy"; error?: string }
      | null
    if (res.ok && body?.ok && body.profile) {
      return { ok: true, profile: body.profile, avatarStatus: body.avatarStatus ?? "none" }
    }
    return { ok: false, code: body?.error ?? "bad_request" }
  } catch {
    return { ok: false, code: "network" }
  }
}

/**
 * POST /api/me/photo：单槽照片上传/覆盖（image = 压缩 dataURL；null = 删除；
 * image 缺省 = 只改描述 caption，阶段 24）。
 */
export async function savePhoto(
  visitorId: string,
  index: number,
  image?: string | null,
  caption?: string,
): Promise<{ ok: boolean; code?: string }> {
  try {
    const res = await fetch("/api/me/photo", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        visitorId,
        index,
        ...(image !== undefined ? { image } : {}),
        ...(caption !== undefined ? { caption } : {}),
      }),
    })
    if (res.ok) return { ok: true }
    const body = (await res.json().catch(() => null)) as { error?: string } | null
    return { ok: false, code: body?.error ?? "bad_request" }
  } catch {
    return { ok: false, code: "network" }
  }
}

/** POST /api/me/delete：「换个身份」的隐私承诺——服务端全局数据一并删除。 */
export async function deleteMyProfile(visitorId: string): Promise<boolean> {
  try {
    const res = await fetch("/api/me/delete", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ visitorId }),
    })
    return res.ok
  } catch {
    return false
  }
}

/** GET /api/inbox：通知列表 + 未读数 + 心动私聊会话。 */
export async function fetchInbox(visitorId: string): Promise<InboxResponse | null> {
  try {
    const res = await fetch(`/api/inbox?visitor=${encodeURIComponent(visitorId)}`)
    if (!res.ok) return null
    return (await res.json()) as InboxResponse
  } catch {
    return null
  }
}

/** POST /api/inbox/read：已读水位推到当前时刻（打开收件箱时调用）。 */
export async function markInboxRead(visitorId: string): Promise<void> {
  try {
    await fetch("/api/inbox/read", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ visitorId }),
    })
  } catch {
    // 打个已读失败无所谓，下次打开再试
  }
}

// ── 星币钱包（阶段 19A）────────────────────────

/** GET /api/wallet：钱包态（余额/打卡/流水）；失败返回 null（UI 提示）。 */
export async function fetchWallet(visitorId: string): Promise<WalletState | null> {
  try {
    const res = await fetch(`/api/wallet?visitor=${encodeURIComponent(visitorId)}`)
    if (!res.ok) return null
    return (await res.json()) as WalletState
  } catch {
    return null
  }
}

/** POST /api/checkin 的结果：成功带服务端合成的最新钱包态。 */
export type CheckinOutcome =
  | { ok: true; wallet: WalletState }
  | { ok: false; code: string }

/** POST /api/checkin：每日打卡领星币；判重与曲线全在服务端，本地不自算。 */
export async function checkIn(visitorId: string): Promise<CheckinOutcome> {
  try {
    const res = await fetch("/api/checkin", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ visitorId }),
    })
    const body = (await res.json().catch(() => null)) as
      | { ok?: boolean; wallet?: WalletState; error?: string }
      | null
    if (res.ok && body?.ok && body.wallet) return { ok: true, wallet: body.wallet }
    return { ok: false, code: body?.error ?? "bad_request" }
  } catch {
    return { ok: false, code: "network" }
  }
}

// ── 关注体系 / 动态 / 礼物 / 打招呼（阶段 19B）────────────────────

/** GET /api/buddies：我关注的人 + 关注我的人；失败返回 null（UI 提示重试）。 */
export async function fetchBuddies(visitorId: string): Promise<BuddiesResponse | null> {
  try {
    const res = await fetch(`/api/buddies?visitor=${encodeURIComponent(visitorId)}`)
    if (!res.ok) return null
    return (await res.json()) as BuddiesResponse
  } catch {
    return null
  }
}

/**
 * GET /api/liked-you：「心动你的人」实名列表（2026-12-01）。
 * 失败返回 null（UI 提示重试）。
 */
export async function fetchLikedYou(visitorId: string): Promise<LikedYouEntry[] | null> {
  try {
    const res = await fetch(`/api/liked-you?visitor=${encodeURIComponent(visitorId)}`)
    if (!res.ok) return null
    const body = (await res.json()) as { likers?: LikedYouEntry[] }
    return Array.isArray(body.likers) ? body.likers : null
  } catch {
    return null
  }
}

/**
 * GET /api/discover：全站用户列表（阶段 25，updatedAt 降序 ≤200 条脱敏快照）。
 * 失败返回 null（UI 提示重试）。
 */
export async function fetchDiscover(language?: string): Promise<DiscoverUser[] | null> {
  try {
    // language（2026-12-01）：服务端按观察者语言翻译简介（translatedBio），
    // 名字保持本人原名；原文在 bio，展示侧带「查看原文」
    const res = await fetch(`/api/discover${language ? `?lang=${encodeURIComponent(language)}` : ""}`)
    if (!res.ok) return null
    const body = (await res.json()) as { users?: DiscoverUser[] }
    return Array.isArray(body.users) ? body.users : null
  } catch {
    return null
  }
}

export type SimpleActionOutcome = { ok: true } | { ok: false; code: string }

/** POST /api/follow：单向关注（快照名由调用方传当时显示名）。 */
export async function followUser(
  targetId: string,
  name: string,
  countryCode?: string,
): Promise<SimpleActionOutcome> {
  try {
    const res = await fetch("/api/follow", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ followerId: getVisitorId(), followeeId: targetId, name, countryCode }),
    })
    if (res.ok) return { ok: true }
    const body = (await res.json().catch(() => null)) as { error?: string } | null
    return { ok: false, code: body?.error ?? "bad_request" }
  } catch {
    return { ok: false, code: "network" }
  }
}

/** POST /api/unfollow：取关。 */
export async function unfollowUser(targetId: string): Promise<SimpleActionOutcome> {
  try {
    const res = await fetch("/api/unfollow", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ followerId: getVisitorId(), followeeId: targetId }),
    })
    if (res.ok) return { ok: true }
    const body = (await res.json().catch(() => null)) as { error?: string } | null
    return { ok: false, code: body?.error ?? "bad_request" }
  } catch {
    return { ok: false, code: "network" }
  }
}

/** POST /api/block（2026-12-03 关注黑名单）：me 对 target 拉黑/解除。
 *  拉黑即解除对方对我的关注（服务端顺手删边）。 */
export async function setBlocked(targetId: string, blocked: boolean): Promise<SimpleActionOutcome> {
  try {
    const res = await fetch("/api/block", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ me: getVisitorId(), target: targetId, blocked }),
    })
    if (res.ok) return { ok: true }
    const body = (await res.json().catch(() => null)) as { error?: string } | null
    return { ok: false, code: body?.error ?? "bad_request" }
  } catch {
    return { ok: false, code: "network" }
  }
}

/** POST /api/gift-sell（2026-12-03 道具栏变现）：把名下某档未卖礼物一次全卖，
 *  按原价合计到账。返回卖出件数与星币总数；null = 网络失败。 */
export async function sellGifts(
  amount: number,
): Promise<{ ok: true; sold: number; total: number } | { ok: false; code: string }> {
  try {
    const res = await fetch("/api/gift-sell", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ visitorId: getVisitorId(), amount }),
    })
    if (res.ok) {
      const body = (await res.json()) as { sold?: number; total?: number }
      return { ok: true, sold: body.sold ?? 0, total: body.total ?? 0 }
    }
    const body = (await res.json().catch(() => null)) as { error?: string } | null
    return { ok: false, code: body?.error ?? "bad_request" }
  } catch {
    return { ok: false, code: "network" }
  }
}

/** GET /api/rel：我是否关注了 target；null = 拉取失败（操作条按未知处理）。 */
export async function fetchRelationship(targetId: string): Promise<boolean | null> {
  try {
    const res = await fetch(
      `/api/rel?visitor=${encodeURIComponent(getVisitorId())}&target=${encodeURIComponent(targetId)}`,
    )
    if (!res.ok) return null
    return ((await res.json()) as { following?: boolean }).following ?? false
  } catch {
    return null
  }
}

/** GET /api/feed：全站帖子流（最新在前）；失败返回 null。
 * visitorId + language（2026-12-01）：服务端按观察者语言翻译正文（translatedText），
 * 原文始终在 text 里，展示侧必须保留「查看原文」入口。 */
export async function fetchFeed(visitorId?: string, language?: string): Promise<FeedResponse | null> {
  try {
    const params = new URLSearchParams()
    if (visitorId) params.set("visitor", visitorId)
    if (language) params.set("lang", language)
    const query = params.toString()
    const res = await fetch(`/api/feed${query ? `?${query}` : ""}`)
    if (!res.ok) return null
    return (await res.json()) as FeedResponse
  } catch {
    return null
  }
}

/** GET /api/user/{uuid}/posts（2026-12-03）：按作者直查动态（他人主页动态 tab）。
 * 不经过全站 50 条窗口，帖子掉出全站最新窗口也能看到；失败返回 null。 */
export async function fetchUserPosts(userId: string): Promise<FeedPost[] | null> {
  try {
    const res = await fetch(`/api/user/${encodeURIComponent(userId)}/posts`)
    if (!res.ok) return null
    const data = (await res.json()) as FeedResponse
    return data.posts
  } catch {
    return null
  }
}

export type PostOutcome =
  | { ok: true; post: FeedPost; rewarded: boolean }
  | { ok: false; code: string }

/** GET /api/my-rooms：发帖附房间用的候选列表（我建的、生命期内自建房）；失败 null。 */
export async function fetchMyRooms(visitorId: string): Promise<MyRoomsEntry[] | null> {
  try {
    const res = await fetch(`/api/my-rooms?visitor=${encodeURIComponent(visitorId)}`)
    if (!res.ok) return null
    const body = (await res.json()) as { rooms?: MyRoomsEntry[] }
    return Array.isArray(body.rooms) ? body.rooms : null
  } catch {
    return null
  }
}

/** POST /api/feed：发帖（每日限 5、前 3 帖有奖，判奖全在服务端）。
 * images：压缩 dataURL 配图（最多 4 张）；roomSlug：附带自己的房间（2026-12-01）。 */
export async function createPost(
  text: string,
  meta: {
    name: string
    countryCode?: string
    gender?: string
    avatar?: string
    images?: string[]
    roomSlug?: string
  },
): Promise<PostOutcome> {
  try {
    const res = await fetch("/api/feed", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ visitorId: getVisitorId(), text, ...meta }),
    })
    const body = (await res.json().catch(() => null)) as
      | { ok?: boolean; post?: FeedPost; rewarded?: boolean; error?: string }
      | null
    if (res.ok && body?.ok && body.post) {
      return { ok: true, post: body.post, rewarded: body.rewarded === true }
    }
    return { ok: false, code: body?.error ?? "bad_request" }
  } catch {
    return { ok: false, code: "network" }
  }
}

/** POST /api/feed-delete：只删得了自己的帖。 */
export async function deletePost(postId: string): Promise<SimpleActionOutcome> {
  try {
    const res = await fetch("/api/feed-delete", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ visitorId: getVisitorId(), postId }),
    })
    if (res.ok) return { ok: true }
    const body = (await res.json().catch(() => null)) as { error?: string } | null
    return { ok: false, code: body?.error ?? "bad_request" }
  } catch {
    return { ok: false, code: "network" }
  }
}

export type EditPostOutcome = { ok: true; post: FeedPost } | { ok: false; code: string }

/** POST /api/feed-edit：编辑自己的帖（服务端更新原帖并清译文缓存）。
 * images：压缩 dataURL 配图（可空 = 清空配图）；roomSlug 空串 = 移除附带房间。 */
export async function updatePost(
  postId: string,
  text: string,
  images: string[],
  roomSlug: string,
): Promise<EditPostOutcome> {
  try {
    const res = await fetch("/api/feed-edit", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ visitorId: getVisitorId(), postId, text, images, roomSlug }),
    })
    const body = (await res.json().catch(() => null)) as
      | { ok?: boolean; post?: FeedPost; error?: string }
      | null
    if (res.ok && body?.ok && body.post) return { ok: true, post: body.post }
    return { ok: false, code: body?.error ?? "bad_request" }
  } catch {
    return { ok: false, code: "network" }
  }
}

export type GiftOutcome = { ok: true } | { ok: false; code: string }

/** POST /api/gift：送礼三档（5/20/100 全额到账，扣款校验在服务端）。 */
export async function sendGift(
  toId: string,
  amount: number,
  fromName: string,
): Promise<GiftOutcome> {
  try {
    const res = await fetch("/api/gift", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ fromId: getVisitorId(), toId, amount, fromName }),
    })
    if (res.ok) return { ok: true }
    const body = (await res.json().catch(() => null)) as { error?: string } | null
    return { ok: false, code: body?.error ?? "bad_request" }
  } catch {
    return { ok: false, code: "network" }
  }
}

export type GreetOutcome = { ok: true } | { ok: false; code: string }

/** POST /api/greet：打招呼（发起花 5✦ 附一句话，≤60 字），带发起者快照名。 */
export async function sendGreet(
  toId: string,
  text: string,
  meta: { name: string; countryCode?: string },
): Promise<GreetOutcome> {
  try {
    const res = await fetch("/api/greet", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ fromId: getVisitorId(), toId, fromName: meta.name, countryCode: meta.countryCode, text }),
    })
    if (res.ok) return { ok: true }
    const body = (await res.json().catch(() => null)) as { error?: string } | null
    return { ok: false, code: body?.error ?? "bad_request" }
  } catch {
    return { ok: false, code: "network" }
  }
}

/** 打招呼结果（SimpleActionOutcome：code 为普通 string）。 */
export type InviteOutcome = { ok: true } | { ok: false; code: string }

/**
 * POST /api/invite：邀请对方进我最近的房间（2026-12-01）。免费操作，
 * 落对方收件箱 kind "invite"（带 slug），点击直接进房。失败返回错误码。
 */
export async function sendInvite(
  toId: string,
  slug: string,
  meta: { name: string; countryCode?: string },
): Promise<InviteOutcome> {
  try {
    const res = await fetch("/api/invite", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ fromId: getVisitorId(), toId, slug, fromName: meta.name, countryCode: meta.countryCode }),
    })
    if (res.ok) return { ok: true }
    const body = (await res.json().catch(() => null)) as { error?: string } | null
    return { ok: false, code: body?.error ?? "bad_request" }
  } catch {
    return { ok: false, code: "network" }
  }
}

/** GET /api/user/{uuid}/gifts：某人收到的礼物（主页礼物段）；失败返回 null。 */
export async function fetchUserGifts(visitorId: string): Promise<GiftRecord[] | null> {
  try {
    const res = await fetch(`/api/user/${encodeURIComponent(visitorId)}/gifts`)
    if (!res.ok) return null
    return ((await res.json()) as { gifts?: GiftRecord[] }).gifts ?? null
  } catch {
    return null
  }
}

/** GET /api/user/{uuid}/stats：用户公开数字统计（成就 tab）；失败返回 null。 */
export async function fetchUserStats(visitorId: string): Promise<UserStats | null> {
  try {
    const res = await fetch(`/api/user/${encodeURIComponent(visitorId)}/stats`)
    if (!res.ok) return null
    return (await res.json()) as UserStats
  } catch {
    return null
  }
}
