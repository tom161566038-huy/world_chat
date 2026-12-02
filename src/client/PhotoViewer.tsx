/**
 * 全屏图片查看器（2026-12-02 从 ProfileHome 抽出）：照片墙与帖子配图共用
 * 的唯一大图页——左上角返回、左右切换、底部一行描述。portal 挂 body：
 * 内嵌容器常带 backdrop-filter，会把 fixed 锁在卡片里，portal 后才是
 * 真正的全屏二级页面。
 */
import { createPortal } from "react-dom"
import type { LanguageCode } from "../shared/types"
import { t } from "./i18n"

export interface ViewerImage {
  image: string
  caption?: string
}

export default function PhotoViewer({
  items,
  index,
  language,
  onClose,
  onIndex,
}: {
  items: ViewerImage[]
  /** 当前打开的下标（调用方持有状态）。 */
  index: number
  language: LanguageCode
  onClose: () => void
  /** 左右切换回调（调用方写回下标）。 */
  onIndex: (next: number) => void
}) {
  const current = items[index]
  if (!current) return null
  return createPortal(
    <div className="photo-viewer" role="dialog" aria-label={t(language, "photoWallLabel")}>
      <button type="button" className="photo-viewer-back" onClick={onClose} aria-label={t(language, "closeBtn")}>
        ‹
      </button>
      <img className="photo-viewer-img" src={current.image} alt="" />
      {items.length > 1 && (
        <>
          <button
            type="button"
            className="photo-viewer-nav photo-viewer-nav--prev"
            onClick={() => onIndex((index + items.length - 1) % items.length)}
            aria-label={t(language, "photoPrev")}
          >
            ‹
          </button>
          <button
            type="button"
            className="photo-viewer-nav photo-viewer-nav--next"
            onClick={() => onIndex((index + 1) % items.length)}
            aria-label={t(language, "photoNext")}
          >
            ›
          </button>
        </>
      )}
      <div className="photo-viewer-caption">{current.caption ?? ""}</div>
    </div>,
    document.body,
  )
}
