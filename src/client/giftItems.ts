/**
 * 礼物档位（2026-12-01）：具体物品标价，与服务端 GIFT_AMOUNTS 一致、全额
 * 到账。主页送礼弹层与房间内送礼面板共用同一份定义与文案回查。
 * 🌹小花 5✦ / 🍫巧克力 20✦ / 🚗小汽车 100✦（100 档送出后全房放烟花）。
 */
import type { LanguageCode } from "../shared/types"
import { t } from "./i18n"

export type GiftItemKey = "giftItemFlower" | "giftItemChoco" | "giftItemCar"

export const GIFT_TIERS: ReadonlyArray<{ amount: number; sym: string; key: GiftItemKey }> = [
  { amount: 5, sym: "🌹", key: "giftItemFlower" },
  { amount: 20, sym: "🍫", key: "giftItemChoco" },
  { amount: 100, sym: "🚗", key: "giftItemCar" },
]

/** 金额 → 物品（礼物列表行按金额回查；未知金额返回 null 用 ✦ 兜底）。 */
export function giftItemOf(language: LanguageCode, amount: number): { sym: string; name: string } | null {
  const hit = GIFT_TIERS.find((g) => g.amount === amount)
  return hit ? { sym: hit.sym, name: t(language, hit.key) } : null
}
