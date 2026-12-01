/**
 * 动态 tab（阶段 19B）：纯文字帖子流。发帖 ≤280 字，服务端每日限 5 帖、
 * 前 3 帖各奖 +2✦（奖励判定全在服务端，前端只显示结果 toast）；正文过
 * findSpam 被拒给 filtered 文案；自己发的帖可删；点作者开主页。
 * 纯时间序无推荐算法，不造假用户。
 */
import { useCallback, useEffect, useState } from "react"
import type { FeedPost } from "../shared/types"
import type { LanguageCode, Profile } from "../shared/types"
import { createPost, deletePost, fetchFeed, getVisitorId } from "./api"
import { displayNameOf, flagEmoji, hasCompletedProfile } from "./profile"
import { navigate, tabPath } from "./router"
import { t } from "./i18n"

interface FeedPageProps {
  profile: Profile
  /** 点作者开对方主页（App 层的 overlay，displayName 用帖子快照兜底）。 */
  onOpenProfile: (member: { userId: string; displayName: string; countryCode?: string }) => void
}

const TEXT_MAX = 280

function postTime(language: LanguageCode, at: number): string {
  return new Date(at).toLocaleString(language, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  })
}

export default function FeedPage({ profile, onOpenProfile }: FeedPageProps) {
  const lang: LanguageCode = profile.language
  const myId = getVisitorId()
  /** 未完善资料的游客：只读动态，隐藏发帖框（阶段 22）。 */
  const canPost = hasCompletedProfile(profile)
  const [posts, setPosts] = useState<FeedPost[] | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)
  const [text, setText] = useState("")
  const [busy, setBusy] = useState(false)
  /** 操作结果提示（奖励/失败文案），几秒后自动消失。 */
  const [note, setNote] = useState("")

  const load = useCallback(async () => {
    setLoadFailed(false)
    const result = await fetchFeed()
    if (result) setPosts(result.posts)
    else setLoadFailed(true)
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    if (!note) return
    const timer = setTimeout(() => setNote(""), 4000)
    return () => clearTimeout(timer)
  }, [note])

  async function submit(): Promise<void> {
    if (!canPost) return
    const body = text.trim()
    if (!body || busy) return
    setBusy(true)
    const result = await createPost(body, {
      name: displayNameOf(profile),
      ...(profile.countryCode ? { countryCode: profile.countryCode } : {}),
      ...(profile.avatar && !profile.avatar.startsWith("data:image/") ? { avatar: profile.avatar } : {}),
    })
    setBusy(false)
    if (result.ok) {
      setText("")
      setNote(result.rewarded ? t(lang, "feedPostReward") : t(lang, "feedPosted"))
      await load()
    } else {
      setNote(
        result.code === "filtered"
          ? t(lang, "errFiltered")
          : result.code === "daily_limit"
            ? t(lang, "errDailyLimit")
            : result.code === "rate_limited"
              ? t(lang, "errRateLimited")
              : t(lang, "errFallback"),
      )
    }
  }

  return (
    <main className="setup">
      <div className="page-top page-top--center">
        <h1>{t(lang, "tabFeed")}</h1>
      </div>
      {canPost ? (
        <div className="feed-composer">
          <textarea
            className="feed-composer-input"
            value={text}
            maxLength={TEXT_MAX}
            placeholder={t(lang, "feedComposerPlaceholder")}
            onChange={(e) => setText(e.target.value)}
          />
          <div className="feed-composer-foot">
            <span className="feed-composer-count">
              {[...text].length}/{TEXT_MAX}
            </span>
            <button
              type="button"
              className="feed-composer-submit"
              disabled={busy || text.trim().length === 0}
              onClick={() => void submit()}
            >
              {t(lang, "feedSubmitBtn")}
            </button>
          </div>
          {note && <p className="feed-note">{note}</p>}
        </div>
      ) : (
        <p className="feed-guest-hint">
          {t(lang, "feedNeedProfile")}{" "}
          <button type="button" className="link" onClick={() => navigate(tabPath("me"))}>
            {t(lang, "editProfile")}
          </button>
        </p>
      )}

      {loadFailed && (
        <p className="load-error">
          {t(lang, "feedLoadFailed")}{" "}
          <button type="button" className="link" onClick={() => void load()}>
            {t(lang, "retryBtn")}
          </button>
        </p>
      )}

      <div className="feed-list">
        {posts === null ? null : posts.length === 0 ? (
          <p className="feed-empty">{t(lang, "feedEmpty")}</p>
        ) : (
          posts.map((post) => (
            <article className="feed-card" key={post.id}>
              <div className="feed-card-head">
                <button
                  type="button"
                  className="link feed-card-author"
                  onClick={() =>
                    onOpenProfile({
                      userId: post.userId,
                      displayName: post.name,
                      ...(post.countryCode ? { countryCode: post.countryCode } : {}),
                    })
                  }
                >
                  {post.name}
                </button>
                {flagEmoji(post.countryCode) ? (
                  <span className="flag">{flagEmoji(post.countryCode)}</span>
                ) : null}
                <span className="feed-card-time">{postTime(lang, post.at)}</span>
                {post.userId === myId && (
                  <button
                    type="button"
                    className="link feed-card-delete"
                    onClick={async () => {
                      const result = await deletePost(post.id)
                      if (result.ok) await load()
                    }}
                  >
                    {t(lang, "feedDeleteBtn")}
                  </button>
                )}
              </div>
              <p className="feed-card-text">{post.text}</p>
            </article>
          ))
        )}
      </div>
    </main>
  )
}
