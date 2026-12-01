/**
 * 安装到主屏幕入口（PWA）：
 * - 已在独立窗口（display-mode: standalone / iOS navigator.standalone）：不渲染
 * - 能收到 beforeinstallprompt（Android/桌面 Chrome 等）：一键安装按钮
 * - 文案统一（2026-12-01）：一律用 splash 引导那句「浏览器菜单 → 添加到主屏幕」
 * 关闭状态存独立 key（worldchat:installHintDismissed），克制不打扰。
 * beforeinstallprompt 由 installPrompt.ts 尽早捕获，避免挂载前丢失。
 */
import { useEffect, useState } from "react"
import type { LanguageCode } from "../shared/types"
import { t } from "./i18n"
import {
  clearInstallPrompt,
  getInstallPrompt,
  subscribeInstallPrompt,
  wasAppInstalled,
  type InstallPromptEvent,
} from "./installPrompt"

const DISMISS_KEY = "worldchat:installHintDismissed"

function isStandalone(): boolean {
  const nav = navigator as Navigator & { standalone?: boolean }
  return window.matchMedia("(display-mode: standalone)").matches || nav.standalone === true
}

export default function InstallHint({ language }: { language: LanguageCode }) {
  const [standalone] = useState(isStandalone)
  const [dismissed, setDismissed] = useState(() => localStorage.getItem(DISMISS_KEY) === "1")
  const [installed, setInstalled] = useState(wasAppInstalled)
  const [promptEvent, setPromptEvent] = useState<InstallPromptEvent | null>(getInstallPrompt)

  useEffect(() => subscribeInstallPrompt(() => {
    setPromptEvent(getInstallPrompt())
    if (wasAppInstalled()) setInstalled(true)
  }), [])

  if (standalone || installed || dismissed) return null

  function dismiss() {
    try {
      localStorage.setItem(DISMISS_KEY, "1")
    } catch {
      // 存不了就算了，本次会话内也不再显示
    }
    setDismissed(true)
  }

  async function install() {
    if (!promptEvent) return
    await promptEvent.prompt()
    const choice = await promptEvent.userChoice.catch(() => null)
    // 每个事件只能 prompt 一次；装好了整条隐藏，拒绝了收起按钮留文字指引
    if (choice?.outcome === "accepted") setInstalled(true)
    clearInstallPrompt()
  }

  // 文案统一（2026-12-01）：一律按 splash 引导的「浏览器菜单 → 添加到主屏幕」
  // 一句；Android 能一键装时按钮仍在，装完整条隐藏。
  const text = t(language, "installMenuHint")

  return (
    <aside className="install-hint">
      <p>{text}</p>
      {promptEvent && (
        <button type="button" className="install-btn" onClick={install}>
          {t(language, "installBtn")}
        </button>
      )}
      <button
        type="button"
        className="install-close"
        aria-label={t(language, "closeBtn")}
        onClick={dismiss}
      >
        ×
      </button>
    </aside>
  )
}
