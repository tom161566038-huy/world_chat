/**
 * 深色主题切换按钮（阶段 17）：月亮/太阳图标，挂聊天与大厅顶栏。
 * 状态存在 documentElement.dataset.theme（theme.ts 管理），组件只读它。
 */
import { useState } from "react"
import type { LanguageCode } from "../shared/types"
import { t } from "./i18n"
import { currentTheme, toggleTheme, type ThemeChoice } from "./theme"

export default function ThemeToggle({ language }: { language: LanguageCode }) {
  const [theme, setTheme] = useState<ThemeChoice>(() => currentTheme())
  return (
    <button
      type="button"
      className="toggle invite theme-toggle"
      aria-label={t(language, "themeToggle")}
      title={t(language, "themeToggle")}
      onClick={() => setTheme(toggleTheme())}
    >
      {theme === "dark" ? "☀️" : "🌙"}
    </button>
  )
}
