/**
 * 收件箱铃铛（阶段 18 引入，2026-12-01 改版为纯入口）：未读角标轮询 +
 * 点击跳全屏消息页（/inbox 路由，MessagesPage）。原弹层面板已迁到
 * MessagesPage——铃铛不再弹框。30 秒轮询维持角标新鲜；聊天页收到
 * visit/liked_you/match 推送时由父组件递增 ping 触发即时刷新。
 */
import { useCallback, useEffect, useRef, useState } from "react"
import type { ReactNode } from "react"
import type { InboxEntry } from "../shared/types"
import type { LanguageCode } from "../shared/types"
import { fetchInbox, getVisitorId } from "./api"
import { navigate } from "./router"
import { goldStars } from "./star"
import { t } from "./i18n"

const POLL_MS = 30_000

/**
 * 铃铛按钮：未读数 > 0 时右侧显示 (xx)；轮询发现新增时再短暂显示 +xx
 * （红色）——进消息页已读后归零重来。
 */
function EnvelopeButton({ language, unread }: { language: LanguageCode; unread: number }) {
  const [flash, setFlash] = useState(0)
  const prev = useRef(unread)
  useEffect(() => {
    const before = prev.current
    prev.current = unread
    if (unread <= before) return
    setFlash(unread - before)
    const timer = setTimeout(() => setFlash(0), 6000)
    return () => clearTimeout(timer)
  }, [unread])
  return (
    <button
      className="inbox-btn toggle invite"
      onClick={() => navigate("/inbox")}
      aria-label={t(language, "inboxTitle")}
    >
      🔔
      {unread > 0 && <span className="inbox-count">({unread > 99 ? "99+" : unread})</span>}
      {flash > 0 && <span className="inbox-new">+{flash > 99 ? "99" : flash}</span>}
    </button>
  )
}

/** 通知类型符号：配对 ♥ / 心动 💐 / 访客 👀 / 礼物 ✦ / 打招呼 ♡ / 邀请 🏠 / 关房 ⏳。 */
export function entryIcon(kind: InboxEntry["kind"]): string {
  if (kind === "match") return "♥"
  if (kind === "liked_you") return "💐"
  if (kind === "gift") return "✦"
  if (kind === "greet") return "♡"
  if (kind === "invite") return "🏠"
  if (kind === "closing") return "⏳"
  return "👀"
}

/** 收件箱条目的一句话文案（顶部走马灯 PushTicker 与消息页共用）；
 * 礼物条目内嵌金额 ✦，返回 ReactNode 让星光走金色。 */
export function entryText(language: LanguageCode, entry: InboxEntry): ReactNode {
  if (entry.kind === "visit") return t(language, "inboxVisit", { name: entry.name })
  // 2026-12-01 起心动实名；历史匿名条目（无名字）仍走旧文案
  if (entry.kind === "liked_you") {
    return entry.name
      ? t(language, "inboxLikedYouNamed", { name: entry.name })
      : t(language, "inboxLikedYou")
  }
  if (entry.kind === "gift") {
    return goldStars(t(language, "inboxGift", { name: entry.name, count: String(entry.amount ?? 0) }))
  }
  if (entry.kind === "greet") return t(language, "inboxGreet", { name: entry.name })
  // 2026-12-01 新增：邀请进房 / 自己的房间即将关闭
  if (entry.kind === "invite") return t(language, "inboxInvite", { name: entry.name })
  if (entry.kind === "closing") return t(language, "inboxClosing", { room: entry.name })
  return t(language, "inboxMatch", { name: entry.matchWithName || entry.name })
}

export default function InboxPanel({
  language,
  ping = 0,
}: {
  language: LanguageCode
  /** 外部事件信号：值变化即重拉（聊天页收到推送时 +1）。 */
  ping?: number
}) {
  const [unread, setUnread] = useState(0)
  const refresh = useCallback(async () => {
    const data = await fetchInbox(getVisitorId())
    if (data) setUnread(data.unread)
  }, [])

  useEffect(() => {
    void refresh()
    const timer = setInterval(() => void refresh(), POLL_MS)
    return () => clearInterval(timer)
  }, [refresh])

  // 聊天页的 WS 推送（访客/心动/配对）触发即时刷新，不等下一轮轮询
  useEffect(() => {
    if (ping > 0) void refresh()
  }, [ping, refresh])

  return <EnvelopeButton language={language} unread={unread} />
}
