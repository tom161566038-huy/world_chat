/** 前后端共用的领域类型。实现时不要在 client / worker 各自再定义一份。 */

import type { RoomThemeId } from "./roomThemes"

export type LanguageCode = string

/**
 * 本地身份档案（游客身份阶段）：存浏览器 localStorage，不上服务器。
 * - guestSuffix：由 visitorId 稳定派生的 4 位短号，同一身份不变；
 *   未自定义昵称时显示名 = 本地化「游客」前缀 + 短号，切语言只换前缀。
 * - 老档案只有 displayName：加载时迁移为 nickname，不改叫游客名。
 */
export interface Profile {
  language: LanguageCode
  guestSuffix: string
  /** 自定义昵称；空/缺省时用当前语言的游客名。 */
  nickname?: string
  /** ISO 3166-1 alpha-2 国家码（Cloudflare 边缘推断，客户端拉 /api/geo 写入）。 */
  countryCode?: string
  /**
   * 用户在设置里手动选定过国家/地区（阶段 18）：此后边缘探测不再覆盖——
   * 比如挂日本 VPN 但自报中国，就一直是中国；清空重选「自动探测」才恢复。
   */
  countrySet?: boolean
  /** 头像：data: 图片 URL（已压缩）或预设色 "#rrggbb"；缺省由 visitorId 稳定生成色块。 */
  avatar?: string
  /** 性别码（male/female/other/private），展示时按观看者语言本地化。 */
  gender?: string
  /** 13–120 的整数，选填。 */
  age?: number
  job?: string
  hobbies?: string
  bio?: string
  /** 技能（阶段 18）：一句话，≤80 字，主页「技能」区块展示。 */
  skills?: string
  /** 想找什么样的人（阶段 18）：≤80 字，主页「目标」区块展示。 */
  goals?: string
}

/**
 * 广播给同房间其他人的紧凑档案（按 userId 存一份，不嵌进每条消息）：
 * 历史消息用发送者的档案来显示头像和国旗。
 */
export interface RoomMemberProfile {
  userId: string
  displayName: string
  countryCode?: string
  avatar?: string
  gender?: string
  age?: number
  job?: string
  hobbies?: string
  bio?: string
  /** AI 场景房里的 AI 伙伴（阶段 15）：前端据此显示 AI 徽章、隐藏举报入口。 */
  isAi?: boolean
}

/**
 * 全局头像审核状态（阶段 18）：approved = AI 审核通过；rejected = 被拒
 * （图片绝不落盘）；none = 没有需要审核的上传头像（预设色/未设置）。
 * busy 只是保存接口响应里的临时标记（审核服务暂不可用），不会落存储。
 */
export type AvatarStatus = "approved" | "rejected" | "none"

/**
 * 全局档案（阶段 18）：存目录 DO（单实例），跨房间的主页权威展示面。
 * 由「我的」设置保存时经 Worker 清洗 + 头像 AI 审核后写入；
 * 与房间广播里的 RoomMemberProfile 是两份数据——后者维持现状不动
 * （join 热路径不加照片/技能等大字段，主页展示按需 HTTP 拉取）。
 */
export interface GlobalProfile {
  visitorId: string
  displayName: string
  countryCode?: string
  gender?: string
  age?: number
  job?: string
  hobbies?: string
  bio?: string
  skills?: string
  goals?: string
  /** 头像：预设色 "#rrggbb" 或已过审的 dataURL；被拒的图片不落盘。 */
  avatar?: string
  /**
   * 背景墙原图（2026-12-02）：头像上传时一并压缩保存的高清版（最长边
   * ~1280px），主页背景墙用它而不是放大小头像（小图放大有锯齿）。
   * 与头像同一张照片、同一次审核——只有 avatarStatus = approved 时才落盘，
   * 被拒/审核不可用绝不落盘（与头像同一隐私承诺）。
   */
  heroImage?: string
  avatarStatus: AvatarStatus
  /** 官方 AI 管理员标记（2026-12-01）：只经 /admin/user-ai 写入，主页显示 AI 徽章。 */
  isAi?: boolean
  updatedAt: number
}

/** 照片墙单格（阶段 18）：目录 DO 键 photo:{visitorId}:{0-5}，覆盖写。 */
export interface GlobalPhoto {
  image: string
  /** 一行文字描述（阶段 24，≤60 字快照，全屏查看时显示在底部）；可空。 */
  caption?: string
  updatedAt: number
}

/**
 * 全局收件箱条目（阶段 18）：真实事件（主页访客 / 心动 / 配对）落
 * 目录 DO，滚动保留最近 50 条。只存名字与国旗快照，不存头像 dataURL
 * （收件箱头像一律用 seed 色块渲染）。
 * 修订（2026-12-01）：liked_you 不再匿名——存发起者 id/名字/国旗快照，
 * 「我的」页心动列表实名展示（产品负责人拍板，先免费全公开）。
 */
export interface InboxEntry {
  /** 键后缀（时间戳:uuid），列表渲染 key 用。 */
  id: string
  kind:
    | "visit"
    | "liked_you"
    | "match"
    | "gift"
    | "greet"
    | "invite"
    | "closing"
    | "post_removed"
    /** 关注体系（2026-12-03 统一三种社交动作）：关注双方通知 + 粉丝感知 */
    | "follow_in"
    | "follow_out"
    | "follow_post"
    | "follow_room"
    | "follow_join"
    /** 房间 @ 提及（2026-12-04）：被 @ 时不在房，落一条带房间通知 */
    | "mention"
  at: number
  /** 发起者显示名快照；历史匿名 liked_you 条目存空串。 */
  name: string
  countryCode?: string
  /** kind = match 时的 2 人私聊限时房（24 小时，到期销毁）。 */
  matchSlug?: string
  matchWithName?: string
  /** kind = gift：礼物星币数（5/20/100）。 */
  amount?: number
  /** kind = gift/greet/liked_you：发起者 visitorId（点开对方主页用）。 */
  fromId?: string
  /** kind = greet：打招呼记录 id（回应时定位 greet 键）。 */
  greetId?: string
  /** kind = greet：发起者附的一句话（≤60 字快照）。 */
  greetText?: string
  /** kind = greet：对方已回应（原条目就地改写，不另落新条）。 */
  answered?: boolean
  /** kind = invite/closing/follow_room/follow_join/mention：目标房间 slug（点击直接进房）。 */
  slug?: string
  /** kind = mention（2026-12-04）：房间标题快照（「xx 在《房》@了你」文案用）。 */
  room?: string
  /**
   * kind = post_removed（2026-12-03）：附带该房间的动态已随房间过期删除，
   * name 存房间标题快照；纯系统通知，无 fromId/slug，不可点。
   * kind = follow_in/follow_out/follow_post：fromId = 对方/被关注者/发帖人，
   * 点击进对方主页；follow_room/follow_join：slug = 房间，点击直接进房。
   * kind = mention（2026-12-04）：name = @ 你的那个人，slug = 房间、
   * room = 房间标题快照，点击回房间。
   */
}

// ── 关注体系 / 动态 / 礼物 / 打招呼（阶段 19B）────────────────────

/**
 * 关注记录：`fing:{follower}:{followee}` 与 `fer:{followee}:{follower}`
 * 双写同值。名字/国旗为关注当时的快照（事后改昵称不改旧记录，不造假底线）。
 */
export interface FollowRecord {
  at: number
  name: string
  countryCode?: string
}

/** 关注列表条目（GET /buddies 返回）：目录 DO 从键名解析出对方 userId。 */
export interface FollowEntry {
  userId: string
  name: string
  countryCode?: string
  at: number
  /** 仅 fans 带（2026-12-03）：此人被我拉黑（不允许关注），行内可解除。 */
  blocked?: boolean
}

/** GET /api/buddies 的响应：我关注的人 + 关注我的人（各前 50，新的在前）。 */
export interface BuddiesResponse {
  following: FollowEntry[]
  fans: FollowEntry[]
}

/**
 * 「心动你的人」列表条目（2026-12-01）：从收件箱 liked_you 条目按发起者
 * 去重（同一人多条取最新），形状与 FollowEntry 对齐——列表 UI 两边共用。
 */
export type LikedYouEntry = FollowEntry

/** GET /api/liked-you 的响应：新的在前，最多 50 人。 */
export interface LikedYouResponse {
  likers: LikedYouEntry[]
}

/**
 * 动态帖子（阶段 19B；2026-12-01 加图）：文字 ≤280 字 + 最多 4 张配图
 * （压缩 dataURL，发布页上传），全站滚动保留最近 300 条。
 * avatar 只在预设色时落盘（绝不存头像 dataURL，与收件箱同一底线）。
 */
/** 帖子附带的房间引用（2026-12-01）：发帖时房主从自己生命期内的自建房选一个，
 *  服务端校验后存 slug+标题快照；读者点帖子里的房间条直接进房。
 *  closesAt 随快照落盘：过期后前端点房间条弹 toast 不再进房。 */
export interface FeedRoomRef {
  slug: string
  title: string
  closesAt: number
}

/** GET /api/my-rooms 的条目：我建的、还在生命期内的自建房（发帖选房用）。 */
export interface MyRoomsEntry {
  slug: string
  title: string
  closesAt: number
}

export interface MyRoomsResponse {
  rooms: MyRoomsEntry[]
}

export interface FeedPost {
  id: string
  userId: string
  name: string
  countryCode?: string
  /** 性别快照（2026-12-01 帖头展示用）：male/female/other，旧帖缺省。 */
  gender?: string
  avatar?: string
  text: string
  /** 配图（压缩 dataURL，最多 4 张；无图缺省）。 */
  images?: string[]
  /**
   * 有上传头像（2026-12-01，只在读响应里填）：帖子快照绝不落 dataURL，
   * 图片本体走 /api/user/{userId}/avatar 懒加载（与搭子页同一底线）。
   */
  hasAvatar?: boolean
  /** 附带的房间（房主发帖时引用；房间关闭后帖子仍显示快照，进房由前端兜底）。 */
  room?: FeedRoomRef
  at: number
  /**
   * 译文（2026-12-01，只在读响应里填、不落盘）：目录 DO 按观察者语言把
   * text 翻译后的结果。聊天同款底线——原文永远在 text 里，前端展示译文
   * 时必须带「查看原文」入口。缺省 = 原文已是观察者语言或本次翻译失败。
   */
  translatedText?: string
}

/** GET /api/feed 的响应：最新在前。 */
export interface FeedResponse {
  posts: FeedPost[]
}

/**
 * 礼物记录（gift:{toId}:{ts}:{uuid}）：amount ∈ {5,20,100}。
 * 2026-12-03 道具化改版：收礼不再自动到账——礼物是实物，躺在收礼人的
 * 道具栏里，按原价卖出才变现（守恒：送礼扣 N✦ = 卖礼得 N✦）。
 */
export interface GiftRecord {
  id: string
  fromId: string
  toId: string
  fromName: string
  amount: number
  at: number
  /** 已卖出（道具栏变现过）；旧数据缺省 = 未卖。 */
  sold?: boolean
}

/** 打招呼记录（greet:{toId}:{ts}:{uuid}）：回应时覆盖写同键置 answered。 */
export interface GreetRecord {
  id: string
  fromId: string
  toId: string
  fromName: string
  countryCode?: string
  /** 附的一句话（≤60 字）。 */
  text: string
  at: number
  status: "pending" | "answered"
  /** 对应收件箱条目 id（回应时就地改写该条为 answered）。 */
  notifId: string
  /** 回应后建成的 24h 私聊房 slug。 */
  slug?: string
}

/** 收件箱里的心动私聊会话（阶段 18）：来自目录 DO 的 mroom:{slug} 成员索引。 */
export interface MatchConversation {
  slug: string
  title: string
  withName: string
  createdAt: number
}

/** GET /api/inbox 的响应：通知列表 + 未读数 + 私聊会话。 */
export interface InboxResponse {
  /** 最新在前，最多 50 条。 */
  entries: InboxEntry[]
  /** 已读水位之后（未读）的条数。 */
  unread: number
  conversations: MatchConversation[]
}

/**
 * 全站用户列表条目（阶段 25，GET /discover）：脱敏快照——绝不回传头像
 * dataURL（avatar 仅预设色时带，否则客户端按 seed 色块渲染）；bio 裁
 * 120 字快照防长简介撑爆列表。
 */
export interface DiscoverUser {
  userId: string
  name: string
  countryCode?: string
  gender?: string
  age?: number
  bio?: string
  /**
   * 简介译文（2026-12-01，只在读响应里填、不落盘）：按观察者语言翻译，
   * 原文始终在 bio 里，展示侧带「查看原文」。缺省 = 无需翻译或本次失败。
   */
  translatedBio?: string
  avatar?: string
  /** 有上传头像（dataURL 不进列表 JSON，客户端懒加载 /api/user/{id}/avatar）。 */
  hasAvatar?: boolean
}

/** GET /api/discover 的响应：按档案 updatedAt 降序，最多 limit 条。 */
export interface DiscoverResponse {
  users: DiscoverUser[]
}

/** AI 场景房的伙伴人设（阶段 15）：senderName 展示用，systemPrompt 为英文人设。 */
export interface RoomAi {
  senderName: string
  systemPrompt: string
}

export interface Room {
  id: string
  slug: string
  title: string
  topic: string
  createdAt: number
  /**
   * 房间主题背景（阶段 16）：内置 SVG 场景 id，缺省 = 无背景。
   * 房主可改（目录 DO 校验创建者后更新），全房可见。
   */
  theme?: RoomThemeId
  /** builtin = 内置常开房间；user = 用户自建、限时开放（阶段 9）。缺省视为 builtin。 */
  kind?: "builtin" | "user"
  /** 自建房间的关闭时间（毫秒时间戳）；已过此刻即关闭。内置房间无此字段。 */
  closesAt?: number
  /** 自建房间创建者的显示名，仅展示用，不构成任何管理权限。 */
  createdByName?: string
  /** 当前在房人数（列表/标题展示用，随连接变化、可能短暂滞后）。 */
  occupantCount?: number
  /** AI 场景房的人设（阶段 15）：有此字段的内置房会有 AI 伙伴参与对话。 */
  ai?: RoomAi
  /**
   * 「我是房主」的瞬态展示标记（阶段 16）：目录 DO 命中 ?creator= 时附带，
   * 只用于前端显示背景管理入口，不是 Room 记录的持久字段
   * （同 occupantCount 的先例）。真正的创建者校验在服务端。
   */
  isCreator?: boolean
  /**
   * 官方房间的默认背景照片（2026-12-01）：同源静态资源路径，
   * 进房即铺底；房主不可改，也没有上传/换主题入口。
   */
  bg?: string
  /**
   * 自建房房主的访客 id（2026-12-01）：随目录查询返回，公开性质同动态帖
   * 作者——房主卡（房间左下角头像+名字+国旗）要用；私密心动房不带。
   * 阶段 16「不泄露创建者」的口径由产品负责人修订为准此条。
   */
  ownerId?: string
  /**
   * 私密房（阶段 17）：心动双向命中后系统自动创建的 2 人限时房，
   * 不出现在大厅公开列表（/r/<slug> 直链仍可进）。只有目录 DO 的内部
   * system 创建路径会设置它；Worker 会剥掉客户端请求里的同名字段。
   */
  private?: boolean
}

export interface ChatMessage {
  id: string
  roomId: string
  senderId: string
  senderName: string
  sourceLang: LanguageCode
  sourceText: string
  createdAt: number
}

export interface MessageTranslation {
  messageId: string
  targetLang: LanguageCode
  text: string
  provider: string
  createdAt: number
}
