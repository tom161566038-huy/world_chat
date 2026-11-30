/**
 * 夜聊深色主题（阶段 17）：CSS 变量层实现——`:root[data-theme="dark"]`
 * 覆盖设计令牌，界面结构零改动。
 *
 * 首次访问跟随系统（prefers-color-scheme）；手动切换后写 localStorage
 * 固定为所选主题。ThemeToggle 按钮挂在聊天与大厅顶栏。
 */
const THEME_KEY = "worldchat:theme"

export type ThemeChoice = "light" | "dark"

function apply(theme: ThemeChoice): void {
  document.documentElement.dataset.theme = theme
}

/** 应用启动时调用一次：本地选择优先，否则跟随系统。 */
export function initTheme(): void {
  let saved: string | null = null
  try {
    saved = localStorage.getItem(THEME_KEY)
  } catch {
    saved = null
  }
  if (saved === "dark" || saved === "light") {
    apply(saved)
    return
  }
  if (window.matchMedia?.("(prefers-color-scheme: dark)").matches) apply("dark")
}

/** 当前生效的主题（供按钮渲染图标）。 */
export function currentTheme(): ThemeChoice {
  return document.documentElement.dataset.theme === "dark" ? "dark" : "light"
}

/** 切换明暗并持久化；返回切换后的主题。 */
export function toggleTheme(): ThemeChoice {
  const next: ThemeChoice = currentTheme() === "dark" ? "light" : "dark"
  apply(next)
  try {
    localStorage.setItem(THEME_KEY, next)
  } catch {
    // 存不进去也不影响本次会话
  }
  return next
}
