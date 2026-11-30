/**
 * 用户主页（应用内视图状态，不新增路由）：阶段 18 炫化版 —— 大海报 hero
 * （照片/头像做虚化背景）、头像、显示名 + 国旗、照片墙、技能、目标、全部
 * 已填字段与完整简介。数据三层合并：房间广播的成员档案兜底，GET /api/user
 * 的全局档案是权威展示面（照片/技能/目标只存在目录 DO，按需 HTTP 拉取，
 * join 热路径不带）。看自己时：编辑入口 + 真实的主页访客名单（免费全可见）。
 */
import { useEffect, useMemo, useState } from "react"
import type { GlobalProfile, GiftRecord } from "../shared/types"
import type { LanguageCode, RoomMemberProfile } from "../shared/types"
import type { ProfileVisitEntry } from "../shared/protocol"
import { isValidVisitorId } from "../shared/profile"
import {
  fetchRelationship,
  fetchUserGifts,
  fetchUserProfile,
  fetchUserPhotos,
  fetchWallet,
  followUser,
  getVisitorId,
  sendGift,
  sendGreet,
  unfollowUser,
} from "./api"
import Avatar from "./Avatar"
import { displayNameOf, flagEmoji, genderLabel, loadProfile, profileFieldRows } from "./profile"
import { t } from "./i18n"

/** 礼物三档（与服务端 GIFT_AMOUNTS 一致，全额到账）。 */
const GIFT_TIERS: readonly number[] = [5, 20, 100]
/** 打招呼发起价（与服务端 GREET_COST 一致；对方回应免费）。 */
const GREET_COST = 5
const GREET_TEXT_MAX = 60

export default function ProfileHome({
  member,
  language,
  isSelf,
  visits,
  onBack,
  onEditProfile,
  embedded = false,
  hideHeader = false,
  viewerName,
  viewerCountry,
}: {
  member: RoomMemberProfile
  language: LanguageCode
  /** 看的是自己：额外给「编辑资料」入口 + 主页访客名单。 */
  isSelf: boolean
  /** 自己的主页访客（真实记录，最新在前）；null = 还没拉到。 */
  visits: ProfileVisitEntry[] | null
  onBack: () => void
  onEditProfile: () => void
  /**
   * 内联模式（阶段 19A「我的」tab）：static 布局、不带 role=dialog、
   * 不渲染返回/编辑按钮（tab 页自己的操作条负责）；Chat overlay 用法不变。
   */
  embedded?: boolean
  /**
   * 隐藏 hero + 头像行（阶段 22「我的」页自带 HT 风头部，避免重复）。
   */
  hideHeader?: boolean
  /**
   * 操作条（阶段 19B）：观看者的快照显示名（关注/打招呼快照用）。
   * 非内联、非自己、真人 UUID 目标时显示关注/打招呼/送礼三按钮。
   */
  viewerName?: string
  viewerCountry?: string
}) {
  /** 全局档案（权威展示面）；null = 还没拉到或没有（回退房间档案）。 */
  const [global, setGlobal] = useState<GlobalProfile | null>(null)
  /** 6 槽照片墙；null = 还没拉到。 */
  const [photos, setPhotos] = useState<Array<string | null> | null>(null)
  /** 收到的礼物（阶段 19B，所有访客可见）；null = 还没拉到。 */
  const [gifts, setGifts] = useState<GiftRecord[] | null>(null)

  // userId 即 visitorId（阶段 11 起同源）：直接查目录 DO 的权威展示面
  useEffect(() => {
    let cancelled = false
    setGlobal(null)
    setPhotos(null)
    setGifts(null)
    fetchUserProfile(member.userId).then((p) => {
      if (!cancelled) setGlobal(p)
    })
    fetchUserPhotos(member.userId).then((list) => {
      if (!cancelled) setPhotos(list)
    })
    fetchUserGifts(member.userId).then((list) => {
      if (!cancelled) setGifts(list)
    })
    return () => {
      cancelled = true
    }
  }, [member.userId])

  // ── 操作条（阶段 19B）：关注 toggle / 打招呼 / 送礼 ─────────────
  // 观看者快照名：调用方显式传入优先；否则从本地档案兜底（Chat 的 overlay
  // 用法零改动也能拿到——关注/打招呼快照名必须真实，绝不造假）。
  const viewer = useMemo(() => {
    if (viewerName) return { name: viewerName, countryCode: viewerCountry }
    const local = loadProfile()
    return local
      ? { name: displayNameOf(local), ...(local.countryCode ? { countryCode: local.countryCode } : {}) }
      : null
  }, [viewerName, viewerCountry])
  const showActions =
    !embedded && !isSelf && !!viewer && isValidVisitorId(member.userId) && !member.isAi
  const [rel, setRel] = useState<boolean | null>(null)
  const [sheet, setSheet] = useState<"gift" | "greet" | null>(null)
  const [note, setNote] = useState("")
  const [balance, setBalance] = useState<number | null>(null)
  const [greetText, setGreetText] = useState("")
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!showActions) return
    let cancelled = false
    setRel(null)
    fetchRelationship(member.userId).then((value) => {
      if (!cancelled) setRel(value)
    })
    return () => {
      cancelled = true
    }
  }, [showActions, member.userId])

  useEffect(() => {
    if (sheet !== "gift") return
    let cancelled = false
    fetchWallet(getVisitorId()).then((wallet) => {
      if (!cancelled) setBalance(wallet?.balance ?? null)
    })
    return () => {
      cancelled = true
    }
  }, [sheet])

  // 目标变化或不可操作时收起弹层（切人后不留旧弹层）
  useEffect(() => {
    if (!showActions && sheet) {
      setSheet(null)
      setNote("")
    }
  }, [showActions, sheet])

  async function toggleFollow(): Promise<void> {
    if (busy || rel === null || !viewer) return
    setBusy(true)
    setNote("")
    const result = rel
      ? await unfollowUser(member.userId)
      : await followUser(member.userId, viewer.name, viewer.countryCode)
    setBusy(false)
    if (result.ok) setRel(!rel)
    else setNote(result.code === "already_following" ? t(language, "errAlreadyFollowing") : t(language, "errFallback"))
  }

  async function doGift(amount: number): Promise<void> {
    if (busy || !viewer) return
    setBusy(true)
    setNote("")
    const result = await sendGift(member.userId, amount, viewer.name)
    setBusy(false)
    if (result.ok) {
      setNote(t(language, "giftSent"))
      setBalance((prev) => (prev === null ? prev : prev - amount))
    } else {
      setNote(
        result.code === "insufficient_balance"
          ? t(language, "errInsufficientBalance")
          : t(language, "errFallback"),
      )
    }
  }

  async function doGreet(): Promise<void> {
    const body = greetText.trim()
    if (busy || !viewer || !body) return
    setBusy(true)
    setNote("")
    const result = await sendGreet(member.userId, body, { name: viewer.name, countryCode: viewer.countryCode })
    setBusy(false)
    if (result.ok) {
      setGreetText("")
      setNote(t(language, "greetSent"))
    } else {
      setNote(
        result.code === "insufficient_balance"
          ? t(language, "errInsufficientBalance")
          : result.code === "filtered"
            ? t(language, "errFiltered")
            : t(language, "errFallback"),
      )
    }
  }

  // 房间档案兜底、全局字段覆盖（后者是保存过的权威值）
  const merged: RoomMemberProfile = global
    ? {
        ...member,
        displayName: global.displayName || member.displayName,
        ...(global.countryCode !== undefined ? { countryCode: global.countryCode } : {}),
        ...(global.avatar !== undefined ? { avatar: global.avatar } : {}),
        ...(global.gender !== undefined ? { gender: global.gender } : {}),
        ...(global.age !== undefined ? { age: global.age } : {}),
        ...(global.job !== undefined ? { job: global.job } : {}),
        ...(global.hobbies !== undefined ? { hobbies: global.hobbies } : {}),
        ...(global.bio !== undefined ? { bio: global.bio } : {}),
      }
    : member
  const flag = flagEmoji(merged.countryCode)
  const rows = profileFieldRows(language, merged)

  // hero 虚化背景：第一张照片优先，其次头像 dataURL（预设色块没有图，不铺）
  const wallPhotos = photos ?? []
  const firstPhoto = wallPhotos.find((p): p is string => p !== null) ?? null
  const avatarImage = merged.avatar?.startsWith("data:image/") ? merged.avatar : null
  const heroImage = firstPhoto ?? avatarImage
  const photoCount = wallPhotos.filter((p) => p !== null).length

  // 自己的聊天语言徽章：Intl.DisplayNames 按界面语言显示语言名（无翻译表）
  let selfLanguageName = ""
  if (isSelf) {
    try {
      selfLanguageName =
        new Intl.DisplayNames([language], { type: "language" }).of(language) ?? language
    } catch {
      selfLanguageName = language
    }
  }

  return (
    <div
      className={embedded ? "profile-home profile-home--inline" : "profile-home"}
      role={embedded ? undefined : "dialog"}
      aria-label={merged.displayName}
    >
      <div className="profile-home-inner">
        {!hideHeader && heroImage && (
          <div className="profile-hero" aria-hidden="true">
            <img className="profile-hero-bg" src={heroImage} alt="" />
            <div className="profile-hero-tint" />
          </div>
        )}
        {/* 头部排版（阶段 18）：左头像、右上方昵称+国旗、下方性别/语言徽章 */}
        {!hideHeader && (
          <div className={`profile-head profile-head--split${heroImage ? " profile-head--hero" : ""}`}>
            <Avatar
              avatar={merged.avatar}
              seed={merged.userId}
              label={merged.displayName}
              size={88}
            />
            <div className="profile-head-info">
              <span className="profile-name profile-name-lg">
                {merged.displayName}
                {flag ? <span className="flag"> {flag}</span> : null}
              </span>
              <div className="profile-head-chips">
                {genderLabel(language, merged.gender) && (
                  <span className="profile-chip">{genderLabel(language, merged.gender)}</span>
                )}
                {/* 语言徽章只给自己看（别人的聊天语言档案里没有，不编造） */}
                {isSelf && <span className="profile-chip profile-chip--lang">{selfLanguageName}</span>}
              </div>
            </div>
          </div>
        )}

        {photoCount > 0 && (
          <div className="photo-wall">
            <h3>{t(language, "photoWallLabel")}</h3>
            <div className="photo-grid">
              {wallPhotos.map((photo, index) =>
                photo ? (
                  <img
                    key={index}
                    className="photo-cell"
                    src={photo}
                    alt={`${t(language, "photoWallLabel")} ${index + 1}`}
                    loading="lazy"
                  />
                ) : null,
              )}
            </div>
          </div>
        )}

        {/* 收到的礼物（阶段 19B）：所有访客可见的真实记录（快照名），免费 */}
        {gifts !== null && gifts.length > 0 && (
          <div className="gifts-section">
            <h3>{t(language, "giftsHeading")}</h3>
            {gifts.map((gift) => (
              <div className="gift-row" key={gift.id}>
                <span className="gift-row-kind" aria-hidden="true">
                  ✦
                </span>
                <span className="gift-row-text">
                  {t(language, "giftFrom", { name: gift.fromName, count: String(gift.amount) })}
                </span>
                <span className="gift-row-time">
                  {new Date(gift.at).toLocaleString(language, {
                    month: "short",
                    day: "numeric",
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </span>
              </div>
            ))}
          </div>
        )}

        {(global?.skills || global?.goals) && (
          <div className="profile-aims">
            {global?.skills && (
              <div className="aim-block">
                <h3>{t(language, "skillsLabel")}</h3>
                <p>{global.skills}</p>
              </div>
            )}
            {global?.goals && (
              <div className="aim-block">
                <h3>{t(language, "goalsLabel")}</h3>
                <p>{global.goals}</p>
              </div>
            )}
          </div>
        )}

        {rows.length > 0 ? (
          <dl className="profile-fields">
            {rows.map(([k, v]) => (
              <div className="profile-field" key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
        ) : (
          photoCount === 0 && (
            <p className="profile-empty">{t(language, "profileCardEmpty")}</p>
          )
        )}

        {isSelf && (
          <div className="visitors-section">
            <h3>{t(language, "visitorsHeading")}</h3>
            {visits === null ? null : visits.length === 0 ? (
              <p className="visitors-empty">{t(language, "visitorsEmpty")}</p>
            ) : (
              visits.map((visit) => (
                <div className="visitor-row" key={`${visit.viewerId}:${visit.at}`}>
                  <Avatar
                    avatar={visit.viewerAvatar}
                    seed={visit.viewerId}
                    label={visit.viewerName}
                    size={24}
                  />
                  <span>{visit.viewerName}</span>
                  {flagEmoji(visit.viewerCountryCode) ? (
                    <span className="flag">{flagEmoji(visit.viewerCountryCode)}</span>
                  ) : null}
                  <span className="visitor-time">
                    {new Date(visit.at).toLocaleString(language, {
                      month: "short",
                      day: "numeric",
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </span>
                </div>
              ))
            )}
          </div>
        )}

        {/* 操作条（阶段 19B）：非内联、非自己、真人目标时显示三按钮 */}
        {showActions && (
          <div className="profile-actions">
            <button
              type="button"
              className={`profile-action-btn${rel ? " profile-action-btn--on" : ""}`}
              disabled={busy || rel === null}
              onClick={() => void toggleFollow()}
            >
              {rel ? t(language, "actionFollowDone") : t(language, "actionFollow")}
            </button>
            <button
              type="button"
              className="profile-action-btn"
              onClick={() => {
                setSheet(sheet === "greet" ? null : "greet")
                setNote("")
              }}
            >
              {t(language, "actionGreet")}
            </button>
            <button
              type="button"
              className="profile-action-btn"
              onClick={() => {
                setSheet(sheet === "gift" ? null : "gift")
                setNote("")
              }}
            >
              {t(language, "actionGift")}
            </button>
          </div>
        )}
        {sheet === "gift" && (
          <div className="gift-sheet">
            <h4>{t(language, "giftTitle")}</h4>
            <p className="gift-sheet-balance">
              {t(language, "giftBalance", { count: balance === null ? "…" : String(balance) })}
            </p>
            <div className="gift-sheet-options">
              {GIFT_TIERS.map((amount) => (
                <button
                  key={amount}
                  type="button"
                  className="gift-sheet-btn"
                  disabled={busy || (balance !== null && balance < amount)}
                  onClick={() => void doGift(amount)}
                >
                  {amount} ✦
                </button>
              ))}
            </div>
            {note && <p className="profile-action-note">{note}</p>}
          </div>
        )}
        {sheet === "greet" && (
          <div className="greet-sheet">
            <h4>{t(language, "greetTitle")}</h4>
            <textarea
              className="greet-sheet-input"
              value={greetText}
              maxLength={GREET_TEXT_MAX}
              placeholder={t(language, "greetPlaceholder")}
              onChange={(e) => setGreetText(e.target.value)}
            />
            <p className="greet-sheet-hint">{t(language, "greetHint", { count: String(GREET_COST) })}</p>
            <button
              type="button"
              className="greet-sheet-btn"
              disabled={busy || greetText.trim().length === 0}
              onClick={() => void doGreet()}
            >
              {t(language, "greetSendBtn", { count: String(GREET_COST) })}
            </button>
            {note && <p className="profile-action-note">{note}</p>}
          </div>
        )}

        {!embedded && (
          <div className="form-actions profile-home-actions">
            {isSelf && (
              <button type="button" className="link" onClick={onEditProfile}>
                {t(language, "editProfile")}
              </button>
            )}
            <button type="button" className="profile-home-back" onClick={onBack}>
              {t(language, "closeBtn")}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
