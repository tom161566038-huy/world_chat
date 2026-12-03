/**
 * 礼物档位（2026-12-01 引入；2026-12-04 扩到七档）：具体物品标价，与服务端
 * 两个 DO 的 GIFT_AMOUNTS 一致。主页送礼弹层、房间内送礼面板与道具栏共用
 * 同一份定义与文案回查。
 * 🌹小花5✦ / 🍭棒棒糖10✦ / 🍫巧克力20✦ / 🧸小熊玩偶50✦ /
 * 🚗小汽车100✦ / 💎钻石200✦ / 👑王冠500✦（≥100✦ 送出全房放烟花）。
 * tone = 格子背景色系（2026-12-04 七色格子，CSS .gift-cell--{tone}）。
 */
import type { LanguageCode } from "../shared/types"
import { t } from "./i18n"

export type GiftItemKey =
  | "giftItemFlower"
  | "giftItemCandy"
  | "giftItemChoco"
  | "giftItemTeddy"
  | "giftItemCar"
  | "giftItemDiamond"
  | "giftItemCrown"

export type GiftTone = "rose" | "mint" | "amber" | "sky" | "violet" | "pink" | "gold"

export const GIFT_TIERS: ReadonlyArray<{
  amount: number
  sym: string
  key: GiftItemKey
  tone: GiftTone
}> = [
  { amount: 5, sym: "🌹", key: "giftItemFlower", tone: "rose" },
  { amount: 10, sym: "🍭", key: "giftItemCandy", tone: "mint" },
  { amount: 20, sym: "🍫", key: "giftItemChoco", tone: "amber" },
  { amount: 50, sym: "🧸", key: "giftItemTeddy", tone: "sky" },
  { amount: 100, sym: "🚗", key: "giftItemCar", tone: "violet" },
  { amount: 200, sym: "💎", key: "giftItemDiamond", tone: "pink" },
  { amount: 500, sym: "👑", key: "giftItemCrown", tone: "gold" },
]

/** 金额 → 物品（礼物列表行按金额回查；未知金额返回 null 用 ✦ 兜底）。 */
export function giftItemOf(
  language: LanguageCode,
  amount: number,
): { sym: string; name: string; tone: GiftTone } | null {
  const hit = GIFT_TIERS.find((g) => g.amount === amount)
  return hit ? { sym: hit.sym, name: t(language, hit.key), tone: hit.tone } : null
}
