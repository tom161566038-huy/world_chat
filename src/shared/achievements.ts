/**
 * 成就（阶段 23）：公开数字统计 + 推导式里程碑。
 *
 * - UserStats：目录 DO `GET /user-stats` 返回的纯数字（公开安全，无列表
 *   无流水），他人主页的成就 tab 只显示这些数字。
 * - 里程碑从现有数据推导（诚实，不造假）：达成即显示徽章。不记录达成
 *   时间戳（需事件存储，本期不做），「最近」语义由奖励流水的时间戳承担。
 */

/** 用户公开数字统计（GET /api/user/{uuid}/stats）。 */
export interface UserStats {
  /** 星币余额（bal:{id} 现值）。 */
  balance: number
  /** 当前连续打卡天数（checkin:{id}，断签归零语义沿用 walletState）。 */
  checkinStreak: number
  /** 累计打卡天数（cdays:{id}，每日一次成功领取 +1）。 */
  checkinDays: number
  /** 收到的打招呼数（greet:{id}: 前缀计数，存档 50 条封顶）。 */
  greets: number
  /** 粉丝数（fer:{id}: 前缀计数，500 封顶）。 */
  fans: number
  /** 收到的礼物数（gift:{id}: 前缀计数，50 封顶）。 */
  gifts: number
}

export const EMPTY_USER_STATS: UserStats = {
  balance: 0,
  checkinStreak: 0,
  checkinDays: 0,
  greets: 0,
  fans: 0,
  gifts: 0,
}

/** 里程碑标识（i18n 键 achMs{id}）。 */
export type MilestoneId =
  | "Streak7"
  | "Streak30"
  | "Days30"
  | "Days100"
  | "Fans10"
  | "Fans50"
  | "Gifts1"
  | "Gifts10"
  | "Greets10"

/** 里程碑阈值表：达标条件全部从 UserStats 推导，零新存储。 */
const MILESTONE_THRESHOLDS: ReadonlyArray<{
  id: MilestoneId
  met: (s: UserStats) => boolean
}> = [
  { id: "Streak7", met: (s) => s.checkinStreak >= 7 },
  { id: "Streak30", met: (s) => s.checkinStreak >= 30 },
  { id: "Days30", met: (s) => s.checkinDays >= 30 },
  { id: "Days100", met: (s) => s.checkinDays >= 100 },
  { id: "Fans10", met: (s) => s.fans >= 10 },
  { id: "Fans50", met: (s) => s.fans >= 50 },
  { id: "Gifts1", met: (s) => s.gifts >= 1 },
  { id: "Gifts10", met: (s) => s.gifts >= 10 },
  { id: "Greets10", met: (s) => s.greets >= 10 },
]

/** 推导已达成的里程碑（按阈值表顺序，前端按此顺序渲染徽章）。 */
export function deriveMilestones(stats: UserStats): MilestoneId[] {
  return MILESTONE_THRESHOLDS.filter((m) => m.met(stats)).map((m) => m.id)
}
