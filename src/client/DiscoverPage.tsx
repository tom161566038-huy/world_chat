/**
 * 搭子 tab（阶段 25）：全站用户列表——顶部筛选项（性别/国家/年龄）+
 * 精确搜索框（昵称全等或 visitorId 全等），下方用户列表。
 * 列表行：左圆形大头像（左下角国旗角标）、昵称 + 性别符号（♂蓝/♀粉，
 * other/private/缺省不显示）、两行截断的简介，右侧「打招呼」按钮点按
 * 直接发送（花 5✦ 默认问候语，不弹输入框），行内其余部位点开对方主页
 * （App 层 profileTarget overlay）。
 * 骨架与 BuddiesPage 同构（顶部标题 + 筛选区 + 用户列表）——将来
 * 关注/粉丝页按同一模板复用，按页面控制控件可见性。
 */
import { useCallback, useEffect, useMemo, useState } from "react"
import type { DiscoverUser, LanguageCode, Profile } from "../shared/types"
import { fetchDiscover, getVisitorId, sendGreet } from "./api"
import Avatar from "./Avatar"
import InboxPanel from "./InboxPanel"
import { COUNTRY_CODES, displayNameOf, flagEmoji, regionName } from "./profile"
import { t } from "./i18n"

interface DiscoverPageProps {
  profile: Profile
  /** 点行开对方主页（App 层的 overlay，displayName 用列表快照兜底）。 */
  onOpenProfile: (member: { userId: string; displayName: string; countryCode?: string }) => void
  /** 收件箱铃铛里「进入私聊房」的跳转（App 层路由，与首页进房同一路径）。 */
  onEnterRoom: (slug: string) => void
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

function DiscoverRow({
  language,
  user,
  greeted,
  busy,
  onGreet,
  onOpenProfile,
}: {
  language: LanguageCode
  user: DiscoverUser
  greeted: boolean
  busy: boolean
  onGreet: (user: DiscoverUser) => void
  onOpenProfile: DiscoverPageProps["onOpenProfile"]
}) {
  const flag = flagEmoji(user.countryCode)
  const genderSym = user.gender === "male" ? "♂" : user.gender === "female" ? "♀" : ""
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
            <span>{user.name}</span>
            {genderSym ? (
              <span className={`gender-sym gender-sym--${user.gender}`}>{genderSym}</span>
            ) : null}
          </span>
          {user.bio ? <span className="discover-bio">{user.bio}</span> : null}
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

export default function DiscoverPage({ profile, onOpenProfile, onEnterRoom }: DiscoverPageProps) {
  const lang: LanguageCode = profile.language
  const myId = getVisitorId()
  /** null = 还没拉到（含失败），拉到后一定有数组（可能为空）。 */
  const [users, setUsers] = useState<DiscoverUser[] | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)
  const [gender, setGender] = useState<"" | "male" | "female" | "unknown">("")
  const [country, setCountry] = useState("")
  const [ageRange, setAgeRange] = useState<"" | AgeRange | "unknown">("")
  const [search, setSearch] = useState("")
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
    const result = await fetchDiscover()
    if (result) setUsers(result)
    else setLoadFailed(true)
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const filtered = useMemo(() => {
    if (!users) return []
    const query = search.trim()
    return users.filter((user) => {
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
      return (
        user.userId !== myId &&
        genderHit &&
        countryHit &&
        ageHit &&
        (!query || user.name === query || user.userId === query)
      )
    })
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
        <select
          value={country}
          onChange={(e) => setCountry(e.target.value)}
          aria-label={t(lang, "filterCountry")}
        >
          <option value="">
            {t(lang, "filterCountry")}：{t(lang, "filterAll")}
          </option>
          <option value="unknown">{t(lang, "filterUnknown")}</option>
          {COUNTRY_CODES.map((code) => (
            <option key={code} value={code}>
              {regionName(lang, code)}
            </option>
          ))}
        </select>
        <select
          value={ageRange}
          onChange={(e) => setAgeRange(e.target.value as "" | AgeRange | "unknown")}
          aria-label={t(lang, "filterAge")}
        >
          <option value="">
            {t(lang, "filterAge")}：{t(lang, "filterAll")}
          </option>
          <option value="unknown">{t(lang, "filterUnknown")}</option>
          {AGE_RANGES.map((range) => (
            <option key={range} value={range}>
              {t(lang, `ageRange${range}`)}
            </option>
          ))}
        </select>
        <input
          className="discover-search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={t(lang, "searchPlaceholder")}
          maxLength={64}
        />
      </div>
      {/* 提示行（2026-12-01）：左「打招呼花5✦」· 右收件箱铃铛（从首页移来，带未读数） */}
      <div className="discover-hint-row">
        <p className="discover-hint">{t(lang, "discoverGreetHint")}</p>
        <InboxPanel language={lang} onEnterRoom={onEnterRoom} />
      </div>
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
          greeted={greeted.has(user.userId)}
          busy={busyId === user.userId}
          onGreet={(target) => void greet(target)}
          onOpenProfile={onOpenProfile}
        />
      ))}
      {toast && (
        <div className="greet-toast" role="status">
          {toast}
        </div>
      )}
    </main>
  )
}
