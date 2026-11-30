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
  avatarStatus: AvatarStatus
  updatedAt: number
}

/** 照片墙单格（阶段 18）：目录 DO 键 photo:{visitorId}:{0-5}，覆盖写。 */
export interface GlobalPhoto {
  image: string
  updatedAt: number
}

/**
 * 全局收件箱条目（阶段 18）：真实事件（主页访客 / 匿名心动 / 配对）落
 * 目录 DO，滚动保留最近 50 条。只存名字与国旗快照，不存头像 dataURL
 * （收件箱头像一律用 seed 色块渲染）。
 */
export interface InboxEntry {
  /** 键后缀（时间戳:uuid），列表渲染 key 用。 */
  id: string
  kind: "visit" | "liked_you" | "match"
  at: number
  /** 发起者显示名快照；liked_you 匿名通知存空串。 */
  name: string
  countryCode?: string
  /** kind = match 时的 2 人私聊限时房（24 小时，到期销毁）。 */
  matchSlug?: string
  matchWithName?: string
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
