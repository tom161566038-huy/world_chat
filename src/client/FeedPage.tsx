/**
 * 动态 tab（阶段 19B；2026-12-01 发布迁出）：帖子流列表 + 右上角笔形入口
 * 进专门发布页 /compose。发帖规则不变（≤280 字，每日限 5、前 3 帖有奖，
 * 判定全在服务端）；自己发的帖可删；点作者开主页。
 * 纯时间序无推荐算法，不造假用户。
 */
import { useCallback, useEffect, useState } from "react"
import type { FeedPost } from "../shared/types"
import type { LanguageCode, Profile } from "../shared/types"
import { deletePost, fetchFeed, getVisitorId } from "./api"
import FeedCard from "./FeedCard"
import { hasCompletedProfile } from "./profile"
import { navigate } from "./router"
import { t } from "./i18n"

interface FeedPageProps {
  profile: Profile
  /** 点作者开对方主页（App 层的 overlay，displayName 用帖子快照兜底）。 */
  onOpenProfile: (member: { userId: string; displayName: string; countryCode?: string }) => void
}

export default function FeedPage({ profile, onOpenProfile }: FeedPageProps) {
  const lang: LanguageCode = profile.language
  const myId = getVisitorId()
  /** 未完善资料的游客：只读动态，不显示发布入口（阶段 22）。 */
  const canPost = hasCompletedProfile(profile)
  const [posts, setPosts] = useState<FeedPost[] | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)

  const load = useCallback(async () => {
    setLoadFailed(false)
    // 带上观察者身份与语言：服务端按 language 翻译帖子正文（translatedText）
    const result = await fetchFeed(myId, lang)
    if (result) setPosts(result.posts)
    else setLoadFailed(true)
  }, [myId, lang])

  useEffect(() => {
    void load()
  }, [load])

  return (
    <main className="setup">
      <div className="page-top page-top--center feed-top">
        <h1>{t(lang, "tabFeed")}</h1>
        {/* 发布入口（2026-12-01）：右上角笔形圆钮，进专门发布页 */}
        {canPost && (
          <button
            type="button"
            className="feed-pen-btn"
            aria-label={t(lang, "feedSubmitBtn")}
            title={t(lang, "feedSubmitBtn")}
            onClick={() => navigate("/compose")}
          >
            {/* 实心笔（与底栏动态 tab 同款形状，稍小） */}
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="currentColor">
              <path d="M3.4 20.6 4.6 16 15.8 4.8l3.4 3.4L8 19.4zM17 3.6l1.4-1.4c.7-.7 1.9-.7 2.6 0l.8.8c.7.7.7 1.9 0 2.6L20.4 7z" />
            </svg>
          </button>
        )}
      </div>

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
            <FeedCard
              key={post.id}
              post={post}
              language={lang}
              isSelf={post.userId === myId}
              onDelete={(postId) => {
                void (async () => {
                  const result = await deletePost(postId)
                  if (result.ok) await load()
                })()
              }}
              onOpenProfile={(p) =>
                onOpenProfile({
                  userId: p.userId,
                  displayName: p.name,
                  ...(p.countryCode ? { countryCode: p.countryCode } : {}),
                })
              }
            />
          ))
        )}
      </div>
    </main>
  )
}
