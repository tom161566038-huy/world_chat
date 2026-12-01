/**
 * 星币符号统一渲染（2026-12-01）：✦ 全站金色（.star-gold），带金额时
 * 数字在前、✦ 在后。两个入口：
 * - <StarSym />：独立星光符号（余额徽章、礼物按钮图标等 JSX 字面量处）
 * - goldStars(text)：i18n 插值串用——按 ✦ 切段，星光包成金色 span，
 *   其余文字原样（五种语言的文案都内嵌 ✦，不用逐语言改格式串）
 */
import type { ReactNode } from "react"

export function StarSym(): ReactNode {
  return <span className="star-gold">✦</span>
}

export function goldStars(text: string): ReactNode {
  if (!text.includes("✦")) return text
  return text.split("✦").map((part, i, all) => (
    <span key={i}>
      {part}
      {i < all.length - 1 ? <span className="star-gold">✦</span> : null}
    </span>
  ))
}
