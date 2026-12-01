/**
 * 性别符号 SVG（2026-12-01 三修）：文字 ♂/♀ 各平台字形重心不一，竖排中线
 * 总是对不齐；改用几何 SVG（圆+箭头 / 圆+十字），视觉居中可控。颜色走
 * currentColor，沿用 .gender-sym--male（蓝）/ --female（粉）配色类。
 * 非男/女（含未填、保密）返回 null，由调用方决定是否展示文字值。
 */
export default function GenderSym({
  gender,
  className,
  size = 14,
}: {
  gender?: string
  className?: string
  size?: number
}) {
  if (gender !== "male" && gender !== "female") return null
  const cls = className ? `${className} gender-sym--${gender}` : `gender-sym gender-sym--${gender}`
  if (gender === "male") {
    return (
      <svg
        className={cls}
        viewBox="0 0 24 24"
        width={size}
        height={size}
        aria-hidden="true"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.6"
      >
        <circle cx="9.6" cy="14.4" r="6" />
        <path d="M13.8 10.2 20 4" strokeLinecap="round" />
        <path d="M15.4 4H20v4.6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    )
  }
  return (
    <svg
      className={cls}
      viewBox="0 0 24 24"
      width={size}
      height={size}
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.6"
    >
      <circle cx="12" cy="14.4" r="6" />
      <path d="M12 8.4V3.4" strokeLinecap="round" />
      <path d="M8.6 5.6h6.8" strokeLinecap="round" />
    </svg>
  )
}
