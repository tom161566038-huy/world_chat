/**
 * 动态帖子行（阶段 23 从 FeedPage 抽出）：动态 tab 与个人主页动态段
 * 共用。isSelf 时显示删除按钮；onOpenProfile 时作者名可点开主页。
 * 2026-12-01：正文按观察者语言显示（服务端 translatedText），带「查看原文」
 * 切换（聊天同款底线）；头部名字右侧改性别符号（国旗已在头像左下角角标）。
 */
import { useState } from "react"
import type { FeedPost } from "../shared/types"
import type { LanguageCode } from "../shared/types"
import Avatar from "./Avatar"
import GenderSym from "./GenderSym"
import { flagEmoji } from "./profile"
import { navigate } from "./router"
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
  const [showOriginal, setShowOriginal] = useState(false)
  /** 房间已过期提示（2026-12-01）：点帖子房间条时按快照 closesAt 判断。 */
  const [roomToast, setRoomToast] = useState(false)
  // 上传头像不进帖子快照（脱敏），有标记就走懒加载图片路由（与搭子页同一套）
  const photoUrl = post.hasAvatar ? `/api/user/${post.userId}/avatar` : ""

  function openRoom(): void {
    const room = post.room
    if (!room) return
    if (Date.now() >= room.closesAt) {
      // 过期房间：toast 说明，不导航
      setRoomToast(true)
      window.setTimeout(() => setRoomToast(false), 3000)
      return
    }
    navigate(`/r/${encodeURIComponent(room.slug)}`)
  }
  return (
    <article className="feed-card" key={post.id}>
      <div className="feed-card-head">
        {/* 圆形头像（2026-12-01）：左下角国旗角标；点头像也开主页。
            有上传头像（hasAvatar）时显示真头像图片，否则首字母色块 */}
        <span className="feed-card-avatar">
          {photoUrl ? (
            <img
              className="avatar avatar-img feed-card-avatar-img"
              style={{ width: 40, height: 40 }}
              src={photoUrl}
              loading="lazy"
              alt={post.name}
              onClick={onOpenProfile ? () => onOpenProfile(post) : undefined}
            />
          ) : (
            <Avatar
              avatar={post.avatar}
              seed={post.userId}
              label={post.name}
              size={40}
              onClick={onOpenProfile ? () => onOpenProfile(post) : undefined}
            />
          )}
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
        {/* 名字右侧改性别符号（2026-12-01）：国旗已在头像左下角角标，不重复 */}
        <GenderSym gender={post.gender} className="gender-sym feed-card-gender" size={14} />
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
      {/* 正文按观察者语言显示（2026-12-01）：有译文展示译文 + 查看原文切换 */}
      <p className="feed-card-text">
        {post.translatedText && !showOriginal ? post.translatedText : post.text}
      </p>
      {post.translatedText && (
        <button
          type="button"
          className="toggle"
          onClick={() => setShowOriginal((v) => !v)}
        >
          {showOriginal ? t(language, "hideOriginal") : t(language, "showOriginal")}
        </button>
      )}
      {/* 配图（2026-12-01 发布页）：一行最多 3 张的方图网格 */}
      {post.images && post.images.length > 0 && (
        <div className={`feed-card-imgs feed-card-imgs--${Math.min(post.images.length, 3)}`}>
          {post.images.map((img, index) => (
            <img key={index} src={img} alt="" loading="lazy" />
          ))}
        </div>
      )}
      {/* 附带的房间（2026-12-01）：点房间条直接进房（过期弹 toast 不进）；
          点作者头像/名字才是主页 */}
      {post.room ? (
        <button type="button" className="feed-card-room" onClick={openRoom}>
          <span aria-hidden="true">🏠</span>
          <span className="feed-card-room-title">{post.room.title}</span>
        </button>
      ) : null}
      {roomToast && (
        <span className="greet-toast" role="status">
          {t(language, "feedRoomExpired")}
        </span>
      )}
    </article>
  )
}
