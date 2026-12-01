/**
 * 我的 tab（阶段 22，2026-12-01 修订）：虚化头像底（有头像虚化头像，
 * 没有虚化默认色块——不再用聊天房间主题墙）+ 顶栏星币/设置 + 名字卡
 * （圆头像撤掉，头像上传只在设置面板）+ 统计卡两枚：连续登录天数
 * （点开打卡弹层，附「还需 N 天获得 50✦」）/ 心动你（点开实名列表，
 * 2026-12-01 起心动不再匿名）；动态入口、内联主页详情（去重头）保留。
 * 无 VIP / 课程 / 真钱模块。
 */
import { useEffect, useState } from "react"
import type { LanguageCode, Profile } from "../shared/types"
import { CHECKIN_REWARDS } from "../shared/wallet"
import type { WalletState } from "../shared/wallet"
import {
  fetchBuddies,
  fetchFeed,
  fetchInbox,
  fetchWallet,
  getVisitorId,
} from "./api"
import CheckinCard from "./CheckinCard"
import LikedYouPanel from "./LikedYouPanel"
import ProfileHome from "./ProfileHome"
import { defaultAvatarColor, displayNameOf, flagEmoji, memberOf } from "./profile"
import { navigate, tabPath } from "./router"
import { t } from "./i18n"

interface MePageProps {
  profile: Profile
  onOpenSettings: () => void
  onResetProfile: () => void
  /** 心动列表点行开对方主页（App 层 overlay）。 */
  onOpenProfile: (member: { userId: string; displayName: string; countryCode?: string }) => void
}

export default function MePage({
  profile,
  onOpenSettings,
  onResetProfile,
  onOpenProfile,
}: MePageProps) {
  const lang: LanguageCode = profile.language
  const myId = getVisitorId()
  const [balance, setBalance] = useState<number | null>(null)
  const [streak, setStreak] = useState(0)
  const [following, setFollowing] = useState(0)
  const [followers, setFollowers] = useState(0)
  const [likedYou, setLikedYou] = useState(0)
  const [myPosts, setMyPosts] = useState(0)
  /** 打卡弹层（连续登录天数卡点开）：打卡成功经 onWallet 回写统计数字。 */
  const [checkinOpen, setCheckinOpen] = useState(false)
  /** 心动你的人列表（心动卡片点开）。 */
  const [likedOpen, setLikedOpen] = useState(false)

  useEffect(() => {
    let cancelled = false
    void Promise.all([fetchWallet(myId), fetchBuddies(myId), fetchInbox(myId), fetchFeed()]).then(
      ([wallet, buddies, inbox, feed]) => {
        if (cancelled) return
        if (wallet) {
          setBalance(wallet.balance)
          setStreak(wallet.streak)
        }
        if (buddies) {
          setFollowing(buddies.following.length)
          setFollowers(buddies.fans.length)
        }
        if (inbox) {
          setLikedYou(inbox.entries.filter((e) => e.kind === "liked_you").length)
        }
        if (feed) {
          setMyPosts(feed.posts.filter((p) => p.userId === myId).length)
        }
      },
    )
    return () => {
      cancelled = true
    }
  }, [myId])

  const flag = flagEmoji(profile.countryCode)
  const name = displayNameOf(profile)

  // 「还需 N 天获得 50✦」：7 天一轮轨道上离第 7 天大奖还差几天。
  // 刚拿完大奖（cyclePos=7）时新一轮从头算，还是 7 天。
  const cyclePos = streak === 0 ? 0 : (((streak - 1) % CHECKIN_REWARDS.length) + 1)
  const daysToBig = (CHECKIN_REWARDS.length - cyclePos) || CHECKIN_REWARDS.length
  const bigReward = CHECKIN_REWARDS[CHECKIN_REWARDS.length - 1] ?? 50

  function onWalletSync(state: WalletState): void {
    setBalance(state.balance)
    setStreak(state.streak)
  }

  return (
    <main className="setup me-page">
      <div className="me-hero" aria-hidden="true">
        {profile.avatar && profile.avatar.startsWith("data:image/") ? (
          <img className="me-hero-img" src={profile.avatar} alt="" />
        ) : (
          <span
            className="me-hero-color"
            style={{
              backgroundColor:
                profile.avatar && /^#[0-9a-f]{6}$/i.test(profile.avatar)
                  ? profile.avatar
                  : defaultAvatarColor(myId),
            }}
          />
        )}
        <div className="me-hero-veil" />
      </div>

      <div className="me-page-body">
        <header className="me-topbar">
          <span className="me-stars" title={t(lang, "meWalletHeading")}>
            ✦ {balance === null ? "…" : balance}
          </span>
          <button
            type="button"
            className="me-topbar-btn"
            onClick={onOpenSettings}
            aria-label={t(lang, "settingsTitle")}
            title={t(lang, "settingsTitle")}
          >
            ⚙
          </button>
        </header>

        <section className="me-card me-profile-card">
          <div className="me-profile-row">
            <div className="me-profile-info">
              <div className="me-name">
                {name}
                {flag ? <span className="flag"> {flag}</span> : null}
              </div>
              <div className="me-social">
                <span>{t(lang, "meFollowingCount", { count: String(following) })}</span>
                <span>{t(lang, "meFollowersCount", { count: String(followers) })}</span>
              </div>
            </div>
            <button type="button" className="me-edit-btn" onClick={onOpenSettings}>
              {t(lang, "editProfile")}
            </button>
          </div>
        </section>

        <section className="me-stats-row">
          <button
            type="button"
            className="me-card me-stat me-stat--btn"
            onClick={() => setCheckinOpen(true)}
          >
            <span className="me-stat-num">{streak}</span>
            <span className="me-stat-label">{t(lang, "meStatStreak")}</span>
            <span className="me-stat-sub">
              {t(lang, "meStreakMore", { days: String(daysToBig), reward: String(bigReward) })}
            </span>
          </button>
          <button
            type="button"
            className="me-card me-stat me-stat--btn"
            onClick={() => setLikedOpen(true)}
          >
            <span className="me-stat-num">{likedYou}</span>
            <span className="me-stat-label">{t(lang, "meStatLikedYou")}</span>
            <span className="me-stat-sub">{t(lang, "meLikedYouHint")}</span>
          </button>
        </section>

        <button
          type="button"
          className="me-card me-feed-row"
          onClick={() => navigate(tabPath("feed"))}
        >
          <span className="me-feed-label">{t(lang, "meFeedRow")}</span>
          <span className="me-feed-count">{myPosts}</span>
        </button>

        <ProfileHome
          embedded
          hideHeader
          member={memberOf(profile, myId)}
          language={lang}
          isSelf
          visits={null}
          onBack={() => {}}
          onEditProfile={onOpenSettings}
        />

        <button className="link identity-link" onClick={onResetProfile}>
          {t(lang, "changeIdentity")}
        </button>
      </div>

      {checkinOpen && (
        <div
          className="overlay"
          onClick={(e) => {
            if (e.target === e.currentTarget) setCheckinOpen(false)
          }}
        >
          <div className="me-checkin-panel" role="dialog" aria-label={t(lang, "checkinTitle")}>
            <CheckinCard language={lang} onWallet={onWalletSync} />
          </div>
        </div>
      )}

      {likedOpen && (
        <LikedYouPanel
          language={lang}
          onBack={() => setLikedOpen(false)}
          onOpenProfile={onOpenProfile}
        />
      )}
    </main>
  )
}
