/**
 * 每日打卡卡（阶段 19A）：星币余额大字 + 连续天数徽章 + 7 格奖励轨道。
 * 数据全走 HTTP：进入时 GET /api/wallet，打卡 POST /api/checkin，成功后用
 * 服务端合成的钱包态整卡刷新——奖励曲线与判重只在服务端，本地不自算。
 * 轨道三态：已领 --done / 今天待领 --next / 未到 --todo，第 7 格大奖加粗。
 */
import { useEffect, useRef, useState } from "react"
import { CHECKIN_REWARDS } from "../shared/wallet"
import type { WalletState } from "../shared/wallet"
import type { LanguageCode } from "../shared/types"
import { checkIn, fetchWallet, getVisitorId } from "./api"
import { goldStars, StarSym } from "./star"
import { t } from "./i18n"

/** 打卡成功后「+N ✦」上浮动效的停留时长。 */
const GAIN_MS = 1600

export default function CheckinCard({
  language,
  onWallet,
  onClose,
}: {
  language: LanguageCode
  /** 打卡成功/刷新后回传服务端钱包态（我的页统计数字同步用）。 */
  onWallet?: (state: WalletState) => void
  /** 弹层用法传入：渲染统一顶栏（左关闭 + 居中标题），自己的小标题让位。 */
  onClose?: () => void
}) {
  const [wallet, setWallet] = useState<WalletState | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  /** 刚领到时的漂浮「+N ✦」；reduced-motion 下 CSS 侧降级为不动画。 */
  const [gain, setGain] = useState<number | null>(null)
  const gainTimer = useRef<number | null>(null)

  useEffect(() => {
    let cancelled = false
    fetchWallet(getVisitorId()).then((state) => {
      if (cancelled) return
      if (state) setWallet(state)
      else setLoadFailed(true)
    })
    return () => {
      cancelled = true
      if (gainTimer.current !== null) window.clearTimeout(gainTimer.current)
    }
  }, [])

  function applyWallet(state: WalletState) {
    setWallet(state)
    setError(null)
    onWallet?.(state)
  }

  async function claim() {
    if (busy || wallet?.claimedToday) return
    setBusy(true)
    const result = await checkIn(getVisitorId())
    setBusy(false)
    if (result.ok) {
      applyWallet(result.wallet)
      setGain(result.wallet.history[0]?.delta ?? 0)
      if (gainTimer.current !== null) window.clearTimeout(gainTimer.current)
      gainTimer.current = window.setTimeout(() => setGain(null), GAIN_MS)
    } else if (result.code === "already_claimed") {
      setError(t(language, "errCheckinClaimed"))
    } else {
      setError(t(language, "errCheckinFailed"))
    }
  }

  const balance = wallet?.balance ?? 0
  const streak = wallet?.streak ?? 0
  const claimedToday = wallet?.claimedToday ?? false
  const nextReward = wallet?.nextReward ?? CHECKIN_REWARDS[0] ?? 5
  // 7 格轨道：本轮已走到的位置（连续天数换算成 1-7）；未打卡时下一格高亮
  const cyclePos = streak === 0 ? 0 : (((streak - 1) % CHECKIN_REWARDS.length) + 1)

  return (
    <section className="checkin-card">
      {gain !== null && (
        <span className="checkin-gain" aria-hidden="true">
          +{gain} <StarSym />
        </span>
      )}
      {onClose ? (
        // 弹层统一顶栏（2026-12-01）：左关闭 + 居中标题，连续天数徽章留在下方
        <>
          <div className="panel-top">
            <button
              type="button"
              className="panel-close"
              onClick={onClose}
              aria-label={t(language, "closeBtn")}
            >
              ×
            </button>
            <h2>{t(language, "checkinTitle")}</h2>
            <span className="panel-spacer" aria-hidden="true" />
          </div>
          {streak > 0 && (
            <div className="checkin-head">
              <span className="checkin-streak">
                {t(language, "checkinStreak", { count: String(streak) })}
              </span>
            </div>
          )}
        </>
      ) : (
        <div className="checkin-head">
          <h3 className="checkin-title">{t(language, "checkinTitle")}</h3>
          {streak > 0 && (
            <span className="checkin-streak">
              {t(language, "checkinStreak", { count: String(streak) })}
            </span>
          )}
        </div>
      )}
      <p className="checkin-balance" title={t(language, "meWalletHeading")}>
        <span className="checkin-balance-num">{balance}</span>
        <span className="checkin-balance-unit">
          {" "}
          <StarSym /> {t(language, "starsName")}
        </span>
      </p>
      <div className="checkin-track">
        {CHECKIN_REWARDS.map((reward, index) => {
          const day = index + 1
          const state =
            day <= cyclePos
              ? "done"
              : !claimedToday && day === cyclePos + 1
                ? "next"
                : "todo"
          return (
            <span
              key={day}
              className={`checkin-cell checkin-cell--${state}${day === CHECKIN_REWARDS.length ? " checkin-cell--big" : ""}`}
              title={t(language, "checkinDay", { count: String(day) })}
            >
              <span className="checkin-cell-day">
                {day === CHECKIN_REWARDS.length
                  ? t(language, "checkinDay7")
                  : t(language, "checkinDay", { count: String(day) })}
              </span>
              <span className="checkin-cell-reward">
                {reward}
                <StarSym />
              </span>
            </span>
          )
        })}
      </div>
      {loadFailed && !wallet && (
        <p className="checkin-error" role="alert">
          {t(language, "errLoadWallet")}
        </p>
      )}
      {error && (
        <p className="checkin-error" role="alert">
          {error}
        </p>
      )}
      <button
        type="button"
        className="checkin-btn"
        disabled={busy || claimedToday || !wallet}
        onClick={() => void claim()}
      >
        {claimedToday
          ? t(language, "checkinClaimed")
          : goldStars(t(language, "checkinBtn", { count: String(nextReward) }))}
      </button>
    </section>
  )
}
