/**
 * 搭子 tab（阶段 25，2026-12-01 修订）：全站用户列表——筛选行只留性别
 * 下拉（拉长完整显示），右侧筛选图标按钮打开弹层（国家地区 + 年龄，
 * 各占一整行）；搜索改模糊匹配：昵称子串命中（中英文通用）、词首命中
 * 排前、visitorId 命中兜底，命中字母高亮。列表行：左圆形大头像（左下
 * 角国旗角标）、昵称 + 性别符号（♂蓝/♀粉，垂直居中）、两行截断的简介，
 * 右侧「打招呼」按钮点按直接发送（花 5✦ 默认问候语），行内其余部位点开
 * 对方主页（App 层 profileTarget overlay）。
 * 骨架与 BuddiesPage 同构（顶部标题 + 筛选区 + 用户列表）——将来
 * 关注/粉丝页按同一模板复用，按页面控制控件可见性。
 */
import { useCallback, useEffect, useMemo, useState } from "react"
import type { ReactNode } from "react"
import type { DiscoverUser, LanguageCode, Profile } from "../shared/types"
import { fetchDiscover, getVisitorId, sendGreet } from "./api"
import Avatar from "./Avatar"
import GenderSym from "./GenderSym"
import { COUNTRY_CODES, displayNameOf, flagEmoji, regionName } from "./profile"
import { goldStars } from "./star"
import { t } from "./i18n"

interface DiscoverPageProps {
  profile: Profile
  /** 点行开对方主页（App 层的 overlay，displayName 用列表快照兜底）。 */
  onOpenProfile: (member: { userId: string; displayName: string; countryCode?: string }) => void
}

/** 年龄段筛选：value 与 i18n 键一一对应（"" = 不限）。 */
const AGE_RANGES = ["1317", "1824", "2534", "3549", "50p"] as const
type AgeRange = (typeof AGE_RANGES)[number]

function inAgeRange(age: number | undefined, range: AgeRange): boolean {
  if (typeof age !== "number") return false
  if (range === "1317") return age >= 13 && age <= 17
  if (range === "1824") return age >= 18 && age <= 24
  if (range === "2534") return age >= 25 && age <= 34
  if (range === "3549") return age >= 35 && age <= 49
  return age >= 50
}

/**
 * 模糊匹配打分（2026-12-01）：null = 不命中。词首/开头命中 > 中段子串 >
 * visitorId；中文同字即命中（startsWith/includes 对 CJK 天然可用）。
 */
function matchScore(user: DiscoverUser, query: string): number | null {
  const q = query.toLowerCase()
  if (!q) return 0
  const n = user.name.toLowerCase()
  if (n.startsWith(q)) return 4
  if (n.split(/\s+/).some((word) => word.startsWith(q))) return 3
  if (n.includes(q)) return 2
  const uid = user.userId.toLowerCase()
  return uid.startsWith(q) ? 1 : uid.includes(q) ? 0 : null
}

/** 名字里把命中子串描成特殊颜色（大小写不敏感，逐段重排）。 */
function HighlightedName({ name, query }: { name: string; query: string }) {
  if (!query) return <>{name}</>
  const lower = name.toLowerCase()
  const q = query.toLowerCase()
  const parts: ReactNode[] = []
  let from = 0
  let key = 0
  for (;;) {
    const idx = lower.indexOf(q, from)
    if (idx === -1) {
      parts.push(name.slice(from))
      break
    }
    if (idx > from) parts.push(name.slice(from, idx))
    parts.push(
      <span key={key} className="discover-hit">
        {name.slice(idx, idx + q.length)}
      </span>,
    )
    key += 1
    from = idx + q.length
  }
  return <>{parts}</>
}

function DiscoverRow({
  language,
  user,
  query,
  greeted,
  busy,
  onGreet,
  onOpenProfile,
}: {
  language: LanguageCode
  user: DiscoverUser
  /** 当前搜索词（命中子串高亮用）。 */
  query: string
  greeted: boolean
  busy: boolean
  onGreet: (user: DiscoverUser) => void
  onOpenProfile: DiscoverPageProps["onOpenProfile"]
}) {
  const flag = flagEmoji(user.countryCode)
  // 简介查看原文切换（2026-12-01）：有译文才有这个开关
  const [showBioOriginal, setShowBioOriginal] = useState(false)
  // 上传头像不进列表 JSON（脱敏），按行懒加载图片路由；预设色仍直接带在列表里
  const photoUrl = user.hasAvatar ? `/api/user/${user.userId}/avatar` : ""
  return (
    <div className="discover-row">
      <button
        type="button"
        className={`discover-main${photoUrl ? " discover-main--photo" : ""}`}
        onClick={() =>
          onOpenProfile({
            userId: user.userId,
            displayName: user.name,
            ...(user.countryCode ? { countryCode: user.countryCode } : {}),
          })
        }
      >
        {photoUrl ? (
          <>
            <span className="discover-bg" style={{ backgroundImage: `url(${photoUrl})` }} aria-hidden="true" />
            <span className="discover-bg-tint" aria-hidden="true" />
          </>
        ) : null}
        <span className="discover-ava">
          {photoUrl ? (
            <img
              className="avatar avatar-img"
              style={{ width: 56, height: 56, fontSize: 25 }}
              src={photoUrl}
              loading="lazy"
              alt={user.name}
            />
          ) : (
            <Avatar avatar={user.avatar} seed={user.userId} label={user.name} size={56} />
          )}
          {flag ? (
            <span className="discover-flag" aria-hidden="true">
              {flag}
            </span>
          ) : null}
        </span>
        <span className="discover-info">
          <span className="discover-name">
            <span>
              <HighlightedName name={user.name} query={query} />
            </span>
            {/* 性别用 SVG 符号（2026-12-01）：文字 ♂/♀ 字形重心不稳，总对不齐 */}
            <GenderSym gender={user.gender} size={13} />
          </span>
          {user.bio ? (
            <>
              <span className="discover-bio">
                {user.translatedBio && !showBioOriginal ? user.translatedBio : user.bio}
              </span>
              {user.translatedBio ? (
                // 查看原文（2026-12-01）：行主体是开主页的按钮，用 span+stopPropagation
                // 做成内联小开关，点击只切原文/译文，不触发进主页
                <span
                  className="discover-bio-toggle"
                  role="button"
                  tabIndex={0}
                  onClick={(e) => {
                    e.stopPropagation()
                    setShowBioOriginal((v) => !v)
                  }}
                >
                  {showBioOriginal ? t(language, "hideOriginal") : t(language, "showOriginal")}
                </span>
              ) : null}
            </>
          ) : null}
        </span>
      </button>
      <button
        type="button"
        className="discover-greet"
        disabled={greeted || busy}
        title={t(language, "actionGreet")}
        aria-label={t(language, "actionGreet")}
        onClick={() => onGreet(user)}
      >
        👋
      </button>
    </div>
  )
}

export default function DiscoverPage({ profile, onOpenProfile }: DiscoverPageProps) {
  const lang: LanguageCode = profile.language
  const myId = getVisitorId()
  /** null = 还没拉到（含失败），拉到后一定有数组（可能为空）。 */
  const [users, setUsers] = useState<DiscoverUser[] | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)
  const [gender, setGender] = useState<"" | "male" | "female" | "unknown">("")
  const [country, setCountry] = useState("")
  const [ageRange, setAgeRange] = useState<"" | AgeRange | "unknown">("")
  const [search, setSearch] = useState("")
  /** 国家/年龄筛选弹层（性别留在筛选行，长文本下拉收进弹层）。 */
  const [filterOpen, setFilterOpen] = useState(false)
  /** 已打过招呼的 userId（本地记忆，成功后按钮置灰）。 */
  const [greeted, setGreeted] = useState<Set<string>>(new Set())
  /** 结果 toast（2026-12-01）：成功/重复/失败都顶部轻提示，不再挤行内。 */
  const [toast, setToast] = useState("")
  const [busyId, setBusyId] = useState("")

  // toast 3 秒自动消失；连续操作时重置计时
  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => setToast(""), 3000)
    return () => clearTimeout(timer)
  }, [toast])

  const load = useCallback(async () => {
    setLoadFailed(false)
    // 带观察者语言：服务端翻译简介（translatedBio），名字保持原名
    const result = await fetchDiscover(lang)
    if (result) setUsers(result)
    else setLoadFailed(true)
  }, [lang])

  useEffect(() => {
    void load()
  }, [load])

  const filtered = useMemo(() => {
    if (!users) return []
    const query = search.trim()
    const scored = users
      .filter((user) => {
        // 「未知」选项：性别 other/private/缺省、国家缺省、年龄缺省各算未知
        const genderHit =
          gender === ""
            ? true
            : gender === "unknown"
              ? user.gender !== "male" && user.gender !== "female"
              : user.gender === gender
        const countryHit =
          country === "" ? true : country === "unknown" ? !user.countryCode : user.countryCode === country
        const ageHit =
          ageRange === ""
            ? true
            : ageRange === "unknown"
              ? typeof user.age !== "number"
              : inAgeRange(user.age, ageRange)
        return user.userId !== myId && genderHit && countryHit && ageHit
      })
      .map((user) => ({ user, score: matchScore(user, query) }))
      .filter((entry) => entry.score !== null)
    // 匹配度高的排前；同分保持原序（updatedAt 降序，JS sort 稳定）
    if (query) scored.sort((a, b) => (b.score ?? 0) - (a.score ?? 0))
    return scored.map((entry) => entry.user)
  }, [users, myId, gender, country, ageRange, search])

  async function greet(user: DiscoverUser): Promise<void> {
    if (busyId) return
    setBusyId(user.userId)
    const result = await sendGreet(user.userId, t(lang, "greetDefaultText"), {
      name: displayNameOf(profile),
      ...(profile.countryCode ? { countryCode: profile.countryCode } : {}),
    })
    setBusyId("")
    if (result.ok) {
      setGreeted((prev) => new Set(prev).add(user.userId))
      setToast(t(lang, "greetSent"))
    } else {
      setToast(
        result.code === "greet_duplicated"
          ? t(lang, "greetDupToast")
          : result.code === "insufficient_balance"
            ? t(lang, "errInsufficientBalance")
            : result.code === "filtered"
              ? t(lang, "errFiltered")
              : t(lang, "errFallback"),
      )
    }
  }

  return (
    <main className="setup">
      <div className="page-top page-top--center">
        <h1>{t(lang, "discoverTitle")}</h1>
      </div>
      {/* 筛选行（2026-12-01）：只留性别下拉拉满整行，右侧筛选按钮开弹层 */}
      <div className="discover-filters">
        <select
          value={gender}
          onChange={(e) => setGender(e.target.value as "" | "male" | "female" | "unknown")}
          aria-label={t(lang, "filterGender")}
        >
          <option value="">
            {t(lang, "filterGender")}：{t(lang, "filterAll")}
          </option>
          <option value="male">{t(lang, "genderMale")}</option>
          <option value="female">{t(lang, "genderFemale")}</option>
          <option value="unknown">{t(lang, "filterUnknown")}</option>
        </select>
        <button
          type="button"
          className={`discover-filter-btn${country || ageRange ? " discover-filter-btn--on" : ""}`}
          aria-label={t(lang, "filterTitle")}
          title={t(lang, "filterTitle")}
          onClick={() => setFilterOpen(true)}
        >
          {/* 调频滑杆（sliders）图标：三条横线各带一个旋钮 */}
          <svg viewBox="0 0 20 20" width="17" height="17" aria-hidden="true">
            <line x1="3" y1="5" x2="17" y2="5" />
            <circle cx="13" cy="5" r="2.4" className="discover-filter-knob" />
            <line x1="3" y1="10" x2="17" y2="10" />
            <circle cx="7" cy="10" r="2.4" className="discover-filter-knob" />
            <line x1="3" y1="15" x2="17" y2="15" />
            <circle cx="11" cy="15" r="2.4" className="discover-filter-knob" />
          </svg>
        </button>
        <input
          className="discover-search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={t(lang, "searchPlaceholder")}
          maxLength={64}
        />
      </div>

      {/* 国家/年龄筛选弹层（2026-12-01）：标准弹层顶栏，两下拉各占一整行 */}
      {filterOpen && (
        <div
          className="overlay"
          onClick={(e) => {
            if (e.target === e.currentTarget) setFilterOpen(false)
          }}
        >
          <div className="discover-filter-panel" role="dialog" aria-label={t(lang, "filterTitle")}>
            <div className="panel-top">
              <button
                type="button"
                className="panel-close"
                onClick={() => setFilterOpen(false)}
                aria-label={t(lang, "closeBtn")}
              >
                ×
              </button>
              <h2>{t(lang, "filterTitle")}</h2>
              <span className="panel-spacer" aria-hidden="true" />
            </div>
            <label className="filter-field">
              <span>{t(lang, "filterCountry")}</span>
              <select value={country} onChange={(e) => setCountry(e.target.value)}>
                <option value="">
                  {t(lang, "filterAll")}
                </option>
                <option value="unknown">{t(lang, "filterUnknown")}</option>
                {COUNTRY_CODES.map((code) => (
                  <option key={code} value={code}>
                    {regionName(lang, code)}
                  </option>
                ))}
              </select>
            </label>
            <label className="filter-field">
              <span>{t(lang, "filterAge")}</span>
              <select
                value={ageRange}
                onChange={(e) => setAgeRange(e.target.value as "" | AgeRange | "unknown")}
              >
                <option value="">
                  {t(lang, "filterAll")}
                </option>
                <option value="unknown">{t(lang, "filterUnknown")}</option>
                {AGE_RANGES.map((range) => (
                  <option key={range} value={range}>
                    {t(lang, `ageRange${range}`)}
                  </option>
                ))}
              </select>
            </label>
            <div className="filter-panel-actions">
              <button
                type="button"
                className="link"
                onClick={() => {
                  setCountry("")
                  setAgeRange("")
                }}
              >
                {t(lang, "filterReset")}
              </button>
              <button type="button" onClick={() => setFilterOpen(false)}>
                {t(lang, "filterDone")}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* 提示行：打招呼花5✦（铃铛 2026-12-01 移回首页问候行与我的页顶栏） */}
      <p className="discover-hint">{goldStars(t(lang, "discoverGreetHint"))}</p>
      {loadFailed && (
        <p className="load-error">
          {t(lang, "discoverLoadFailed")}{" "}
          <button type="button" className="link" onClick={() => void load()}>
            {t(lang, "retryBtn")}
          </button>
        </p>
      )}
      {users !== null && filtered.length === 0 ? (
        <p className="buddies-empty">{t(lang, "discoverEmpty")}</p>
      ) : null}
      {filtered.map((user) => (
        <DiscoverRow
          key={user.userId}
          language={lang}
          user={user}
          query={search.trim()}
          greeted={greeted.has(user.userId)}
          busy={busyId === user.userId}
          onGreet={(target) => void greet(target)}
          onOpenProfile={onOpenProfile}
        />
      ))}
      {toast && (
        <div className="greet-toast" role="status">
          {goldStars(toast)}
        </div>
      )}
    </main>
  )
}
