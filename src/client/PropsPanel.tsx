/**
 * 道具栏弹层（2026-12-03 礼物道具化）：收到的礼物是实物道具，按原价卖出
 * 换星币。共用组件——他人主页成就 tab 与我的页「我的礼物」卡都开它。
 * 礼物数据由父组件持有（父页面通常本就要渲染礼物列表），卖出后经
 * onGifts 回写已卖标记、onSold 回传到账星币供父组件同步钱包余额。
 */
import { useState } from "react"
import type { GiftRecord } from "../shared/types"
import type { LanguageCode } from "../shared/types"
import { sellGifts } from "./api"
import { GIFT_TIERS } from "./giftItems"
import { goldStars } from "./star"
import { t } from "./i18n"

export default function PropsPanel({
  language,
  gifts,
  onGifts,
  onSold,
  onClose,
}: {
  language: LanguageCode
  /** 父组件持有的收礼列表（null = 还在加载）。 */
  gifts: GiftRecord[] | null
  /** 卖出后回写：把该档未卖礼物就地标成 sold。 */
  onGifts: (next: GiftRecord[]) => void
  /** 卖出到账星币（父组件同步钱包余额用，可省）。 */
  onSold?: (total: number) => void
  onClose: () => void
}) {
  const [selling, setSelling] = useState(false)
  const [note, setNote] = useState("")
  /** 按档聚合未卖礼物数。 */
  const inventory = GIFT_TIERS.map((item) => ({
    item,
    count: gifts?.filter((g) => g.amount === item.amount && !g.sold).length ?? 0,
  }))

  async function doSell(amount: number): Promise<void> {
    if (selling || !gifts) return
    setSelling(true)
    setNote("")
    const result = await sellGifts(amount)
    setSelling(false)
    if (!result.ok) {
      setNote(t(language, "errFallback"))
      return
    }
    // 就地标已卖出 + 余额回写（流水不伪造——服务端流水下次进页自然拉新）
    onGifts(gifts.map((g) => (g.amount === amount && !g.sold ? { ...g, sold: true } : g)))
    onSold?.(result.total)
    setNote(t(language, "propsSoldNote", { count: String(result.sold), total: String(result.total) }))
  }

  return (
    <div
      className="overlay"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="me-list-panel" role="dialog" aria-label={t(language, "propsTitle")}>
        <div className="panel-top">
          <button
            type="button"
            className="panel-close"
            onClick={onClose}
            aria-label={t(language, "closeBtn")}
          >
            ×
          </button>
          <h2>{t(language, "propsTitle")}</h2>
          <span className="panel-spacer" aria-hidden="true" />
        </div>
        <div className="me-list-body props-body">
          <p className="props-hint">{t(language, "propsHint")}</p>
          {inventory.map(({ item, count }) => (
            <div className="props-row" key={item.amount}>
              <span className="gift-row-kind" aria-hidden="true">
                {item.sym}
              </span>
              <span className="props-name">{t(language, item.key)}</span>
              <span className="props-count">×{count}</span>
              <button
                type="button"
                className="props-sell-btn"
                disabled={selling || count === 0}
                onClick={() => void doSell(item.amount)}
              >
                {goldStars(t(language, "propsSellBtn", { total: String(count * item.amount) }))}
              </button>
            </div>
          ))}
          {note && <p className="profile-action-note props-note">{goldStars(note)}</p>}
        </div>
      </div>
    </div>
  )
}
