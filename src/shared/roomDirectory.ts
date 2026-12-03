/**
 * 房间目录（阶段 9）前后端共用类型。
 * 目录是单一实例的 SQLite Durable Object（RoomDirectoryDurableObject），
 * Worker 通过同源 HTTP API 暴露给前端，Room DO 通过内部 fetch 上报在房人数。
 */
import type { RoomThemeId } from "./roomThemes"
import type { Room } from "./types"

/** POST /api/rooms 的请求体。 */
export interface CreateRoomInput {
  title: string
  topic?: string
  /** 开放时长（分钟），只能是 60/180/720/1440 之一。 */
  durationMinutes: number
  /** 匿名访客 id（前端生成的 UUID，存 localStorage），用于创建限流。 */
  creatorId: string
  /** 创建者显示名，仅随房间记录展示。 */
  creatorName: string
  /** 房间主题背景（阶段 16）：白名单内的主题 id，缺省 = 无背景。 */
  theme?: RoomThemeId
  /**
   * 内部系统创建标记（阶段 17 心动私聊房）：跳过创建者限流与标题垃圾
   * 过滤，房间标 private 不进公开列表。只有各 Room DO 的内部调用会带；
   * Worker 的 /api/rooms 会剥掉客户端请求里的这个字段，杜绝伪造。
   */
  system?: boolean
  /**
   * 私聊房成员索引（阶段 18）：仅 system 创建时可信（Worker 已剥掉客户端
   * 请求里的同名字段）。目录据此写 mroom:{slug}，收件箱「私聊」段落靠它
   * 列出我参与的心动私聊房；房间过期随 mroom 键一并清理。
   */
  members?: string[]
  /** 与 members 一一对应的显示名快照（收件箱会话行显示对方名字用）。 */
  memberNames?: string[]
}

/**
 * 房间氛围摘要缓存（阶段 21）：目录 DO 键 `vibe:{slug}`。
 * text 只在 AI 成功时更新；refreshedAt 每次尝试（含失败）都推进，
 * 用于 30 分钟节流——失败也不要马上重烧 Neurons。
 */
export interface RoomVibeRecord {
  text: string
  refreshedAt: number
}

/** GET /api/rooms 的响应。 */
export interface RoomsListResponse {
  /** 尚未关闭的自建房间（closesAt 在未来）。 */
  rooms: Room[]
  /** slug -> 当前在房人数，内置房间与自建房间都在内。 */
  occupancy: Record<string, number>
  /**
   * slug -> 一句话氛围摘要（阶段 21）。只有已成功生成过的房间才有条目；
   * AI 失败时列表仍照常返回，不含该键或保留旧文案——前端缺省不渲染。
   */
  vibes?: Record<string, string>
  /**
   * slug -> 在房成员快照（2026-12-01，最多 4 个，随占用上报更新）。
   * 房间列表右下角的成员头像条用；只有当前有人在房才有条目。
   */
  members?: Record<string, RoomMemberChip[]>
}

/**
 * 房间列表用的成员紧凑快照（2026-12-01）：Room DO 随占用上报带出，
 * 不带头像 dataURL（太大）——前端用 Avatar 由 userId 稳定派生色块。
 */
export interface RoomMemberChip {
  userId: string
  displayName: string
  countryCode?: string
}

/** Room DO → 目录 DO 的在房人数上报（2026-12-01 起可带成员快照）。 */
export interface OccupancyUpdate {
  slug: string
  count: number
  members?: RoomMemberChip[]
}

/** 创建/查询接口的错误码（前端据此映射本地化文案）。 */
export type RoomApiErrorCode =
  | "invalid_title"
  | "invalid_topic"
  | "invalid_duration"
  | "rate_limited"
  | "too_many_rooms"
  | "not_found"
  | "closed"
  | "bad_request"
  /** 阶段 16：标题/话题命中垃圾过滤 */
  | "filtered"
  /** 阶段 16：theme 不在白名单 */
  | "invalid_theme"
  /** 阶段 16：只有房主可以改房间背景 */
  | "forbidden"
  /** 阶段 16：上传图片超长 */
  | "bg_too_large"
  /** 阶段 16：上传图片格式不合法 */
  | "bg_invalid"
  /** 阶段 18：头像审核额度用尽（每 ID 每日 5 次 / 全站每日 300 次） */
  | "quota_exhausted"
  /** 阶段 19A：今天的打卡星币已经领过了 */
  | "already_claimed"
  /** 阶段 19B：星币余额不足（送礼/打招呼/建房扣款失败，2026-12-01 起含建房） */
  | "insufficient_balance"
  /** 阶段 19B：对自己操作（关注/送礼/打招呼自己） */
  | "self_action"
  /** 阶段 19B：已经关注过对方 */
  | "already_following"
  /** 阶段 19B：取消关注时并没有关注关系 */
  | "not_following"
  /** 阶段 19B：今天的发帖数已用完（每日 5 帖上限） */
  | "daily_limit"
  /** 阶段 19B：这条打招呼已经被回应过了 */
  | "greet_answered"
  /** 2026-12-01：同一天已经给这个人打过招呼了（打招呼只是通知，一天一次） */
  | "greet_duplicated"
  /** 2026-12-03：对方把你拉黑（不允许关注），关注被拒 */
  | "follow_blocked"
