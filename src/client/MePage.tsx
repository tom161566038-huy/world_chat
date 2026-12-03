/**
 * 我的 tab（阶段 22，2026-12-01 修订）：虚化头像底（有头像虚化头像，
 * 没有虚化默认色块——不再用聊天房间主题墙）+ 顶栏星币/设置 + 名字卡
 * （圆头像恢复展示：没设过头像用 seed 稳定色块打底，点开设置面板）
 * + 连续登录天数卡（点开打卡弹层，附「还需 N 天获得 50✦」）；关注/粉丝
 * 计数可点开列表（2026-12-03 起取代心动列表——社交动作统一为
 * 打招呼/关注/送礼三种）；动态入口、内联主页详情（去重头）保留。
 * 换身份是注销级重操作，入口在设置面板二次确认后执行，本页不再放。
 * 无 VIP / 课程 / 真钱模块。
 */
import { useEffect, useRef, useState } from "react"
import type { LanguageCode, Profile } from "../shared/types"
import { CHECKIN_REWARDS } from "../shared/wallet"
import type { WalletState } from "../shared/wallet"
import {
  fetchBuddies,
  fetchUserGifts,
  fetchUserProfile,
  fetchWallet,
  getVisitorId,
  saveMyProfile,
} from "./api"
import type { GiftRecord } from "../shared/types"
import Avatar from "./Avatar"
import BuddiesPage from "./BuddiesPage"
import CheckinCard from "./CheckinCard"
import InboxPanel from "./InboxPanel"
import ProfileHome from "./ProfileHome"
import PropsPanel from "./PropsPanel"
import { compressAvatar, compressHero, defaultAvatarColor, displayNameOf, flagEmoji, memberOf } from "./profile"
import { goldStars, StarSym } from "./star"
import { t } from "./i18n"

interface MePageProps {
  profile: Profile
  onOpenSettings: () => void
  /** 头像直传成功后写回 App 的 profile 状态（2026-12-03）。 */
  onSaveProfile: (profile: Profile) => void
  /** 心动列表点行开对方主页（App 层 overlay）。 */
  onOpenProfile: (member: { userId: string; displayName: string; countryCode?: string }) => void
}

export default function MePage({
  profile,
  onOpenSettings,
  onSaveProfile,
  onOpenProfile,
}: MePageProps) {
  const lang: LanguageCode = profile.language
  const myId = getVisitorId()
  const [balance, setBalance] = useState<number | null>(null)
  const [streak, setStreak] = useState(0)
  const [following, setFollowing] = useState(0)
  const [followers, setFollowers] = useState(0)
  /**
   * 背景墙原图（2026-12-02）：全局档案里的 heroImage（头像上传时一并存的
   * 1280px 高清版）。本地 Profile 只有压缩小头像，放大铺墙会锯齿。
   */
  const [heroImage, setHeroImage] = useState<string | null>(null)
  /** 打卡弹层（连续登录天数卡点开）：打卡成功经 onWallet 回写统计数字。 */
  const [checkinOpen, setCheckinOpen] = useState(false)
  /** 关注/粉丝列表（2026-12-02：我的页社会计数点开，BuddiesPage 面板模式）。 */
  const [buddiesOpen, setBuddiesOpen] = useState(false)
  /** 我的礼物 + 道具栏（2026-12-03：统计卡直接开道具栏，不用钻成就 tab）。 */
  const [gifts, setGifts] = useState<GiftRecord[] | null>(null)
  const [propsOpen, setPropsOpen] = useState(false)
  /** 头像直传（2026-12-03）：点头像直接开文件选择，选完自动压缩+送审+保存 */
  const avatarFileRef = useRef<HTMLInputElement | null>(null)
  const [avatarUploading, setAvatarUploading] = useState(false)
  /** 直传失败提示（rejected=审核没过 / busy=审核忙 / failed=网络） */
  const [avatarNote, setAvatarNote] = useState<"rejected" | "busy" | "failed" | null>(null)

  /** 点头像直传：压缩（头像+背景墙双压）→ saveMyProfile 送审保存 → 写回。 */
  async function pickAvatarFile(file: File | undefined) {
    if (!file || avatarUploading) return
    setAvatarNote(null)
    const [data, hero] = await Promise.all([compressAvatar(file), compressHero(file)])
    if (!data) {
      setAvatarNote("failed")
      return
    }
    setAvatarUploading(true)
    const sync = await saveMyProfile(myId, {
      displayName: displayNameOf(profile),
      avatar: data,
      ...(hero ? { heroImage: hero } : {}),
    })
    setAvatarUploading(false)
    if (!sync.ok) {
      setAvatarNote("failed")
      return
    }
    if (sync.avatarStatus === "rejected" || sync.avatarStatus === "busy") {
      setAvatarNote(sync.avatarStatus === "rejected" ? "rejected" : "busy")
      return
    }
    onSaveProfile({ ...profile, avatar: data })
  }

  useEffect(() => {
    let cancelled = false
    void Promise.all([fetchWallet(myId), fetchBuddies(myId), fetchUserProfile(myId), fetchUserGifts(myId)]).then(
      ([wallet, buddies, global, giftList]) => {
        if (cancelled) return
        if (wallet) {
          setBalance(wallet.balance)
          setStreak(wallet.streak)
        }
        if (buddies) {
          setFollowing(buddies.following.length)
          setFollowers(buddies.fans.length)
        }
        if (giftList) setGifts(giftList)
        if (global?.heroImage?.startsWith("data:image/")) {
          setHeroImage(global.heroImage)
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
        {heroImage ? (
          <img className="me-hero-img" src={heroImage} alt="" />
        ) : profile.avatar && profile.avatar.startsWith("data:image/") ? (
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
            {balance === null ? "…" : balance} <StarSym />
          </span>
          {/* 收件箱铃铛（2026-12-01）：与首页问候行同一功能，靠右；点击进全屏消息页 */}
          <InboxPanel language={lang} />
        </header>

        <section className="me-card me-profile-card">
          <div className="me-profile-row">
            <div className="profile-avatar-wrap">
              {/* 头像直传（2026-12-03 用户修订）：点头像/遮罩直接开文件选择，
                  选完自动压缩送审保存，不再绕道设置页 */}
              <Avatar
                avatar={profile.avatar}
                seed={myId}
                label={name}
                size={56}
                onClick={() => avatarFileRef.current?.click()}
                title={t(lang, "avatarUpload")}
              />
              {!(profile.avatar && profile.avatar.startsWith("data:image/")) && (
                <button
                  type="button"
                  className="avatar-upload-hint"
                  onClick={() => avatarFileRef.current?.click()}
                >
                  {t(lang, "avatarHintUpload")}
                </button>
              )}
              {avatarUploading && (
                <span className="upload-spin upload-spin--round" aria-hidden="true" />
              )}
              <input
                ref={avatarFileRef}
                type="file"
                accept="image/*"
                hidden
                onChange={(e) => {
                  void pickAvatarFile(e.target.files?.[0])
                  e.target.value = ""
                }}
              />
            </div>
            <div className="me-profile-info">
              <div className="me-name">
                {name}
                {flag ? <span className="flag"> {flag}</span> : null}
              </div>
              {/* 关注/粉丝计数可点（2026-12-02）：打开关注/粉丝列表面板 */}
              <div className="me-social">
                <button type="button" className="me-social-btn" onClick={() => setBuddiesOpen(true)}>
                  {t(lang, "meFollowingCount", { count: String(following) })}
                </button>
                <button type="button" className="me-social-btn" onClick={() => setBuddiesOpen(true)}>
                  {t(lang, "meFollowersCount", { count: String(followers) })}
                </button>
              </div>
            </div>
            <button type="button" className="me-edit-btn" onClick={onOpenSettings}>
              {t(lang, "editProfile")}
            </button>
          </div>
          {/* 头像直传失败提示（成功无感，头像原地换新） */}
          {avatarNote && (
            <p className="settings-error">
              {avatarNote === "rejected"
                ? t(lang, "avatarRejected")
                : avatarNote === "busy"
                  ? t(lang, "avatarModerationBusy")
                  : t(lang, "profileSyncFailed")}
            </p>
          )}
        </section>

        {/* 统计卡（2026-12-03）：打卡 + 我的礼物（道具栏入口提级——此前埋在
            成就 tab 的 pill 里，用户找不到；点卡直接开道具栏卖礼物变现） */}
        <section className="me-stats-row">
          <button
            type="button"
            className="me-card me-stat me-stat--btn"
            onClick={() => setCheckinOpen(true)}
          >
            <span className="me-stat-num">{streak}</span>
            <span className="me-stat-label">{t(lang, "meStatStreak")}</span>
            <span className="me-stat-sub">
              {goldStars(t(lang, "meStreakMore", { days: String(daysToBig), reward: String(bigReward) }))}
            </span>
          </button>
          <button
            type="button"
            className="me-card me-stat me-stat--btn"
            onClick={() => setPropsOpen(true)}
          >
            <span className="me-stat-num">{gifts?.filter((g) => !g.sold).length ?? 0}</span>
            <span className="me-stat-label">{t(lang, "meGiftsCard")}</span>
            <span className="me-stat-sub">{t(lang, "meGiftsHint")}</span>
          </button>
        </section>

        {/* 阶段 23：动态入口行换成 ProfileHome 的三 tab（动态 tab 带数量）。
            2026-12-01 收进 .me-lower：左右顶满屏宽的大容器，与上面三张
            独立卡片（个人/打卡/心动）区分开。 */}
        <div className="me-lower">
          <ProfileHome
            embedded
            hideHeader
            member={memberOf(profile, myId)}
            language={lang}
            isSelf
            visits={null}
            onBack={() => {}}
            onEditProfile={onOpenSettings}
            onOpenCheckin={() => setCheckinOpen(true)}
          />
        </div>
      </div>

      {checkinOpen && (
        <div
          className="overlay"
          onClick={(e) => {
            if (e.target === e.currentTarget) setCheckinOpen(false)
          }}
        >
          <div className="me-checkin-panel" role="dialog" aria-label={t(lang, "checkinTitle")}>
            <CheckinCard language={lang} onWallet={onWalletSync} onClose={() => setCheckinOpen(false)} />
          </div>
        </div>
      )}

      {/* 道具栏（2026-12-03）：与成就 tab 同一个共用 PropsPanel，卖出即回写 */}
      {propsOpen && (
        <PropsPanel
          language={lang}
          gifts={gifts}
          onGifts={(next) => setGifts(next)}
          onSold={(total) => setBalance((prev) => (prev ?? 0) + total)}
          onClose={() => setPropsOpen(false)}
        />
      )}

      {/* 关注/粉丝列表（2026-12-02）：与心动面板同规格的弹层 */}
      {buddiesOpen && (
        <div
          className="overlay"
          onClick={(e) => {
            if (e.target === e.currentTarget) setBuddiesOpen(false)
          }}
        >
          <div className="me-list-panel" role="dialog" aria-label={t(lang, "tabBuddies")}>
            <div className="panel-top">
              <button
                type="button"
                className="panel-close"
                onClick={() => setBuddiesOpen(false)}
                aria-label={t(lang, "closeBtn")}
              >
                ×
              </button>
              <h2>{t(lang, "tabBuddies")}</h2>
              <span className="panel-spacer" aria-hidden="true" />
            </div>
            <div className="me-list-body">
              <BuddiesPage profile={profile} onOpenProfile={onOpenProfile} inPanel />
            </div>
          </div>
        </div>
      )}
    </main>
  )
}
