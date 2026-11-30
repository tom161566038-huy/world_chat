/**
 * 房间目录 HTTP API（阶段 9）：创建/查询自建房间、拉房间列表与在房人数。
 * 匿名访客 id（创建限流用）：随机 UUID 存 localStorage，与身份档案分开。
 * 阶段 18 起兼管全局档案/照片墙/收件箱（目录 DO 单实例，按需 HTTP 拉取）。
 */
import type { CreateRoomInput, RoomApiErrorCode, RoomsListResponse } from "../shared/roomDirectory"
import type { GlobalProfile, InboxResponse, Room } from "../shared/types"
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

/** GET /api/user/{uuid}/photos：6 槽照片墙，缺槽为 null。 */
export async function fetchUserPhotos(visitorId: string): Promise<Array<string | null> | null> {
  try {
    const res = await fetch(`/api/user/${encodeURIComponent(visitorId)}/photos`)
    if (!res.ok) return null
    return ((await res.json()) as { photos?: Array<string | null> }).photos ?? null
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

/** POST /api/me/photo：单槽照片上传/覆盖（image = 压缩 dataURL；null = 删除）。 */
export async function savePhoto(
  visitorId: string,
  index: number,
  image: string | null,
): Promise<{ ok: boolean; code?: string }> {
  try {
    const res = await fetch("/api/me/photo", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ visitorId, index, image }),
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
