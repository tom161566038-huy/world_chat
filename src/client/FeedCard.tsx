/**
 * 动态帖子行（阶段 23 从 FeedPage 抽出）：动态 tab 与个人主页动态段
 * 共用。isSelf 时显示删除按钮——只该在个人主页的动态段出现（2026-12-02
 * 产品拍板：广场保持干净的浏览流，管理自己内容回「我的」页做）；
 * onOpenProfile 时作者名可点开主页。
 * 2026-12-02：配图改统一方图——最多露 3 张，超过时第 3 格变「更多」，
 * 打开本帖图片二级页（网格全展示），点任意格进共享 PhotoViewer 大图页；
 * 附带房间改房间卡缩小版（品牌冷渐变白字，点进房/过期 toast）。
 * 2026-12-02：isSelf 时删除左侧加笔形编辑钮（同样只在个人主页动态段出现），
 * onEdit 由调用方传（进 ComposePage 编辑态，更新原帖）。
 */
import { useState } from "react"
import { createPortal } from "react-dom"
import type { FeedPost } from "../shared/types"
import type { LanguageCode } from "../shared/types"
import Avatar from "./Avatar"
import GenderSym from "./GenderSym"
import PhotoViewer from "./PhotoViewer"
import { flagEmoji } from "./profile"
import { navigate } from "./router"
import { t } from "./i18n"

export default function FeedCard({
  post,
  language,
  isSelf = false,
  onDelete,
  onEdit,
  onOpenProfile,
}: {
  post: FeedPost
  language: LanguageCode
  /** 是自己发的帖：显示删除按钮（删除动作由调用方执行；只用于个人主页动态段）。 */
  isSelf?: boolean
  onDelete?: (postId: string) => void
  /** 是自己发的帖：显示笔形编辑钮（进入发布页编辑态，更新原帖）。 */
  onEdit?: (post: FeedPost) => void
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
  // 配图（2026-12-02）：大图页下标 + 图片列表二级页开合
  const [viewerIndex, setViewerIndex] = useState<number | null>(null)
  const [imgListOpen, setImgListOpen] = useState(false)
  // 上传头像不进帖子快照（脱敏），有标记就走懒加载图片路由（与搭子页同一套）
  const photoUrl = post.hasAvatar ? `/api/user/${post.userId}/avatar` : ""
  const postImages = post.images ?? []
  const gridImages = postImages.slice(0, 3)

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
        {isSelf && onEdit && (
          <button
            type="button"
            className="link feed-card-edit"
            aria-label={t(language, "feedEditBtn")}
            title={t(language, "feedEditBtn")}
            onClick={() => onEdit(post)}
          >
            {/* 实心笔（与动态 tab 发布钮同款形状，小号） */}
            <svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true" fill="currentColor">
              <path d="M3.4 20.6 4.6 16 15.8 4.8l3.4 3.4L8 19.4zM17 3.6l1.4-1.4c.7-.7 1.9-.7 2.6 0l.8.8c.7.7.7 1.9 0 2.6L20.4 7z" />
            </svg>
          </button>
        )}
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
      {/* 配图（2026-12-02 重做）：统一方块，最多露 3 张——超过时第 3 格盖
          「更多」，点它进本帖图片二级页；其余格直接进大图页 */}
      {postImages.length > 0 && (
        <div className="feed-card-imgs">
          {gridImages.map((img, index) => {
            const isMore = index === 2 && postImages.length > 3
            return (
              <button
                type="button"
                className="feed-card-img-cell"
                key={`${index}:${img.slice(-16)}`}
                onClick={() => (isMore ? setImgListOpen(true) : setViewerIndex(index))}
              >
                <img src={img} alt="" loading="lazy" />
                {isMore && (
                  <span className="feed-card-img-more">{t(language, "feedImagesMore")}</span>
                )}
              </button>
            )
          })}
        </div>
      )}
      {/* 附带的房间（2026-12-02 改缩小版房卡）：品牌冷渐变白字一行卡，
          点房间条直接进房（过期弹 toast 不进）；点作者头像/名字才是主页 */}
      {post.room ? (
        <button type="button" className="feed-card-room" onClick={openRoom}>
          <span className="feed-card-room-icon" aria-hidden="true">
            🏠
          </span>
          <span className="feed-card-room-title">{post.room.title}</span>
          <span className="feed-card-room-chevron" aria-hidden="true">
            ›
          </span>
        </button>
      ) : null}
      {roomToast && (
        <span className="greet-toast" role="status">
          {t(language, "feedRoomExpired")}
        </span>
      )}

      {/* 本帖图片二级页（2026-12-02）：顶部标题 + 左返回 + 全量方图网格；
          点任意格进共享大图页（PhotoViewer z-index 更高自然盖在上面） */}
      {imgListOpen &&
        createPortal(
          <div className="feed-img-page" role="dialog" aria-label={t(language, "feedImagesTitle")}>
            <div className="feed-img-page-top">
              <button
                type="button"
                className="feed-img-page-back"
                onClick={() => {
                  setImgListOpen(false)
                  setViewerIndex(null)
                }}
                aria-label={t(language, "closeBtn")}
              >
                ‹
              </button>
              <h2>{t(language, "feedImagesTitle")}</h2>
            </div>
            <div className="feed-img-page-grid">
              {postImages.map((img, index) => (
                <button
                  type="button"
                  className="feed-img-page-cell"
                  key={`${index}:${img.slice(-16)}`}
                  onClick={() => setViewerIndex(index)}
                >
                  <img src={img} alt="" loading="lazy" />
                </button>
              ))}
            </div>
          </div>,
          document.body,
        )}
      {viewerIndex !== null && (
        <PhotoViewer
          items={postImages.map((image) => ({ image }))}
          index={viewerIndex}
          language={language}
          onClose={() => setViewerIndex(null)}
          onIndex={setViewerIndex}
        />
      )}
    </article>
  )
}
