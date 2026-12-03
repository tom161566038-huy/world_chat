/**
 * 星币钱包（阶段 19A）前后端共用类型与纯函数。
 * 全部存在目录 DO（单一实例 SQLite）：bal:{visitorId} 余额、
 * checkin:{visitorId} 打卡记录、balhist:{visitorId}:{ts}:{uuid} 流水。
 * 钱包走 HTTP 按需拉取（GET /api/wallet、POST /api/checkin），
 * 房间 join 热路径零变化（protocol.ts 不动）。
 */

/**
 * 连续打卡奖励曲线（7 天一轮，19A 定死）：
 * 第 1-7 天依次 [5, 5, 10, 10, 15, 20, 50]，第 8 天起按 (streak-1)%7 循环。
 */
export const CHECKIN_REWARDS: readonly number[] = [5, 5, 10, 10, 15, 20, 50]

/** 第 streak 天（从 1 起）打卡能领多少星币。streak 最小按 1 算。 */
export function checkinReward(streak: number): number {
  const day = Math.max(1, streak)
  return CHECKIN_REWARDS[(day - 1) % CHECKIN_REWARDS.length] ?? 5
}

/** 打卡记录（checkin:{visitorId}，单键覆盖写）。 */
export interface CheckinRecord {
  /** 上次打卡的美东日 key（YYYY-MM-DD，与 Cloudflare 免费额度日界对齐）。 */
  lastDay: string
  /** 截至上次的连续打卡天数。 */
  streak: number
}

/**
 * 下次打卡落到第几天：没有记录从第 1 天起；昨天打过 = 连续 +1；
 * 断签（lastDay 既非今天也非昨天）归 1 重计。lastDay 是今天时返回
 * 原值不动（今天已领的请求应在调用前就被拒，这里只兜底）。
 */
export function nextStreak(
  record: CheckinRecord | null,
  today: string,
  yesterday: string,
): number {
  if (!record) return 1
  if (record.lastDay === today) return record.streak
  if (record.lastDay === yesterday) return record.streak + 1
  return 1
}

/**
 * 流水原因（阶段 19A 打卡入账；阶段 19B 扩消费与发帖奖励）：
 * post_bonus = 发帖每日前 3 帖的 +2✦；gift_send/greet_send = 送礼/打招呼
 * 扣款；gift_recv = 对方全额到账（2026-12-03 起停用，仅历史流水兼容——
 * 礼物改道具化，卖出变现走 gift_sell）；room_create = 创建房间扣费
 * （2026-12-01）。
 */
export type WalletReason =
  | "checkin"
  | "post_bonus"
  | "gift_send"
  | "gift_recv"
  | "greet_send"
  | "room_create"
  | "gift_sell"

/** 创建限时房间费用（2026-12-01 定价）：余额不足拒建；system 私聊房不收费。 */
export const CREATE_ROOM_FEE = 10

/** 钱包流水条目（balhist:{visitorId}:{ts}:{uuid}，滚动 50 条，读回 20 条）。 */
export interface WalletHistoryEntry {
  at: number
  delta: number
  balanceAfter: number
  reason: WalletReason
  /** 领取时的美东日 key。 */
  day: string
}

/** GET /api/wallet 与 POST /api/checkin 共用的钱包态（服务端合成）。 */
export interface WalletState {
  balance: number
  /** 当前连续天数：今天已领时含今天；今天未领时是「只要不断签」的存续天数；没打过 = 0。 */
  streak: number
  claimedToday: boolean
  /** 今天打卡能领的数量；claimedToday 时为 0。 */
  nextReward: number
  /** 最近流水，新的在前。 */
  history: WalletHistoryEntry[]
}

/** 打卡请求结果（客户端映射本地化文案）。 */
export type CheckinResult =
  | { ok: true; wallet: WalletState }
  | { ok: false; code: "already_claimed" | "bad_request" | "network" }
