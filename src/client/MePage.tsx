/**
 * 我的 tab（阶段 22）：HelloTalk 风布局 —— 虚化主题照片墙底、顶栏星币/设置、
 * 头像（点按即上传，无「头像」文案）+ 名 + 关注粉丝 + 编辑、统计行（连胜 /
 * 心动你）、动态入口；下方保留打卡卡与内联主页详情（去重头）。
 * 无 VIP / 课程 / 真钱模块。
 */
import { useEffect, useRef, useState } from "react"
import type { LanguageCode, Profile } from "../shared/types"
import { ROOM_THEME_IDS } from "../shared/roomThemes"
import {
  fetchBuddies,
  fetchFeed,
  fetchInbox,
  fetchWallet,
  getVisitorId,
  saveMyProfile,
} from "./api"
import Avatar from "./Avatar"
import CheckinCard from "./CheckinCard"
import ProfileHome from "./ProfileHome"
import { compressAvatar, displayNameOf, flagEmoji, memberOf } from "./profile"
import { navigate, tabPath } from "./router"
import { t } from "./i18n"

/** 照片墙马赛克：从主题缩略图里固定抽 12 张，不引新资源。 */
const WALL_THEME_IDS = ROOM_THEME_IDS.filter((_, i) => i % 7 === 0).slice(0, 12)

interface MePageProps {
  profile: Profile
  onOpenSettings: () => void
  onResetProfile: () => void
  onProfileChange: (next: Profile) => void
}

export default function MePage({
  profile,
  onOpenSettings,
  onResetProfile,
  onProfileChange,
}: MePageProps) {
  const lang: LanguageCode = profile.language
  const myId = getVisitorId()
  const fileRef = useRef<HTMLInputElement | null>(null)
  const [balance, setBalance] = useState<number | null>(null)
  const [streak, setStreak] = useState(0)
  const [following, setFollowing] = useState(0)
  const [followers, setFollowers] = useState(0)
  const [likedYou, setLikedYou] = useState(0)
  const [myPosts, setMyPosts] = useState(0)
  const [avatarBusy, setAvatarBusy] = useState(false)
  const [avatarNote, setAvatarNote] = useState("")

  useEffect(() => {
    let cancelled = false
    void Promise.all([
      fetchWallet(myId),
      fetchBuddies(myId),
      fetchInbox(myId),
      fetchFeed(),
    ]).then(([wallet, buddies, inbox, feed]) => {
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
    })
    return () => {
      cancelled = true
    }
  }, [myId])

  useEffect(() => {
    if (!avatarNote) return
    const timer = window.setTimeout(() => setAvatarNote(""), 4000)
    return () => window.clearTimeout(timer)
  }, [avatarNote])

  async function onAvatarFile(file: File | undefined): Promise<void> {
    if (!file || avatarBusy) return
    setAvatarBusy(true)
    setAvatarNote("")
    const data = await compressAvatar(file)
    if (!data) {
      setAvatarBusy(false)
      setAvatarNote(t(lang, "avatarTooLarge"))
      return
    }
    const sync = await saveMyProfile(myId, {
      displayName: displayNameOf(profile),
      ...(profile.countryCode ? { countryCode: profile.countryCode } : {}),
      ...(profile.gender ? { gender: profile.gender } : {}),
      ...(profile.age !== undefined ? { age: profile.age } : {}),
      ...(profile.job ? { job: profile.job } : {}),
      ...(profile.hobbies ? { hobbies: profile.hobbies } : {}),
      ...(profile.bio ? { bio: profile.bio } : {}),
      ...(profile.skills ? { skills: profile.skills } : {}),
      ...(profile.goals ? { goals: profile.goals } : {}),
      avatar: data,
    })
    setAvatarBusy(false)
    if (!sync.ok) {
      setAvatarNote(t(lang, "profileSyncFailed"))
      return
    }
    if (sync.avatarStatus === "rejected") {
      setAvatarNote(t(lang, "avatarRejected"))
      return
    }
    if (sync.avatarStatus === "busy") {
      setAvatarNote(t(lang, "avatarModerationBusy"))
      return
    }
    onProfileChange({ ...profile, avatar: data })
  }

  const flag = flagEmoji(profile.countryCode)
  const name = displayNameOf(profile)

  return (
    <main className="setup me-page">
      <div className="me-photo-wall" aria-hidden="true">
        <div className="me-photo-wall-grid">
          {WALL_THEME_IDS.map((id) => (
            <img key={id} src={`/themes/${id}-thumb.jpg`} alt="" loading="lazy" />
          ))}
        </div>
        <div className="me-photo-wall-veil" />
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
            <div className="me-avatar-wrap">
              <Avatar
                avatar={profile.avatar}
                seed={myId}
                label={name}
                size={72}
                onClick={() => {
                  if (!avatarBusy) fileRef.current?.click()
                }}
                title={t(lang, "avatarUpload")}
              />
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                hidden
                onChange={(e) => {
                  void onAvatarFile(e.target.files?.[0])
                  e.target.value = ""
                }}
              />
            </div>
            <div className="me-profile-info">
              <div className="me-name">
                {name}
                {flag ? <span className="flag"> {flag}</span> : null}
              </div>
              <div className="me-social">
                <span>
                  {t(lang, "meFollowingCount", { count: String(following) })}
                </span>
                <span>
                  {t(lang, "meFollowersCount", { count: String(followers) })}
                </span>
              </div>
            </div>
            <button type="button" className="me-edit-btn" onClick={onOpenSettings}>
              {t(lang, "editProfile")}
            </button>
          </div>
          {avatarNote && (
            <p className="me-avatar-note" role="alert">
              {avatarNote}
            </p>
          )}
        </section>

        <section className="me-stats-row">
          <div className="me-card me-stat">
            <span className="me-stat-num">{streak}</span>
            <span className="me-stat-label">{t(lang, "meStatStreak")}</span>
          </div>
          <div className="me-card me-stat">
            <span className="me-stat-num">{likedYou}</span>
            <span className="me-stat-label">{t(lang, "meStatLikedYou")}</span>
          </div>
        </section>

        <button
          type="button"
          className="me-card me-feed-row"
          onClick={() => navigate(tabPath("feed"))}
        >
          <span className="me-feed-label">{t(lang, "meFeedRow")}</span>
          <span className="me-feed-count">{myPosts}</span>
        </button>

        <CheckinCard language={lang} />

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
    </main>
  )
}
