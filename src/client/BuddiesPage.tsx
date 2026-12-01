/**
 * 搭子 tab（阶段 19B）：关注体系两段列表——我关注的人 + 关注我的人。
 * 单向关注无需同意；名字/国旗为关注当时的快照（事后改昵称不改旧记录）；
 * 点行开对方主页；「我关注的人」段可即时取关。数据 GET /api/buddies
 * 按需拉取，失败给重试文案，不造假用户。
 */
import { useCallback, useEffect, useState } from "react"
import type { FollowEntry } from "../shared/types"
import type { LanguageCode, Profile } from "../shared/types"
import { fetchBuddies, getVisitorId, unfollowUser } from "./api"
import Avatar from "./Avatar"
import { flagEmoji } from "./profile"
import { t } from "./i18n"

interface BuddiesPageProps {
  profile: Profile
  /** 点行开对方主页（App 层的 overlay，displayName 用列表快照兜底）。 */
  onOpenProfile: (member: { userId: string; displayName: string; countryCode?: string }) => void
}

function timeLabel(language: LanguageCode, at: number): string {
  return new Date(at).toLocaleString(language, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  })
}

function BuddyRow({
  language,
  entry,
  showUnfollow,
  onUnfollowed,
  onOpenProfile,
}: {
  language: LanguageCode
  entry: FollowEntry
  showUnfollow: boolean
  onUnfollowed: (userId: string) => void
  onOpenProfile: BuddiesPageProps["onOpenProfile"]
}) {
  const [busy, setBusy] = useState(false)
  const flag = flagEmoji(entry.countryCode)
  return (
    <div className="buddies-row">
      <button
        type="button"
        className="buddies-main"
        onClick={() =>
          onOpenProfile({
            userId: entry.userId,
            displayName: entry.name,
            ...(entry.countryCode ? { countryCode: entry.countryCode } : {}),
          })
        }
      >
        <Avatar seed={entry.userId} label={entry.name} size={32} />
        <span className="buddies-name">{entry.name}</span>
        {flag ? <span className="flag">{flag}</span> : null}
        <span className="buddies-time">{timeLabel(language, entry.at)}</span>
      </button>
      {showUnfollow && (
        <button
          type="button"
          className="buddies-unfollow"
          disabled={busy}
          onClick={async () => {
            setBusy(true)
            const result = await unfollowUser(entry.userId)
            setBusy(false)
            if (result.ok) onUnfollowed(entry.userId)
          }}
        >
          {t(language, "unfollowBtn")}
        </button>
      )}
    </div>
  )
}

export default function BuddiesPage({ profile, onOpenProfile }: BuddiesPageProps) {
  const lang: LanguageCode = profile.language
  /** null = 还没拉到（含失败），拉到后一定有数组（可能为空）。 */
  const [data, setData] = useState<{ following: FollowEntry[]; fans: FollowEntry[] } | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)

  const load = useCallback(async () => {
    setLoadFailed(false)
    const result = await fetchBuddies(getVisitorId())
    if (result) setData(result)
    else setLoadFailed(true)
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  return (
    <main className="setup">
      <div className="page-top page-top--center">
        <h1>{t(lang, "tabBuddies")}</h1>
      </div>
      {loadFailed && (
        <p className="load-error">
          {t(lang, "buddiesLoadFailed")}{" "}
          <button type="button" className="link" onClick={() => void load()}>
            {t(lang, "retryBtn")}
          </button>
        </p>
      )}
      <section className="buddies-section">
        <h2>{t(lang, "buddiesFollowingLabel")}</h2>
        {data === null ? null : data.following.length === 0 ? (
          <p className="buddies-empty">{t(lang, "buddiesEmptyFollowing")}</p>
        ) : (
          data.following.map((entry) => (
            <BuddyRow
              key={entry.userId}
              language={lang}
              entry={entry}
              showUnfollow
              onUnfollowed={(userId) =>
                setData((prev) =>
                  prev ? { ...prev, following: prev.following.filter((e) => e.userId !== userId) } : prev,
                )
              }
              onOpenProfile={onOpenProfile}
            />
          ))
        )}
      </section>
      <section className="buddies-section">
        <h2>{t(lang, "buddiesFansLabel")}</h2>
        {data === null ? null : data.fans.length === 0 ? (
          <p className="buddies-empty">{t(lang, "buddiesEmptyFans")}</p>
        ) : (
          data.fans.map((entry) => (
            <BuddyRow
              key={entry.userId}
              language={lang}
              entry={entry}
              showUnfollow={false}
              onUnfollowed={() => {}}
              onOpenProfile={onOpenProfile}
            />
          ))
        )}
      </section>
    </main>
  )
}
