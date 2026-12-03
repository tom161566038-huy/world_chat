/**
 * 用户主页（阶段 23 Tab 化）：统一组件两种形态（self / other），同一
 * 页面内三个 tab——个人档案 / 动态(带数量) / 成就。档案 tab 是原展示
 * 内容（照片墙、skills/goals、资料字段、self 访客名单）；动态 tab 按
 * member.userId 过滤全站帖子流；成就 tab 的 self 形态含打卡区（点击
 * 经 onOpenCheckin 打开调用方的打卡弹层）、里程碑徽章（deriveMilestones
 * 推导）、奖励流水与收到的礼物、计数卡；other 形态只显示数字网格
 * （fetchUserStats，公开安全）。数据三层合并：房间广播的成员档案兜底，
 * GET /api/user 的全局档案是权威展示面（照片/技能/目标只存在目录 DO，
 * 按需 HTTP 拉取，join 热路径不带）。
 */
import { useEffect, useMemo, useRef, useState } from "react"
import PhotoViewer from "./PhotoViewer"
import type { GlobalPhoto, GlobalProfile, GiftRecord } from "../shared/types"
import type { LanguageCode, RoomMemberProfile } from "../shared/types"
import type { FeedPost } from "../shared/types"
import type { UserStats } from "../shared/achievements"
import { deriveMilestones } from "../shared/achievements"
import type { ProfileVisitEntry } from "../shared/protocol"
import type { WalletReason, WalletState } from "../shared/wallet"
import { isValidVisitorId } from "../shared/profile"
import {
  deletePost,
  fetchRelationship,
  fetchUserGifts,
  fetchUserPosts,
  fetchUserProfile,
  fetchUserPhotos,
  fetchUserStats,
  fetchWallet,
  followUser,
  getVisitorId,
  sellGifts,
  sendGift,
  sendGreet,
  sendInvite,
  unfollowUser,
} from "./api"
import Avatar from "./Avatar"
import FeedCard from "./FeedCard"
import { startPostEdit } from "./ComposePage"
import { GIFT_TIERS, giftItemOf } from "./giftItems"
import GenderSym from "./GenderSym"
import { displayNameOf, flagEmoji, genderSymbol, loadProfile, profileFieldRows, regionName } from "./profile"
import { goldStars, StarSym } from "./star"
import { t } from "./i18n"

/** 打招呼发起价（与服务端 GREET_COST 一致；对方回应免费）。 */
const GREET_COST = 5
const GREET_TEXT_MAX = 60

type ProfileTab = "profile" | "feed" | "ach"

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
  inviteSlug,
  onOpenCheckin,
}: {
  member: RoomMemberProfile
  language: LanguageCode
  /** 看的是自己：额外给「编辑资料」入口 + 主页访客名单 + 完整成就区。 */
  isSelf: boolean
  /** 自己的主页访客（真实记录，最新在前）；null = 还没拉到。 */
  visits: ProfileVisitEntry[] | null
  onBack: () => void
  onEditProfile: () => void
  /**
   * 内联模式（阶段 19A「我的」tab）：static 布局、不带 role=dialog；
   * Chat overlay 用法不变（阶段 23 起操作条只看 isSelf，与 embedded 解耦）。
   */
  embedded?: boolean
  /**
   * 隐藏 hero + 头像行（阶段 22「我的」页自带 HT 风头部，避免重复）。
   */
  hideHeader?: boolean
  /**
   * 操作条（阶段 19B）：观看者的快照显示名（关注/打招呼快照用）。
   * 非自己、真人 UUID 目标时显示关注/打招呼/送礼三按钮。
   */
  viewerName?: string
  viewerCountry?: string
  /**
   * 邀请目标房间 slug（2026-12-02 改显式传入）：只在聊天房间场景传当前房间——
   * 大厅/搭子页开的主页不传就不显示邀请按钮（那里没有「对应哪个房」的语境，
   * 以前取最近房间会邀进一个对方莫名其妙的房甚至报错）。
   */
  inviteSlug?: string
  /**
   * 成就 tab 打卡区点击回调（阶段 23）：打卡弹层由调用方自管
   * （MePage 传入，打开它已有的 CheckinCard 弹层），本组件不自管弹层。
   */
  onOpenCheckin?: () => void
}) {
  /** 全局档案（权威展示面）；null = 还没拉到或没有（回退房间档案）。 */
  const [global, setGlobal] = useState<GlobalProfile | null>(null)
  /** 6 槽照片墙；null = 还没拉到。 */
  const [photos, setPhotos] = useState<Array<GlobalPhoto | null> | null>(null)
  /** 当前 tab。 */
  const [tab, setTab] = useState<ProfileTab>("profile")
  /** 该用户的帖子（动态 tab，按 userId 过滤全站流）；null = 还没拉到。 */
  const [posts, setPosts] = useState<FeedPost[] | null>(null)
  /** 公开数字统计（成就 tab）；null = 还没拉到。 */
  const [stats, setStats] = useState<UserStats | null>(null)
  /** 自己的钱包态（成就 tab 奖励流水用）；null = 还没拉到。 */
  const [wallet, setWallet] = useState<WalletState | null>(null)
  /** 收到的礼物（成就 tab，self 形态显示列表）；null = 还没拉到。 */
  const [gifts, setGifts] = useState<GiftRecord[] | null>(null)
  /** 成就 tab 是否已激活过（懒加载只拉一次）。 */
  const [achLoaded, setAchLoaded] = useState(false)

  // userId 即 visitorId（阶段 11 起同源）：直接查目录 DO 的权威展示面。
  // 照片墙/帖子流首屏拉（tab 角标要数量），成就区数据首次进 tab 才拉。
  useEffect(() => {
    let cancelled = false
    setGlobal(null)
    setPhotos(null)
    setPosts(null)
    setStats(null)
    setWallet(null)
    setGifts(null)
    setAchLoaded(false)
    setTab("profile")
    fetchUserProfile(member.userId).then((p) => {
      if (!cancelled) setGlobal(p)
    })
    fetchUserPhotos(member.userId).then((list) => {
      if (!cancelled) setPhotos(list)
    })
    fetchUserPosts(member.userId).then((list) => {
      if (!cancelled) setPosts(list)
    })
    return () => {
      cancelled = true
    }
  }, [member.userId, language])

  // 成就 tab 懒加载：数字统计（两种形态都要）；self 另拉钱包流水与收礼列表
  useEffect(() => {
    if (tab !== "ach" || achLoaded) return
    setAchLoaded(true)
    let cancelled = false
    fetchUserStats(member.userId).then((s) => {
      if (!cancelled) setStats(s)
    })
    if (isSelf) {
      fetchWallet(getVisitorId()).then((w) => {
        if (!cancelled) setWallet(w)
      })
      fetchUserGifts(member.userId).then((list) => {
        if (!cancelled) setGifts(list)
      })
    }
    return () => {
      cancelled = true
    }
  }, [tab, achLoaded, member.userId, isSelf])

  async function deleteMyPost(postId: string): Promise<void> {
    const result = await deletePost(postId)
    if (result.ok) {
      setPosts((prev) => (prev ? prev.filter((p) => p.id !== postId) : prev))
    }
  }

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
  // 阶段 23 解耦：操作条只看「非自己」——MePage embedded 的 self 形态自然
  // 无操作条，Chat/overlay 的 other 形态（含 embedded 其他用法）保留。
  const showActions =
    !isSelf && !!viewer && isValidVisitorId(member.userId) && !member.isAi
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
    fetchWallet(getVisitorId()).then((w) => {
      if (!cancelled) setBalance(w?.balance ?? null)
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

  // 点弹层以外的空白处关闭（2026-12-02）：pointerdown 监听，弹层内和操作条
  // 按钮上按下不算——按钮保留自己的 toggle 行为
  const sheetRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!sheet) return
    function onPointerDown(e: PointerEvent): void {
      const target = e.target as Node | null
      if (!target) return
      if (sheetRef.current?.contains(target)) return
      if (target instanceof Element && target.closest(".profile-actions")) return
      setSheet(null)
    }
    document.addEventListener("pointerdown", onPointerDown)
    return () => document.removeEventListener("pointerdown", onPointerDown)
  }, [sheet])

  async function toggleFollow(): Promise<void> {
    if (busy || rel === null || !viewer) return
    setBusy(true)
    setNote("")
    const result = rel
      ? await unfollowUser(member.userId)
      : await followUser(member.userId, viewer.name, viewer.countryCode)
    setBusy(false)
    if (result.ok) setRel(!rel)
    else
      setNote(
        result.code === "already_following"
          ? t(language, "errAlreadyFollowing")
          : result.code === "follow_blocked"
            ? t(language, "errFollowBlocked")
            : t(language, "errFallback"),
      )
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
        result.code === "greet_duplicated"
          ? t(language, "greetDupToast")
          : result.code === "insufficient_balance"
            ? t(language, "errInsufficientBalance")
            : result.code === "filtered"
              ? t(language, "errFiltered")
              : t(language, "errFallback"),
      )
    }
  }

  /** 邀请进房（2026-12-02）：目标房间由调用方显式传入（房间场景=当前房间）。 */
  async function doInvite(slug: string): Promise<void> {
    if (busy || !viewer) return
    setBusy(true)
    setNote("")
    const result = await sendInvite(member.userId, slug, {
      name: viewer.name,
      countryCode: viewer.countryCode,
    })
    setBusy(false)
    setNote(result.ok ? t(language, "inviteSent") : t(language, "errFallback"))
  }

  // ── 道具栏（2026-12-03 礼物道具化）：收到的礼物是实物，按原价卖出变现 ──
  const [propsOpen, setPropsOpen] = useState(false)
  const [propsNote, setPropsNote] = useState("")
  const [selling, setSelling] = useState(false)
  /** 按档聚合未卖礼物数（道具栏列表用）。 */
  const inventory = useMemo(
    () =>
      GIFT_TIERS.map((item) => ({
        item,
        count: gifts?.filter((g) => g.amount === item.amount && !g.sold).length ?? 0,
      })),
    [gifts],
  )

  async function doSell(amount: number): Promise<void> {
    if (selling) return
    setSelling(true)
    setPropsNote("")
    const result = await sellGifts(amount)
    setSelling(false)
    if (!result.ok) {
      setPropsNote(t(language, "errFallback"))
      return
    }
    // 就地标已卖出 + 钱包余额同步（流水不伪造——服务端流水下次进页自然拉新）
    setGifts((prev) =>
      prev ? prev.map((g) => (g.amount === amount && !g.sold ? { ...g, sold: true } : g)) : prev,
    )
    setWallet((prev) => (prev ? { ...prev, balance: prev.balance + result.total } : prev))
    setPropsNote(t(language, "propsSoldNote", { count: String(result.sold), total: String(result.total) }))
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
  // 所在地（2026-12-03 用户修订）：放下方档案字段区（性别/年龄之后），
  // 不放头部 chips；名字旁国旗角标保留，这里给本地化国名文字
  if (merged.countryCode) {
    const ageIdx = rows.findIndex(([k]) => k === t(language, "ageLabel"))
    rows.splice(ageIdx >= 0 ? ageIdx + 1 : 0, 0, [
      t(language, "regionLabel"),
      regionName(language, merged.countryCode),
    ])
  }
  // 性别符号（2026-12-01 三修 SVG 化）：几何符号替代文字 ♂/♀，中线稳定；
  // gsym 仅用于「男/女才显示符号」的判定（other/private/未填显示文字）
  const gsym = genderSymbol(merged.gender)

  // hero 背景墙（2026-12-02）：优先用背景墙原图 heroImage（头像上传时一并
  // 保存的 1280px 高清版，小头像放大会锯齿）；没有退回头像、再退第一张照片；
  // 预设色块没有图，不铺
  const wallPhotos = photos ?? []
  const firstPhoto = wallPhotos.find((p): p is GlobalPhoto => p !== null) ?? null
  const heroImage =
    (global?.heroImage?.startsWith("data:image/") ? global.heroImage : null) ??
    (merged.avatar?.startsWith("data:image/") ? merged.avatar : null) ??
    firstPhoto?.image
  const photoCount = wallPhotos.filter((p) => p !== null).length
  // 照片墙标题（2026-12-01）：自己=我的照片；他人按性别 他的/她的照片
  const targetGender = global?.gender ?? member.gender
  const photosTitle = isSelf
    ? t(language, "photosMine")
    : targetGender === "female"
      ? t(language, "photosHers")
      : targetGender === "male"
        ? t(language, "photosHis")
        : t(language, "photosTheir")
  // 全屏查看器：已摆出照片的紧凑列表 + 当前打开的槽位下标（null = 关闭）
  const placedPhotos = wallPhotos.filter((p): p is GlobalPhoto => p !== null)
  const [viewerIndex, setViewerIndex] = useState<number | null>(null)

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

  const myId = getVisitorId()
  const milestones = stats ? deriveMilestones(stats) : []

  /** 内容滚到顶（2026-12-01）：切 tab 时调用——embedded 是 window 滚动，
   * overlay 是本组件根节点（fixed + overflow auto）滚动。 */
  const rootRef = useRef<HTMLDivElement>(null)
  function switchTab(next: ProfileTab): void {
    setTab(next)
    if (embedded) window.scrollTo({ top: 0 })
    else rootRef.current?.scrollTo({ top: 0 })
  }

  /** 钱包流水原因 → 本地化文案。 */
  function walletReasonLabel(reason: WalletReason): string {
    switch (reason) {
      case "checkin":
        return t(language, "walletCheckin")
      case "post_bonus":
        return t(language, "walletPostBonus")
      case "gift_send":
        return t(language, "walletGiftSend")
      case "gift_recv":
        return t(language, "walletGiftRecv")
      case "greet_send":
        return t(language, "walletGreetSend")
      case "room_create":
        return t(language, "walletRoomCreate")
      case "gift_sell":
        return t(language, "walletGiftSell")
    }
  }

  return (
    <div
      ref={rootRef}
      className={
        (embedded ? "profile-home profile-home--inline" : "profile-home") +
        (!hideHeader && heroImage ? " profile-home--hero" : "")
      }
      role={embedded ? undefined : "dialog"}
      aria-label={merged.displayName}
    >
      {/* 全屏背景墙（2026-12-01）：顶+左右到边、向下渐隐，不再挤在白卡内 */}
      {!hideHeader && heroImage && (
        <div className="profile-hero" aria-hidden="true">
          <img className="profile-hero-bg" src={heroImage} alt="" />
          <div className="profile-hero-tint" />
        </div>
      )}
      <div className={`profile-home-inner${embedded ? "" : " profile-home-inner--back"}`}>
        {/* 顶部返回（2026-12-01）：fixed 钉视口左上；箭头用 SVG（文字 ‹ 的
            字形留白偏移导致看着不在圆心） */}
        {!embedded && (
          <button type="button" className="profile-back" onClick={onBack} aria-label={t(language, "closeBtn")}>
            <svg
              viewBox="0 0 24 24"
              width="18"
              height="18"
              aria-hidden="true"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M14.5 5 7.5 12l7 7" />
            </svg>
          </button>
        )}
        {/* 头部排版（阶段 18）：左头像、右上方昵称+国旗、下方性别/语言徽章（收进白卡）；
            overlay 形态加 --dock：上滑接近顶部时吸顶铺白（2026-12-01） */}
        {!hideHeader && (
          <div className={"profile-head profile-head--split" + (embedded ? "" : " profile-head--dock")}>
            <div className="profile-avatar-wrap">
              <Avatar
                avatar={merged.avatar}
                seed={merged.userId}
                label={merged.displayName}
                size={88}
              />
              {/* 没设头像时（2026-12-03 移动端反馈）：自己主页头像下 1/3 浅色
                  遮罩写「上传头像」，点击进设置——很多人不知道头像是能设的。
                  判定看真图片（data:image/），预设色/空值/历史残留都算没设 */}
              {isSelf && !(merged.avatar && merged.avatar.startsWith("data:image/")) && (
                <button
                  type="button"
                  className="avatar-upload-hint"
                  onClick={onEditProfile}
                >
                  {t(language, "avatarHintUpload")}
                </button>
              )}
            </div>
            <div className="profile-head-info">
              <span className="profile-name profile-name-lg">
                {merged.displayName}
                {flag ? <span className="flag"> {flag}</span> : null}
              </span>
              <div className="profile-head-chips">
                {/* 官方 AI 管理员徽章（2026-12-01）：明确告知，不伪装真人 */}
                {global?.isAi && (
                  <span className="profile-chip profile-chip--ai">
                    {t(language, "aiBadge")}
                  </span>
                )}
                {gsym && (
                  <GenderSym
                    gender={merged.gender}
                    className="gender-sym profile-gender-plain"
                    size={16}
                  />
                )}
                {/* 语言徽章只给自己看（别人的聊天语言档案里没有，不编造） */}
                {isSelf && <span className="profile-chip profile-chip--lang">{selfLanguageName}</span>}
              </div>
            </div>
          </div>
        )}

        {/* 三 tab（阶段 23）：档案 / 动态(带数量) / 成就 */}
        <div className="profile-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "profile"}
            className={`profile-tab${tab === "profile" ? " profile-tab--on" : ""}`}
            onClick={() => switchTab("profile")}
          >
            {t(language, "profileTabProfile")}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "feed"}
            className={`profile-tab${tab === "feed" ? " profile-tab--on" : ""}`}
            onClick={() => switchTab("feed")}
          >
            {t(language, "profileTabFeed")}
            {posts !== null && posts.length > 0 && (
              <span className="profile-tab-count">{posts.length}</span>
            )}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "ach"}
            className={`profile-tab${tab === "ach" ? " profile-tab--on" : ""}`}
            onClick={() => switchTab("ach")}
          >
            {t(language, "profileTabAchievements")}
          </button>
        </div>

        {tab === "profile" && (
          <>
            {photoCount > 0 && (
              <div className="photo-wall">
                <h3>{photosTitle}</h3>
                <div className="photo-grid">
                  {placedPhotos.map((photo, index) => (
                    <button
                      type="button"
                      key={index}
                      className="photo-cell photo-cell--view"
                      onClick={() => setViewerIndex(index)}
                      title={photo.caption ?? photosTitle}
                    >
                      <img src={photo.image} alt={photo.caption ?? photosTitle} loading="lazy" />
                    </button>
                  ))}
                </div>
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
                    {/* 性别行 dd 用 flex 垂直居中；符号为 SVG，几何重心稳定（三修） */}
                    <dd className={gsym && k === t(language, "genderLabel") ? "profile-field-dd--gender" : undefined}>
                      {gsym && k === t(language, "genderLabel") ? (
                        <GenderSym gender={merged.gender} className="gender-sym" />
                      ) : (
                        v
                      )}
                    </dd>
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
          </>
        )}

        {tab === "feed" && (
          <div className="profile-feed">
            {posts === null ? (
              // 加载态（2026-12-03 反馈）：拉取期间不再整片空白，像坏了一样
              <p className="feed-empty">{t(language, "feedLoading")}</p>
            ) : posts.length === 0 ? (
              // 动态空态（2026-12-01）分自己/他人：自己鼓励发第一帖，他人提示无动态
              <p className="profile-empty">
                {t(language, isSelf ? "feedEmpty" : "feedEmptyOther")}
              </p>
            ) : (
              posts.map((post) => (
                <FeedCard
                  key={post.id}
                  post={post}
                  language={language}
                  isSelf={post.userId === myId}
                  onDelete={(postId) => void deleteMyPost(postId)}
                  onEdit={(p) => startPostEdit(p)}
                />
              ))
            )}
          </div>
        )}

        {tab === "ach" && (
          <div className="ach-section">
            {stats === null ? null : isSelf ? (
              <>
                {/* 打卡区：连续 + 累计，点击打开调用方的打卡弹层 */}
                {onOpenCheckin && (
                  <button
                    type="button"
                    className="me-card ach-checkin"
                    onClick={onOpenCheckin}
                  >
                    <span className="ach-checkin-cell">
                      <span className="ach-num">{stats.checkinStreak}</span>
                      <span className="ach-label">{t(language, "achStreakLabel")}</span>
                    </span>
                    <span className="ach-checkin-cell">
                      <span className="ach-num">{stats.checkinDays}</span>
                      <span className="ach-label">{t(language, "achDaysLabel")}</span>
                    </span>
                  </button>
                )}

                {/* 里程碑徽章（deriveMilestones 推导，诚实不造假） */}
                <h3 className="ach-heading">{t(language, "achMilestonesHeading")}</h3>
                {milestones.length === 0 ? (
                  <p className="ach-empty">{t(language, "achRewardsEmpty")}</p>
                ) : (
                  <div className="ach-milestones">
                    {milestones.map((id) => (
                      <span className="ach-badge" key={id}>
                        {t(language, `achMs${id}`)}
                      </span>
                    ))}
                  </div>
                )}

                {/* 计数卡：星币 / 粉丝 / 招呼 / 礼物 */}
                <div className="ach-grid">
                  <div className="me-card ach-cell">
                    <span className="ach-num">{stats.balance}</span>
                    <span className="ach-label">{t(language, "achStarsLabel")}</span>
                  </div>
                  <div className="me-card ach-cell">
                    <span className="ach-num">{stats.fans}</span>
                    <span className="ach-label">{t(language, "achFansLabel")}</span>
                  </div>
                  <div className="me-card ach-cell">
                    <span className="ach-num">{stats.greets}</span>
                    <span className="ach-label">{t(language, "achGreetsLabel")}</span>
                  </div>
                  <div className="me-card ach-cell">
                    <span className="ach-num">{stats.gifts}</span>
                    <span className="ach-label">{t(language, "achGiftsLabel")}</span>
                  </div>
                </div>

                {/* 奖励流水（星币收支，最近在前） */}
                <h3 className="ach-heading">{t(language, "achRewardsHeading")}</h3>
                {wallet === null ? null : wallet.history.length === 0 ? (
                  <p className="ach-empty">{t(language, "achRewardsEmpty")}</p>
                ) : (
                  <div className="ach-history">
                    {wallet.history.map((entry) => (
                      <div className="ach-history-row" key={`${entry.at}:${entry.reason}`}>
                        <span className="ach-history-reason">{walletReasonLabel(entry.reason)}</span>
                        <span
                          className={`ach-history-delta${entry.delta < 0 ? " ach-history-delta--neg" : ""}`}
                        >
                          {entry.delta > 0 ? "+" : ""}
                          {entry.delta} <StarSym />
                        </span>
                        <span className="ach-history-time">
                          {new Date(entry.at).toLocaleString(language, {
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

                {/* 收到的礼物（阶段 19B 段落移入成就 tab）；2026-12-03 起礼物是
                    实物道具——行内标已卖出，道具栏入口卖出变现 */}
                {gifts !== null && gifts.length > 0 && (
                  <>
                    <div className="ach-heading-row">
                      <h3 className="ach-heading">{t(language, "giftsHeading")}</h3>
                      {inventory.some(({ count }) => count > 0) && (
                        <button type="button" className="props-open-btn" onClick={() => { setPropsOpen(true); setPropsNote("") }}>
                          {t(language, "propsOpenBtn")}
                        </button>
                      )}
                    </div>
                    {gifts.map((gift) => {
                      const item = giftItemOf(language, gift.amount)
                      return (
                        <div className="gift-row" key={gift.id}>
                          <span className="gift-row-kind" aria-hidden="true">
                            {item ? item.sym : <StarSym />}
                          </span>
                          <span className="gift-row-text">
                            {item
                              ? goldStars(
                                  t(language, "giftFromItem", {
                                    name: gift.fromName,
                                    item: item.name,
                                    count: String(gift.amount),
                                  }),
                                )
                              : goldStars(t(language, "giftFrom", { name: gift.fromName, count: String(gift.amount) }))}
                            {gift.sold && <span className="gift-sold-tag">{t(language, "giftSoldTag")}</span>}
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
                      )
                    })}
                  </>
                )}
              </>
            ) : (
              // 他人形态：只显示公开数字（积分/粉丝/招呼/礼物），无打卡无里程碑无列表
              <div className="ach-grid">
                <div className="me-card ach-cell">
                  <span className="ach-num">{stats.balance}</span>
                  <span className="ach-label">{t(language, "achStarsLabel")}</span>
                </div>
                <div className="me-card ach-cell">
                  <span className="ach-num">{stats.fans}</span>
                  <span className="ach-label">{t(language, "achFansLabel")}</span>
                </div>
                <div className="me-card ach-cell">
                  <span className="ach-num">{stats.greets}</span>
                  <span className="ach-label">{t(language, "achGreetsLabel")}</span>
                </div>
                <div className="me-card ach-cell">
                  <span className="ach-num">{stats.gifts}</span>
                  <span className="ach-label">{t(language, "achGiftsLabel")}</span>
                </div>
              </div>
            )}
          </div>
        )}

        {/* 操作条（阶段 19B / 2026-12-01 固定底部）：非自己、真人目标时显示，
            与可滚动内容分层（fixed 浮条），送礼/打招呼弹层在浮条上方展开 */}
        {showActions && (
          <div className={embedded ? "profile-actions-wrap" : "profile-dock"}>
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
              {/* 邀请进房：只在房间语境出现（inviteSlug 由 Chat 传当前房间），
                  大厅/搭子页开的主页不显示（2026-12-02） */}
              {inviteSlug && (
                <button
                  type="button"
                  className="profile-action-btn"
                  disabled={busy}
                  onClick={() => void doInvite(inviteSlug)}
                >
                  {t(language, "actionInvite")}
                </button>
              )}
              <button
                type="button"
                className="profile-action-btn"
                onClick={() => {
                  setSheet(sheet === "gift" ? null : "gift")
                  setNote("")
                }}
              >
                {/* 礼物图标与「收到的礼物」列表同款（gift-row-kind 的 ✦） */}
                <span className="gift-row-kind" aria-hidden="true">
                  <StarSym />
                </span>
                {t(language, "actionGift")}
              </button>
            </div>
            {/* 三种弹层共用一个「弹层区」容器：点区外空白即关（2026-12-02） */}
            <div ref={sheetRef}>
            {sheet === "gift" && (
          <div className="gift-sheet">
            <h4>{t(language, "giftTitle")}</h4>
            <p className="gift-sheet-balance">
              {goldStars(t(language, "giftBalance", { count: balance === null ? "…" : String(balance) }))}
            </p>
            <div className="gift-sheet-options">
              {GIFT_TIERS.map((item) => (
                <button
                  key={item.amount}
                  type="button"
                  className="gift-sheet-btn"
                  disabled={busy || (balance !== null && balance < item.amount)}
                  onClick={() => void doGift(item.amount)}
                >
                  <span className="gift-sheet-item" aria-hidden="true">
                    {item.sym}
                  </span>
                  <span className="gift-sheet-name">{t(language, item.key)}</span>
                  <span className="gift-sheet-price">
                    {item.amount} <StarSym />
                  </span>
                </button>
              ))}
            </div>
            {note && <p className="profile-action-note">{goldStars(note)}</p>}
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
            <p className="greet-sheet-hint">{goldStars(t(language, "greetHint", { count: String(GREET_COST) }))}</p>
            <button
              type="button"
              className="greet-sheet-btn"
              disabled={busy || greetText.trim().length === 0}
              onClick={() => void doGreet()}
            >
              {goldStars(t(language, "greetSendBtn", { count: String(GREET_COST) }))}
            </button>
            {note && <p className="profile-action-note">{goldStars(note)}</p>}
          </div>
        )}
        </div>
          </div>
        )}

        {!embedded && isSelf && (
          <div className="form-actions profile-home-actions">
            <button type="button" className="link" onClick={onEditProfile}>
              {t(language, "editProfile")}
            </button>
          </div>
        )}
      </div>

      {/* 全屏照片查看器（阶段 24；2026-12-02 抽成 PhotoViewer 共享组件）：
          照片墙与帖子配图打开的是同一个大图页 */}
      {viewerIndex !== null && (
        <PhotoViewer
          items={placedPhotos.map((p) => ({ image: p.image, ...(p.caption ? { caption: p.caption } : {}) }))}
          index={viewerIndex}
          language={language}
          onClose={() => setViewerIndex(null)}
          onIndex={setViewerIndex}
        />
      )}

      {/* 道具栏弹层（2026-12-03 礼物道具化）：按档列出未卖礼物，原价卖出变现 */}
      {propsOpen && (
        <div
          className="overlay"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPropsOpen(false)
          }}
        >
          <div className="me-list-panel" role="dialog" aria-label={t(language, "propsTitle")}>
            <div className="panel-top">
              <button
                type="button"
                className="panel-close"
                onClick={() => setPropsOpen(false)}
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
              {propsNote && <p className="profile-action-note props-note">{goldStars(propsNote)}</p>}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
