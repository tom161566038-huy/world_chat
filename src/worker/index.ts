import { BUILTIN_ROOMS, BUILTIN_ROOM_IDS } from "../shared/rooms"
import {
  IMAGE_DATA_URL_PATTERN,
  MAX_AVATAR_DATAURL_CHARS,
  MAX_HERO_IMAGE_CHARS,
  isPresetAvatarColor,
  isValidVisitorId,
} from "../shared/profile"
import type { AvatarStatus, GlobalProfile } from "../shared/types"
import { RoomDirectoryDurableObject } from "./rooms/RoomDirectoryDurableObject"
import { RoomDurableObject } from "./rooms/RoomDurableObject"
import { moderateAvatar } from "./moderation/avatarAi"
import { summarizeRoomVibe, type VibeSampleMessage } from "./rooms/vibeAi"
import type { TranslateEnv } from "./translate/provider"
import type { RoomsListResponse } from "../shared/roomDirectory"

export { RoomDurableObject, RoomDirectoryDurableObject }

export interface Env extends TranslateEnv {
  ROOM: DurableObjectNamespace
  ROOM_DIRECTORY: DurableObjectNamespace
  /** 静态资源绑定：/r/<slug>、/privacy、/terms 等前端路由回 index.html。 */
  ASSETS: Fetcher
  /**
   * 只读举报查看入口的密钥（阶段 10，wrangler secret，不入仓库）。
   * 未配置时 /admin/reports 直接 404，等同入口不存在。
   */
  REPORTS_ADMIN_KEY?: string
}

/** 目录 DO 是单一实例，固定名字即可。 */
function directoryStub(env: Env): DurableObjectStub {
  return env.ROOM_DIRECTORY.get(env.ROOM_DIRECTORY.idFromName("directory"))
}

/** 氛围摘要：只抽检当前 ≥3 人的热门房。 */
const VIBE_HOT_MIN_OCCUPANCY = 3
/** 至少几条消息才值得调 AI（空房闲聊门槛）。 */
const VIBE_MIN_MESSAGES = 3
/** 单次列表请求最多串行刷新几间房，避免 waitUntil 拖太久。 */
const VIBE_REFRESH_BATCH = 3

/**
 * 房间列表返回后异步刷新热门房氛围摘要（阶段 21）。
 * fail-soft：任何错误只打日志，绝不影响已返回的列表响应。
 * 闸门：occupancy≥3 → 有足够原文 → 目录 vibe-begin（30min + 日帽 50）→ glm。
 */
async function refreshHotRoomVibes(env: Env, list: RoomsListResponse): Promise<void> {
  if (!env.AI) return
  // 只抽公开列表可见的房（内置 + 列表里的自建）；私密心动房即使有人数也不烧额度
  const publicSlugs = new Set<string>([
    ...BUILTIN_ROOM_IDS,
    ...list.rooms.map((room) => room.slug),
  ])
  const hot = Object.entries(list.occupancy)
    .filter(
      ([slug, count]) =>
        publicSlugs.has(slug) && typeof count === "number" && count >= VIBE_HOT_MIN_OCCUPANCY,
    )
    .sort((a, b) => b[1] - a[1])
    .map(([slug]) => slug)
  if (hot.length === 0) return

  let refreshed = 0
  for (const slug of hot) {
    if (refreshed >= VIBE_REFRESH_BATCH) break
    try {
      const sampleRes = await env.ROOM.get(env.ROOM.idFromName(slug)).fetch(
        "https://room/vibe-sample",
      )
      if (!sampleRes.ok) continue
      const sample = (await sampleRes.json().catch(() => null)) as {
        messages?: VibeSampleMessage[]
      } | null
      const messages = Array.isArray(sample?.messages) ? sample.messages : []
      if (messages.length < VIBE_MIN_MESSAGES) continue

      const begin = await directoryStub(env).fetch("https://directory/vibe-begin", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ slug }),
      })
      if (begin.status === 429) break // 全站日帽用尽，后面的房也不再试
      if (!begin.ok) continue // 409 节流 / 404 等：跳过该房

      refreshed += 1
      try {
        const text = await summarizeRoomVibe(env.AI, messages)
        await directoryStub(env).fetch("https://directory/vibe", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ slug, text }),
        })
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        console.error("[vibe] 摘要生成失败", slug, message.slice(0, 200))
        // begin 已推进 refreshedAt，旧文案继续展示
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      console.error("[vibe] 刷新编排失败", slug, message.slice(0, 200))
    }
  }
}

/**
 * POST /api/me 的审核编排（阶段 18）：文字字段直接落目录 DO；头像新图
 * （与已过审的现存头像不同）才走 AI 审核——额度 → llava 看图 → glm 判定 →
 * 日志 → 落盘。fail-closed：AI 挂/超时/额度尽一律不落新图，文字字段照常
 * 保存并返回 busy 标记（200 + 标记位，前端提示重试，不整体失败）。
 * 响应 avatarStatus：approved / rejected / none，busy 仅存在于响应，
 * 永不落存储。
 */
async function handleSaveMe(request: Request, env: Env): Promise<Response> {
  let body: { visitorId?: string; profile?: Partial<GlobalProfile> }
  try {
    body = JSON.parse(await request.text()) as typeof body
  } catch {
    return Response.json({ error: "bad_request" }, { status: 400 })
  }
  const visitorId = (body.visitorId ?? "").trim()
  const input = body.profile
  if (!isValidVisitorId(visitorId) || !input) {
    return Response.json({ error: "bad_request" }, { status: 400 })
  }
  const rawAvatar = typeof input.avatar === "string" ? input.avatar : ""
  // 背景墙原图（2026-12-02）：与头像同一张照片的高清版，随头像上传一起走。
  // 形状不合法直接 400（真客户端不会发出这种请求）；未上传头像的路径一律
  // 不落新 hero（保留存量），杜绝只刷背景墙绕过头像审核。
  const rawHero = typeof input.heroImage === "string" ? input.heroImage : ""
  const heroUsable =
    rawHero !== "" &&
    IMAGE_DATA_URL_PATTERN.test(rawHero) &&
    rawHero.length <= MAX_HERO_IMAGE_CHARS
  if (rawHero !== "" && !heroUsable) {
    return Response.json({ error: "bg_invalid" }, { status: 400 })
  }
  delete (input as { heroImage?: string }).heroImage

  // 头像的四种走向，各自组装真正落盘的 profile（avatar/avatarStatus 只听编排的）
  let toSave: Partial<GlobalProfile>
  let respondedStatus: "approved" | "rejected" | "none" | "busy"

  /**
   * 带上文字字段，头像字段按结论覆盖（avatar 为 null = 不落任何头像）。
   * hero 同理：不传 = 不落（背景墙撤掉/清掉）；传字符串 = 落这张
   * （只传已过审的现图，或头像与本图双双过审的新图）。
   */
  const compose = (
    status: AvatarStatus,
    avatar: string | null,
    hero?: string,
  ): Partial<GlobalProfile> => {
    const next: Partial<GlobalProfile> = { ...input, avatarStatus: status }
    delete next.avatar
    if (avatar !== null) next.avatar = avatar
    delete next.heroImage
    if (hero) next.heroImage = hero
    return next
  }

  if (rawAvatar === "" || isPresetAvatarColor(rawAvatar)) {
    // 没传头像或预设色：不涉及审核，preset 色直接落
    toSave = compose("none", rawAvatar === "" ? null : rawAvatar)
    respondedStatus = "none"
  } else if (
    !IMAGE_DATA_URL_PATTERN.test(rawAvatar) ||
    rawAvatar.length > MAX_AVATAR_DATAURL_CHARS
  ) {
    return Response.json({ error: "bg_invalid" }, { status: 400 })
  } else {
    // 上传了新图：先读现存档案——与已过审头像完全相同就复用结论，不重复烧额度
    const dirResponse = await directoryStub(env).fetch(
      `https://directory/user?visitorId=${encodeURIComponent(visitorId)}`,
    )
    const current = dirResponse.ok
      ? ((await dirResponse.json().catch(() => null)) as { profile?: GlobalProfile | null })
        .profile ?? null
      : null
    if (rawAvatar === (current?.avatar ?? "") && current?.avatarStatus === "approved") {
      // 头像与已过审存量相同：复用结论。hero 只在原样重发时保留（不重复审）
      toSave = compose("approved", rawAvatar, current?.heroImage)
      respondedStatus = "approved"
    } else {
      // 真新图：先消费额度（每ID每日 5 次、全站每日 300 次，美东日界）
      const quota = await directoryStub(env).fetch("https://directory/mod-quota", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ visitorId }),
      })
      const reportVerdict = (verdict: "approved" | "rejected" | "error", caption: string) =>
        directoryStub(env)
          .fetch("https://directory/mod-log", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ visitorId, verdict, caption }),
          })
          .catch(() => undefined)
      if (!quota.ok) {
        // 额度尽：fail-closed 不落新图，保留现有头像与状态，文字照常保存
        toSave = compose(current?.avatarStatus ?? "none", current?.avatar ?? null, current?.heroImage)
        respondedStatus = "busy"
      } else if (!env.AI) {
        await reportVerdict("error", "no AI binding")
        toSave = compose(current?.avatarStatus ?? "none", current?.avatar ?? null, current?.heroImage)
        respondedStatus = "busy"
      } else {
        try {
          const result = await moderateAvatar(env.AI, rawAvatar)
          await reportVerdict(result.verdict, result.caption)
          if (result.verdict === "approved") {
            // 头像过审：背景墙原图（同一张照片的高清版，2026-12-02）再单独
            // 过一遍审核——两图各自过审，客户端没法借其中一张夹带未审内容；
            // hero 审核挂了/被拒只撤墙图，头像结论不受影响
            let hero: string | undefined = current?.heroImage
            if (heroUsable && rawHero !== (current?.heroImage ?? "")) {
              try {
                const heroResult = await moderateAvatar(env.AI, rawHero)
                await reportVerdict(heroResult.verdict, `hero: ${heroResult.caption}`)
                hero = heroResult.verdict === "approved" ? rawHero : current?.heroImage
              } catch (heroError) {
                const heroMessage = heroError instanceof Error ? heroError.message : String(heroError)
                console.error("[moderation] 背景墙原图审核失败（fail-closed）", heroMessage)
                await reportVerdict("error", `hero: ${heroMessage.slice(0, 280)}`)
              }
            }
            toSave = compose("approved", rawAvatar, hero)
            respondedStatus = "approved"
          } else {
            // 被拒：图片绝不落盘（隐私承诺），保留现有头像与状态
            toSave = compose(current?.avatarStatus ?? "none", current?.avatar ?? null, current?.heroImage)
            respondedStatus = "rejected"
          }
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error)
          console.error("[moderation] 头像审核失败（fail-closed）", message)
          await reportVerdict("error", message.slice(0, 300))
          toSave = compose(current?.avatarStatus ?? "none", current?.avatar ?? null, current?.heroImage)
          respondedStatus = "busy"
        }
      }
    }
  }

  const saveResponse = await directoryStub(env).fetch("https://directory/me", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ visitorId, profile: toSave }),
  })
  if (!saveResponse.ok) {
    const error = ((await saveResponse.json().catch(() => null)) as { error?: string } | null)
      ?.error
    return Response.json({ error: error ?? "bad_request" }, { status: saveResponse.status })
  }
  const { profile } = (await saveResponse.json()) as { profile: GlobalProfile }
  return Response.json({ ok: true, profile, avatarStatus: respondedStatus })
}

/**
 * 取单个房间的只读举报快照：转发到该房间 DO 的 GET /reports。
 * 标题尽力而为——内置房间用内置名，自建房间查目录（已过期清理的查不到，
 * 返回 null），查不到不影响举报本身。
 */
async function adminRoomReports(
  env: Env,
  slug: string,
): Promise<{ slug: string; kind: "builtin" | "user" | "unknown"; title: string | null; reports: unknown[] }> {
  let kind: "builtin" | "user" | "unknown" = "unknown"
  let title: string | null = null
  if (BUILTIN_ROOM_IDS.has(slug)) {
    kind = "builtin"
    title = BUILTIN_ROOMS.find((room) => room.slug === slug)?.title ?? null
  } else {
    const dirResponse = await directoryStub(env).fetch(
      `https://directory/room/${encodeURIComponent(slug)}`,
    )
    if (dirResponse.ok) {
      const room = (
        (await dirResponse.json()) as { room?: { title?: string } }
      ).room
      kind = "user"
      title = room?.title ?? null
    }
  }
  const stub = env.ROOM.get(env.ROOM.idFromName(slug))
  const response = await stub.fetch(`https://room/reports`)
  const reports = response.ok
    ? ((await response.json()) as { reports?: unknown[] }).reports ?? []
    : []
  return { slug, kind, title, reports }
}

/** worldchat.chat 的香港 Caddy 反代出口公网 IPv4（该机无公网 IPv6）。 */
const HK_CADDY_PROXY_IP = "119.28.55.95"

/** 国家码统一规范化：两位大写字母，排除 XX/T1 等识别失败值。 */
function normalizeCountry(raw: string | null | undefined): string | null {
  const normalized = (raw ?? "").trim().toUpperCase()
  return /^[A-Z]{2}$/.test(normalized) && normalized !== "XX" && normalized !== "T1"
    ? normalized
    : null
}

/** 合法公网 IPv4：排除私网、回环、链路本地、CGNAT、组播与保留段。 */
function isPublicIpv4(ip: string): boolean {
  const parts = ip.split(".")
  if (parts.length !== 4) return false
  const octets: number[] = []
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return false
    if (part.length > 1 && part.startsWith("0")) return false
    const n = Number(part)
    if (n > 255) return false
    octets.push(n)
  }
  const a = octets[0] ?? -1
  const b = octets[1] ?? -1
  if (a === 0 || a === 10 || a === 127) return false
  if (a === 172 && b >= 16 && b <= 31) return false
  if (a === 192 && b === 168) return false
  if (a === 169 && b === 254) return false
  if (a === 100 && b >= 64 && b <= 127) return false
  if (a >= 224) return false
  return true
}

/** 合法公网 IPv6：借 URL 解析校验格式，排除回环、未指定、ULA 与链路本地。 */
function isPublicIpv6(ip: string): boolean {
  let hostname: string
  try {
    hostname = new URL(`http://[${ip}]/`).hostname
  } catch {
    return false
  }
  if (!hostname.startsWith("[") || !hostname.endsWith("]")) return false
  const lower = hostname.slice(1, -1).toLowerCase()
  if (lower === "::" || lower === "::1") return false
  // IPv4 映射地址（::ffff:x.x.x.x 或十六进制 ::ffff:xxxx:xxxx）按内嵌 IPv4 判定
  if (lower.startsWith("::ffff:")) {
    const tail = lower.slice(7)
    if (tail.includes(".")) return isPublicIpv4(tail)
    const groups = tail.split(":")
    const hi = groups.length === 2 ? parseInt(groups[0] ?? "", 16) : NaN
    const lo = groups.length === 2 ? parseInt(groups[1] ?? "", 16) : NaN
    if ([hi, lo].every((n) => !Number.isNaN(n) && n >= 0 && n <= 0xffff)) {
      return isPublicIpv4(`${hi >> 8}.${hi & 0xff}.${lo >> 8}.${lo & 0xff}`)
    }
    return false
  }
  const firstGroup = lower.split("::")[0]?.split(":")[0] ?? ""
  if (firstGroup.length >= 2) {
    const high = parseInt(firstGroup.slice(0, 2), 16)
    if (!Number.isNaN(high)) {
      if ((high & 0xfe) === 0xfc) return false // fc00::/7 ULA
      if (high === 0xfe) return false // fe80::/10 链路本地（含 site-local）
    }
  }
  return true
}

function isValidPublicClientIp(ip: string): boolean {
  return ip.includes(":") ? isPublicIpv6(ip) : isPublicIpv4(ip)
}

/**
 * 反代场景下的客户 IP → 国家码：免费 ipwho.is 为主、api.country.is 兜底，
 * 约 800ms 超时，失败/超时返回 null（绝不退回代理所在的 HK）。
 * 结果按 IP 用 Cache API 缓存（命中数小时、失败数分钟），降低外部依赖。
 * 原始 IP 不写入日志与存储。
 */
async function lookupClientIpCountry(ip: string): Promise<string | null> {
  const cacheKey = new Request(`https://geo.worldchat.internal/${ip}`)
  const cached = await caches.default.match(cacheKey)
  if (cached) {
    return normalizeCountry(((await cached.json()) as { country?: string | null }).country)
  }
  const fetchCountry = async (endpoint: string, pick: (data: unknown) => string | null) => {
    const controller = new AbortController()
    setTimeout(() => controller.abort(), 800)
    const response = await fetch(endpoint, { signal: controller.signal })
    if (!response.ok) return null
    return pick(await response.json())
  }
  let country: string | null = null
  try {
    country = await fetchCountry(
      `https://ipwho.is/${ip}?fields=success,country_code`,
      (data) => {
        const d = data as { success?: boolean; country_code?: string }
        return d.success === true ? d.country_code ?? null : null
      },
    )
    if (!country) {
      country = await fetchCountry(`https://api.country.is/${ip}`, (data) => {
        return (data as { country?: string }).country ?? null
      })
    }
  } catch {
    country = null
  }
  const normalized = normalizeCountry(country)
  await caches.default.put(
    cacheKey,
    new Response(JSON.stringify({ country: normalized }), {
      headers: { "Cache-Control": normalized ? "max-age=21600" : "max-age=300" },
    }),
  )
  return normalized
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url)

    if (url.pathname === "/ws") {
      const roomId = url.searchParams.get("room") ?? ""
      let closesAt: number | undefined
      let roomTheme: string | undefined
      if (BUILTIN_ROOM_IDS.has(roomId)) {
        // 内置房间始终开放，直接放行
      } else {
        // 自建房间：查目录，未知/已关闭一律拒绝（不依赖前端判断）
        const dirResponse = await directoryStub(env).fetch(
          `https://directory/room/${encodeURIComponent(roomId)}`,
        )
        if (!dirResponse.ok) {
          return new Response(dirResponse.status === 410 ? "Room closed" : "Unknown room", {
            status: 404,
          })
        }
        const room = ((await dirResponse.json()) as {
          room?: { closesAt?: number; theme?: string }
        }).room
        if (!room || typeof room.closesAt !== "number" || Date.now() >= room.closesAt) {
          return new Response("Room closed", { status: 404 })
        }
        closesAt = room.closesAt
        roomTheme = room.theme
      }
      // 每个房间一个 Durable Object 实例，天然隔离连接与消息；
      // 自建房间把 closesAt 一并带给 DO（它据此设 Alarm、到点关闭）
      const id = env.ROOM.idFromName(roomId)
      const forwardUrl = new URL(request.url)
      // 转发会透传客户端 query：theme 必须先清掉再按目录记录回填，
      // 否则任何人都能用 ?theme= 给房间种一个伪造背景（阶段 16）
      forwardUrl.searchParams.delete("theme")
      if (closesAt !== undefined) forwardUrl.searchParams.set("closesAt", String(closesAt))
      if (roomTheme !== undefined) forwardUrl.searchParams.set("theme", roomTheme)
      return env.ROOM.get(id).fetch(new Request(forwardUrl, request))
    }

    // 边缘国家码（游客身份阶段）。两条路径：
    // 1. 走 worldchat.chat（香港 Caddy 反代 → workers.dev）：Cloudflare 看到的
    //    连接方一律是香港机（cf.country 恒为 HK），不可信。只认 Cloudflare
    //    自己设置的 CF-Connecting-IP，且仅当它等于已知反代出口时，才读取
    //    Caddy 覆盖写入的 X-WorldChat-Client-IP（客户端伪造不了），校验为
    //    公网 IP 后用免费接口解析国家；失败返回 null，绝不退回 HK。
    //    不读 X-Forwarded-For（客户端可伪造并被追加）。
    // 2. 直连 workers.dev（含本地 wrangler dev，无 CF-Connecting-IP）：
    //    仍用 Cloudflare 请求自带的 country，不接付费 GeoIP。
    // 两种路径识别失败都返回 null，客户端不清已有国家码；
    // 原始 IP 不写入存储、日志或档案。
    if (url.pathname === "/api/geo" && request.method === "GET") {
      let country: string | null = null
      if (request.headers.get("cf-connecting-ip") === HK_CADDY_PROXY_IP) {
        const clientIp = request.headers.get("x-worldchat-client-ip") ?? ""
        if (isValidPublicClientIp(clientIp)) {
          country = await lookupClientIpCountry(clientIp)
        }
      } else {
        const cfCountry = request.cf?.country
        const raw =
          (typeof cfCountry === "string" ? cfCountry : "") ||
          request.headers.get("cf-ipcountry") ||
          ""
        country = normalizeCountry(raw)
      }
      return Response.json({ country })
    }

    // 房间目录 API（阶段 9）：同源 HTTP，创建限流在目录 DO 里做
    if (url.pathname === "/api/rooms" && request.method === "POST") {
      // 阶段 17：system/private 是 Room DO 内部创建心动私聊房的标记，
      // 客户端请求一律剥掉——能进目录创建私密房的只有内部调用
      let body: Record<string, unknown>
      try {
        body = JSON.parse(await request.text()) as Record<string, unknown>
      } catch {
        return Response.json({ error: "bad_request" }, { status: 400 })
      }
      delete body.system
      delete body.private
      // 阶段 18：members/memberNames 是 Room DO 创建私聊房时的成员索引
      //（目录据此写 mroom），与 system 同级只在内部调用可信，客户端请求剥掉
      delete body.members
      delete body.memberNames
      return directoryStub(env).fetch("https://directory/create", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      })
    }
    if (url.pathname === "/api/rooms" && request.method === "GET") {
      // 阶段 21：列表立刻返回（含已有 vibes）；热门房摘要刷新丢进 waitUntil，
      // AI 挂了也不挡大厅——下次列表轮询再带上新文案。
      const listResponse = await directoryStub(env).fetch("https://directory/list")
      if (listResponse.ok) {
        try {
          const list = (await listResponse.clone().json()) as RoomsListResponse
          ctx.waitUntil(
            refreshHotRoomVibes(env, list).catch((error) => {
              console.error(
                "[vibe] waitUntil 失败",
                error instanceof Error ? error.message : String(error),
              )
            }),
          )
        } catch {
          // clone/json 失败就跳过刷新，列表本身照常返回
        }
      }
      return listResponse
    }
    const roomMatch = /^\/api\/room\/([a-z0-9]+)$/.exec(url.pathname)
    if (roomMatch && request.method === "GET") {
      // ?creator= 由目录比对后附 isCreator 瞬态布尔（阶段 16，前端显示背景入口）
      const creator = url.searchParams.get("creator")
      const dirUrl = `https://directory/room/${roomMatch[1] ?? ""}${creator ? `?creator=${encodeURIComponent(creator)}` : ""}`
      return directoryStub(env).fetch(dirUrl)
    }

    // 房间背景管理（阶段 16）：仅自建房间、仅房主。内置房间一律 404。
    const roomBgMatch = /^\/api\/room\/([a-z0-9]+)\/(theme|background)$/.exec(url.pathname)
    if (roomBgMatch && request.method === "POST") {
      const slug = roomBgMatch[1] ?? ""
      if (BUILTIN_ROOM_IDS.has(slug)) return new Response("Not Found", { status: 404 })
      let body: { theme?: string | null; image?: string | null; creatorId?: string }
      try {
        body = JSON.parse(await request.text()) as typeof body
      } catch {
        return Response.json({ error: "bad_request" }, { status: 400 })
      }
      const creatorId = (body.creatorId ?? "").trim()
      if (!creatorId) return Response.json({ error: "bad_request" }, { status: 400 })
      // 阶段 17 审阅修订：自建房的背景不再房主专属——房主不在房时仍可
      // （verify-creator 快路径），否则任一在房成员都能改（Room DO 只认
      // 活跃会话）。目录那份鉴权用 viaMember 标记放行（内部信任链，
      // 与 system:true 同级；客户端无法直连目录 DO）。
      const verify = await directoryStub(env).fetch("https://directory/verify-creator", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ slug, creatorId }),
      })
      let viaMember = false
      if (!verify.ok) {
        const stub = env.ROOM.get(env.ROOM.idFromName(slug))
        const memberResponse = await stub.fetch("https://room/has-member", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ userId: creatorId }),
        })
        const member =
          ((await memberResponse.json().catch(() => null)) as { member?: boolean } | null)
            ?.member === true
        if (!member) {
          const error = ((await verify.json().catch(() => null)) as { error?: string } | null)
            ?.error
          return Response.json({ error: error ?? "forbidden" }, { status: verify.status })
        }
        viaMember = true
      }

      if (roomBgMatch[2] === "theme") {
        // 换主题：目录先鉴权并写 Room 记录，再同步 Room DO 的 bg 键并广播；
        // DO 那步失败时重试即可自愈（目录是权威）。viaMember = 已通过
        // 在房成员校验（非房主），目录据此放行。
        const dirResponse = await directoryStub(env).fetch("https://directory/theme", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ slug, theme: body.theme ?? null, creatorId, viaMember }),
        })
        if (!dirResponse.ok) {
          const error = ((await dirResponse.json().catch(() => null)) as { error?: string } | null)
            ?.error
          return Response.json({ error: error ?? "bad_request" }, { status: dirResponse.status })
        }
        const stub = env.ROOM.get(env.ROOM.idFromName(slug))
        const bgResponse = await stub.fetch("https://room/bg", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body.theme ? { theme: body.theme } : { theme: null }),
        })
        return bgResponse.ok
          ? new Response(null, { status: 204 })
          : new Response(null, { status: 502 })
      }

      // 上传/删除自定义图片：Worker 先按长度预检（大包不进鉴权）——
      // 房主/在房成员身份已在上方统一鉴权，这里直接交给 Room DO sanitize + 限流。
      const image = body.image ?? null
      if (image !== null && image.length > 320_000) {
        return Response.json({ error: "bg_too_large" }, { status: 400 })
      }
      const stub = env.ROOM.get(env.ROOM.idFromName(slug))
      const bgResponse = await stub.fetch("https://room/bg", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ image }),
      })
      if (bgResponse.ok) return new Response(null, { status: 204 })
      const error = ((await bgResponse.json().catch(() => null)) as { error?: string } | null)?.error
      return Response.json({ error: error ?? "bad_request" }, { status: bgResponse.status })
    }

    // ── 全局档案 / 照片墙 / 收件箱（阶段 18）────────────────────────
    // visitorId UUID 即凭证（与 join/creator 参数同级取舍）；读路径无敏感
    // 数据，写路径在目录 DO 里限流 + 限容。目录 DO 无公网入口，这里只做
    // 校验与转发，唯一重逻辑是 /api/me 的头像 AI 审核编排（目录无 env.AI）。
    const uuidQuery = url.searchParams.get("visitor") ?? ""
    if (url.pathname === "/api/me" && request.method === "GET") {
      if (!isValidVisitorId(uuidQuery)) return Response.json({ error: "bad_request" }, { status: 400 })
      return directoryStub(env).fetch(
        `https://directory/user?visitorId=${encodeURIComponent(uuidQuery)}`,
      )
    }
    const userMatch = /^\/api\/user\/([0-9a-f-]{36})$/.exec(url.pathname)
    if (userMatch && request.method === "GET") {
      return directoryStub(env).fetch(
        `https://directory/user?visitorId=${encodeURIComponent(userMatch[1] ?? "")}`,
      )
    }
    const photosMatch = /^\/api\/user\/([0-9a-f-]{36})\/photos$/.exec(url.pathname)
    if (photosMatch && request.method === "GET") {
      return directoryStub(env).fetch(
        `https://directory/user-photos?visitorId=${encodeURIComponent(photosMatch[1] ?? "")}`,
      )
    }
    // 头像原图（阶段 25 补丁）：列表脱敏不回 dataURL，客户端按行懒加载此路由。
    // dataURL 解包成真图片响应（img src 可直接用），短缓存保证改头像后分钟级生效。
    const avatarMatch = /^\/api\/user\/([0-9a-f-]{36})\/avatar$/.exec(url.pathname)
    if (avatarMatch && request.method === "GET") {
      const res = await directoryStub(env).fetch(
        `https://directory/avatar?visitorId=${encodeURIComponent(avatarMatch[1] ?? "")}`,
      )
      if (!res.ok) return res
      const body = (await res.json().catch(() => null)) as { avatar?: string | null } | null
      const dataUrl = body?.avatar
      if (!dataUrl || !dataUrl.startsWith("data:image/")) {
        return new Response(null, { status: 404 })
      }
      const comma = dataUrl.indexOf(",")
      const mime = dataUrl.slice(5, comma).split(";")[0] ?? "image/jpeg"
      const bytes = Uint8Array.from(atob(dataUrl.slice(comma + 1)), (c) => c.charCodeAt(0))
      return new Response(bytes, {
        headers: { "content-type": mime, "cache-control": "public, max-age=120" },
      })
    }
    if (url.pathname === "/api/inbox" && request.method === "GET") {
      if (!isValidVisitorId(uuidQuery)) return Response.json({ error: "bad_request" }, { status: 400 })
      return directoryStub(env).fetch(
        `https://directory/inbox?visitorId=${encodeURIComponent(uuidQuery)}`,
      )
    }
    if (url.pathname === "/api/inbox/read" && request.method === "POST") {
      return directoryStub(env).fetch("https://directory/inbox-read", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: await request.text(),
      })
    }
    if (url.pathname === "/api/me/photo" && request.method === "POST") {
      // 照片墙单槽覆盖写：形状/限长/限流都在目录 DO 校验，原样转发
      return directoryStub(env).fetch("https://directory/photo", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: await request.text(),
      })
    }
    if (url.pathname === "/api/me/delete" && request.method === "POST") {
      return directoryStub(env).fetch("https://directory/me-delete", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: await request.text(),
      })
    }
    if (url.pathname === "/api/me" && request.method === "POST") {
      return handleSaveMe(request, env)
    }

    // 星币钱包（阶段 19A）：读钱包态 / 每日打卡，校验后转发目录 DO
    if (url.pathname === "/api/wallet" && request.method === "GET") {
      if (!isValidVisitorId(uuidQuery)) return Response.json({ error: "bad_request" }, { status: 400 })
      return directoryStub(env).fetch(
        `https://directory/wallet?visitorId=${encodeURIComponent(uuidQuery)}`,
      )
    }
    if (url.pathname === "/api/checkin" && request.method === "POST") {
      return directoryStub(env).fetch("https://directory/checkin", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: await request.text(),
      })
    }

    // ── 关注体系 / 动态 / 礼物 / 打招呼（阶段 19B）────────────────
    // 与钱包同一信任模型：visitorId UUID 即凭证，Worker 只做校验与转发，
    // 业务校验（限流/余额/快照清洗）全在目录 DO。POST body 原样透传。
    if (url.pathname === "/api/buddies" && request.method === "GET") {
      if (!isValidVisitorId(uuidQuery)) return Response.json({ error: "bad_request" }, { status: 400 })
      return directoryStub(env).fetch(
        `https://directory/buddies?visitorId=${encodeURIComponent(uuidQuery)}`,
      )
    }
    // 「心动你的人」实名列表（2026-12-01）：收件箱 liked_you 按发起者去重
    if (url.pathname === "/api/liked-you" && request.method === "GET") {
      if (!isValidVisitorId(uuidQuery)) return Response.json({ error: "bad_request" }, { status: 400 })
      return directoryStub(env).fetch(
        `https://directory/liked-you?visitorId=${encodeURIComponent(uuidQuery)}`,
      )
    }
    // 全站用户列表（阶段 25）：搭子页数据源，公开只读（无需 visitorId）。
    // lang（2026-12-01）：观察者语言，目录 DO 按它翻译简介（translatedBio）
    if (url.pathname === "/api/discover" && request.method === "GET") {
      const query = url.searchParams
      const limit = query.get("limit") ?? ""
      const lang = query.get("lang") ?? ""
      const params = new URLSearchParams()
      if (limit) params.set("limit", limit)
      if (lang) params.set("lang", lang)
      const qs = params.toString()
      return directoryStub(env).fetch(`https://directory/discover${qs ? `?${qs}` : ""}`)
    }
    // 发帖附房间（2026-12-01）：我建的、生命期内的自建房列表
    if (url.pathname === "/api/my-rooms" && request.method === "GET") {
      const visitor = url.searchParams.get("visitor") ?? ""
      return directoryStub(env).fetch(
        `https://directory/my-rooms?visitorId=${encodeURIComponent(visitor)}`,
      )
    }
    if (url.pathname === "/api/rel" && request.method === "GET") {
      const target = url.searchParams.get("target") ?? ""
      if (!isValidVisitorId(uuidQuery) || !isValidVisitorId(target)) {
        return Response.json({ error: "bad_request" }, { status: 400 })
      }
      return directoryStub(env).fetch(
        `https://directory/rel?visitorId=${encodeURIComponent(uuidQuery)}&target=${encodeURIComponent(target)}`,
      )
    }
    if (url.pathname === "/api/feed" && request.method === "GET") {
      // visitor/lang（2026-12-01）：lang 是观察者语言，目录 DO 按它翻译帖子正文
      const query = url.searchParams
      return directoryStub(env).fetch(
        `https://directory/feed?visitor=${encodeURIComponent(query.get("visitor") ?? "")}&lang=${encodeURIComponent(query.get("lang") ?? "")}`,
      )
    }
    const directoryProxy: Record<string, string> = {
      "/api/follow": "follow",
      "/api/unfollow": "unfollow",
      "/api/block": "block",
      "/api/feed": "feed",
      "/api/feed-delete": "feed-delete",
      "/api/feed-edit": "feed-edit",
      "/api/gift": "gift",
      "/api/gift-sell": "gift-sell",
      "/api/greet": "greet",
      "/api/greet/respond": "greet-respond",
      "/api/invite": "invite",
    }
    if (request.method === "POST" && directoryProxy[url.pathname]) {
      return directoryStub(env).fetch(`https://directory/${directoryProxy[url.pathname]}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: await request.text(),
      })
    }
    if (url.pathname === "/api/gifts" && request.method === "GET") {
      if (!isValidVisitorId(uuidQuery)) return Response.json({ error: "bad_request" }, { status: 400 })
      return directoryStub(env).fetch(
        `https://directory/gifts?visitorId=${encodeURIComponent(uuidQuery)}`,
      )
    }
    const userGiftsMatch = /^\/api\/user\/([0-9a-f-]{36})\/gifts$/.exec(url.pathname)
    if (userGiftsMatch && request.method === "GET") {
      return directoryStub(env).fetch(
        `https://directory/gifts?visitorId=${encodeURIComponent(userGiftsMatch[1] ?? "")}`,
      )
    }
    // 用户公开数字统计（阶段 23）：他人主页成就 tab 的数字网格。
    // 路径形状像 stats 但 UUID 非法的显式 400，不落到 SPA 兜底回 HTML。
    if (url.pathname.startsWith("/api/user/") && url.pathname.endsWith("/stats")) {
      const userStatsMatch = /^\/api\/user\/([0-9a-f-]{36})\/stats$/.exec(url.pathname)
      if (!userStatsMatch || request.method !== "GET") {
        return Response.json({ error: "bad_request" }, { status: 400 })
      }
      return directoryStub(env).fetch(
        `https://directory/user-stats?visitorId=${encodeURIComponent(userStatsMatch[1] ?? "")}`,
      )
    }

    // 用户动态列表（2026-12-03 真实用户反馈）：他人主页动态 tab 专用——
    // 之前是拉全站最新 50 条再按作者过滤，帖子掉出前 50 窗口就永远看不到。
    // UUID 非法显式 400，不落 SPA 兜底回 HTML。
    if (url.pathname.startsWith("/api/user/") && url.pathname.endsWith("/posts")) {
      const userPostsMatch = /^\/api\/user\/([0-9a-f-]{36})\/posts$/.exec(url.pathname)
      if (!userPostsMatch || request.method !== "GET") {
        return Response.json({ error: "bad_request" }, { status: 400 })
      }
      return directoryStub(env).fetch(
        `https://directory/user-posts?visitorId=${encodeURIComponent(userPostsMatch[1] ?? "")}`,
      )
    }

    // 头像审核管理（阶段 18）：鉴权与 /admin/stats 对齐，未配置即 404。
    // GET  /admin/avatars             → 审核日志（最近 200 条）
    // GET  /admin/avatars?visitor=UUID → 该用户当前生效头像原图（复检用）
    // POST /admin/avatars/recheck     → 手工改判（rejected 时同步摘掉头像图）
    if (url.pathname === "/admin/avatars" && (request.method === "GET" || request.method === "POST")) {
      if (!env.REPORTS_ADMIN_KEY) return new Response("Not Found", { status: 404 })
      const provided =
        request.headers.get("x-admin-key") ?? url.searchParams.get("key") ?? ""
      if (provided !== env.REPORTS_ADMIN_KEY) {
        return new Response("Unauthorized", { status: 401 })
      }
      if (request.method === "GET") {
        const visitor = url.searchParams.get("visitor")
        if (visitor) {
          if (!isValidVisitorId(visitor)) return Response.json({ error: "bad_request" }, { status: 400 })
          return directoryStub(env).fetch(
            `https://directory/admin/avatar-image?visitorId=${encodeURIComponent(visitor)}`,
          )
        }
        return directoryStub(env).fetch("https://directory/admin/avatars")
      }
      return directoryStub(env).fetch("https://directory/admin/verdict", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: await request.text(),
      })
    }

    // 官方 AI 管理员标记（2026-12-01）：/admin/user-ai { visitorId, isAi }，
    // 鉴权与 /admin/avatars 同一把 REPORTS_ADMIN_KEY；正文原样透传目录 DO。
    if (url.pathname === "/admin/user-ai" && request.method === "POST") {
      if (!env.REPORTS_ADMIN_KEY) return new Response("Not Found", { status: 404 })
      const provided =
        request.headers.get("x-admin-key") ?? url.searchParams.get("key") ?? ""
      if (provided !== env.REPORTS_ADMIN_KEY) {
        return new Response("Unauthorized", { status: 401 })
      }
      return directoryStub(env).fetch("https://directory/admin/user-ai", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: await request.text(),
      })
    }

    // 只读翻译统计（阶段 12）：鉴权与 /admin/reports 对齐，未配置即 404。
    if (url.pathname === "/admin/stats" && request.method === "GET") {
      if (!env.REPORTS_ADMIN_KEY) return new Response("Not Found", { status: 404 })
      const provided =
        request.headers.get("x-admin-key") ?? url.searchParams.get("key") ?? ""
      if (provided !== env.REPORTS_ADMIN_KEY) {
        return new Response("Unauthorized", { status: 401 })
      }
      return directoryStub(env).fetch("https://directory/stats")
    }

    // 只读举报查看（阶段 10）：凭 REPORTS_ADMIN_KEY 访问，未配置即 404。
    // GET /admin/reports            → 内置房间 + 目录里仍活跃的自建房间
    // GET /admin/reports?room=slug  → 单房间（支持已从目录过期清理的自建房间）
    if (url.pathname === "/admin/reports" && request.method === "GET") {
      if (!env.REPORTS_ADMIN_KEY) return new Response("Not Found", { status: 404 })
      const provided =
        request.headers.get("x-admin-key") ?? url.searchParams.get("key") ?? ""
      if (provided !== env.REPORTS_ADMIN_KEY) {
        return new Response("Unauthorized", { status: 401 })
      }
      const roomParam = url.searchParams.get("room")
      if (roomParam !== null) {
        if (!/^[a-z0-9]{1,64}$/.test(roomParam)) {
          return new Response("Bad room", { status: 400 })
        }
        return Response.json({
          generatedAt: Date.now(),
          rooms: [await adminRoomReports(env, roomParam)],
        })
      }
      // 默认列出内置 + 目录里活跃的自建房间（无举报的房间也占一行，方便扫一眼）
      const dirResponse = await directoryStub(env).fetch("https://directory/list")
      const dirData = dirResponse.ok
        ? ((await dirResponse.json()) as { rooms?: Array<{ slug?: string }> })
        : { rooms: [] }
      const slugs = [
        ...BUILTIN_ROOMS.map((room) => room.slug),
        ...(dirData.rooms ?? [])
          .map((room) => room.slug ?? "")
          .filter((slug) => slug !== "" && !BUILTIN_ROOM_IDS.has(slug)),
      ]
      return Response.json({
        generatedAt: Date.now(),
        rooms: await Promise.all(slugs.map((slug) => adminRoomReports(env, slug))),
      })
    }

    if (request.method === "GET") {
      // SPA 兜底（阶段 8）：静态资源没命中的路径（/r/<slug>、/privacy、/terms）
      // 统一回 index.html，由前端路由接住；刷新和直接分享链接都能进对页面。
      return env.ASSETS.fetch(new Request(new URL("/", url).toString(), request))
    }
    return new Response("Not Found", { status: 404 })
  },
}
