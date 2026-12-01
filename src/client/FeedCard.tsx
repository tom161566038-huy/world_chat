/**
 * 动态帖子行（阶段 23 从 FeedPage 抽出）：动态 tab 与个人主页动态段
 * 共用。isSelf 时显示删除按钮；onOpenProfile 时作者名可点开主页。
 */
import type { FeedPost } from "../shared/types"
import type { LanguageCode } from "../shared/types"
import Avatar from "./Avatar"
import { flagEmoji } from "./profile"
import { t } from "./i18n"

export default function FeedCard({
  post,
  language,
  isSelf = false,
  onDelete,
  onOpenProfile,
}: {
  post: FeedPost
  language: LanguageCode
  /** 是自己发的帖：显示删除按钮（删除动作由调用方执行）。 */
  isSelf?: boolean
  onDelete?: (postId: string) => void
  /** 作者名可点开主页（动态 tab 用；主页内嵌动态段可不传）。 */
  onOpenProfile?: (post: FeedPost) => void
}) {
  const time = new Date(post.at).toLocaleString(language, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  })
  const flag = flagEmoji(post.countryCode)
  return (
    <article className="feed-card" key={post.id}>
      <div className="feed-card-head">
        {/* 圆形头像（2026-12-01）：左下角国旗角标；点头像也开主页 */}
        <span className="feed-card-avatar">
          <Avatar
            avatar={post.avatar}
            seed={post.userId}
            label={post.name}
            size={40}
            onClick={onOpenProfile ? () => onOpenProfile(post) : undefined}
          />
          {flag ? (
            <span className="feed-card-flag" aria-hidden="true">
              {flag}
            </span>
          ) : null}
        </span>
        {onOpenProfile ? (
          <button
            type="button"
            className="link feed-card-author"
            onClick={() => onOpenProfile(post)}
          >
            {post.name}
          </button>
        ) : (
          <span className="feed-card-author">{post.name}</span>
        )}
        {flag ? <span className="flag">{flag}</span> : null}
        <span className="feed-card-time">{time}</span>
        {isSelf && onDelete && (
          <button
            type="button"
            className="link feed-card-delete"
            onClick={() => onDelete(post.id)}
          >
            {t(language, "feedDeleteBtn")}
          </button>
        )}
      </div>
      <p className="feed-card-text">{post.text}</p>
      {/* 配图（2026-12-01 发布页）：一行最多 3 张的方图网格 */}
      {post.images && post.images.length > 0 && (
        <div className={`feed-card-imgs feed-card-imgs--${Math.min(post.images.length, 3)}`}>
          {post.images.map((img, index) => (
            <img key={index} src={img} alt="" loading="lazy" />
          ))}
        </div>
      )}
    </article>
  )
}
