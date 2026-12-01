/**
 * 全局收件箱（阶段 18）：任意页面右上角的信封按钮 + 未读角标，点开是
 * 两段式面板——上半是真实事件通知（主页访客 / 匿名心动 / 配对成功，目录
 * DO 滚动保留 50 条），下半是「私聊」段落（我参与的心动私聊房，进入即
 * 跳房间）。30 秒轮询维持角标新鲜；聊天页收到 visit/liked_you/match 推送
 * 时由父组件递增 ping 触发即时刷新。打开面板即把已读水位推到当前时刻。
 */
import { useCallback, useEffect, useRef, useState } from "react"
import type { InboxEntry } from "../shared/types"
import type { LanguageCode } from "../shared/types"
import { fetchInbox, getVisitorId, markInboxRead, respondGreet } from "./api"
import { flagEmoji } from "./profile"
import { t } from "./i18n"

const POLL_MS = 30_000

/**
 * 收件箱铃铛按钮（2026-12-01 改版）：未读数 > 0 时右侧显示 (xx)；
 * 轮询发现新增时再短暂显示 +xx（红色）——打开面板已读后归零重来。
 */
function EnvelopeButton({
  language,
  unread,
  onOpen,
}: {
  language: LanguageCode
  unread: number
  onOpen: () => void
}) {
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
    <button className="inbox-btn toggle invite" onClick={onOpen} aria-label={t(language, "inboxTitle")}>
      🔔
      {unread > 0 && <span className="inbox-count">({unread > 99 ? "99+" : unread})</span>}
      {flash > 0 && <span className="inbox-new">+{flash > 99 ? "99" : flash}</span>}
    </button>
  )
}

/** 通知类型符号：配对 ♥ / 匿名心动 💐 / 访客 👀 / 礼物 ✦ / 打招呼 ♡。 */
function entryIcon(kind: InboxEntry["kind"]): string {
  if (kind === "match") return "♥"
  if (kind === "liked_you") return "💐"
  if (kind === "gift") return "✦"
  if (kind === "greet") return "♡"
  return "👀"
}

/** 收件箱条目的一句话文案（阶段 25 起导出：顶部走马灯 PushTicker 复用）。 */
export function entryText(language: LanguageCode, entry: InboxEntry): string {
  if (entry.kind === "visit") return t(language, "inboxVisit", { name: entry.name })
  // 2026-12-01 起心动实名；历史匿名条目（无名字）仍走旧文案
  if (entry.kind === "liked_you") {
    return entry.name
      ? t(language, "inboxLikedYouNamed", { name: entry.name })
      : t(language, "inboxLikedYou")
  }
  if (entry.kind === "gift") {
    return t(language, "inboxGift", { name: entry.name, count: String(entry.amount ?? 0) })
  }
  if (entry.kind === "greet") return t(language, "inboxGreet", { name: entry.name })
  return t(language, "inboxMatch", { name: entry.matchWithName || entry.name })
}

export default function InboxPanel({
  language,
  onEnterRoom,
  ping = 0,
}: {
  language: LanguageCode
  /** 进入心动私聊房（父组件负责关闭面板 / 导航）。 */
  onEnterRoom: (slug: string) => void
  /** 外部事件信号：值变化即重拉（聊天页收到推送时 +1）。 */
  ping?: number
}) {
  const [open, setOpen] = useState(false)
  const [unread, setUnread] = useState(0)
  const [entries, setEntries] = useState<InboxEntry[] | null>(null)
  const [conversations, setConversations] = useState<
    Array<{ slug: string; withName: string; createdAt: number }>
  >([])
  /** 回应打招呼失败的提示（成功直接进私聊房）。 */
  const [respondError, setRespondError] = useState("")

  const refresh = useCallback(async () => {
    const data = await fetchInbox(getVisitorId())
    if (data) {
      setUnread(data.unread)
      setEntries(data.entries)
      setConversations(data.conversations)
    }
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

  async function openPanel() {
    setOpen(true)
    // 打开即已读：角标清零（水位在服务端，刷新后 unread=0）
    setUnread(0)
    await markInboxRead(getVisitorId())
    await refresh()
  }

  return (
    <>
      <EnvelopeButton language={language} unread={unread} onOpen={() => void openPanel()} />
      {open && (
        <div
          className="overlay"
          onClick={(e) => {
            if (e.target === e.currentTarget) setOpen(false)
          }}
        >
          <div className="inbox-panel" role="dialog" aria-label={t(language, "inboxTitle")}>
            {/* 弹层统一顶栏（2026-12-01）：左关闭 + 居中标题 */}
            <div className="panel-top">
              <button
                type="button"
                className="panel-close"
                onClick={() => setOpen(false)}
                aria-label={t(language, "closeBtn")}
              >
                ×
              </button>
              <h2>{t(language, "inboxTitle")}</h2>
              <span className="panel-spacer" aria-hidden="true" />
            </div>
            <div className="inbox-section">
              {entries === null ? null : entries.length === 0 ? (
                <p className="inbox-empty">{t(language, "inboxEmpty")}</p>
              ) : (
                entries.map((entry) => (
                  <div className={`inbox-row${entry.kind === "greet" ? " inbox-row--greet" : ""}`} key={entry.id}>
                    <span className="inbox-kind" aria-hidden="true">
                      {entryIcon(entry.kind)}
                    </span>
                    <div className="inbox-main">
                      <span className="inbox-text">{entryText(language, entry)}</span>
                      {/* 打招呼附话引文（阶段 19B）：pending 可回应，回应后静默文案 */}
                      {entry.kind === "greet" && entry.greetText && (
                        <span className="inbox-quote">「{entry.greetText}」</span>
                      )}
                      {entry.kind === "greet" && entry.answered && (
                        <span className="inbox-quote inbox-quote--done">{t(language, "greetAnsweredText")}</span>
                      )}
                    </div>
                    {entry.countryCode && flagEmoji(entry.countryCode) ? (
                      <span className="flag">{flagEmoji(entry.countryCode)}</span>
                    ) : null}
                    <span className="inbox-time">
                      {new Date(entry.at).toLocaleString(language, {
                        month: "short",
                        day: "numeric",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </span>
                    {entry.kind === "greet" && !entry.answered && entry.greetId && (
                      <button
                        type="button"
                        className="inbox-respond"
                        onClick={async () => {
                          const result = await respondGreet(entry.greetId ?? "")
                          if (result.ok) {
                            setOpen(false)
                            onEnterRoom(result.slug)
                          } else {
                            setRespondError(
                              result.code === "insufficient_balance"
                                ? t(language, "errInsufficientBalance")
                                : result.code === "greet_answered"
                                  ? t(language, "errGreetAnswered")
                                  : t(language, "errFallback"),
                            )
                            await refresh()
                          }
                        }}
                      >
                        {t(language, "respondGreetBtn")}
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
            {respondError && (
              <p className="inbox-error" role="alert">
                {respondError}{" "}
                <button
                  type="button"
                  className="link"
                  onClick={() => {
                    setRespondError("")
                    void refresh()
                  }}
                >
                  {t(language, "retryBtn")}
                </button>
              </p>
            )}
            {conversations.length > 0 && (
              <div className="inbox-section inbox-section--chats">
                <h3>{t(language, "inboxChats")}</h3>
                {conversations.map((conversation) => (
                  <div className="inbox-row inbox-row--chat" key={conversation.slug}>
                    <span className="inbox-kind" aria-hidden="true">
                      ♥
                    </span>
                    <span className="inbox-text">{t(language, "inboxChatWith", { name: conversation.withName })}</span>
                    <button
                      type="button"
                      className="inbox-enter"
                      onClick={() => {
                        setOpen(false)
                        onEnterRoom(conversation.slug)
                      }}
                    >
                      {t(language, "enterMatchRoom")}
                    </button>
                  </div>
                ))}
              </div>
            )}
            <div className="form-actions">
              <button type="button" className="link" onClick={() => setOpen(false)}>
                {t(language, "closeBtn")}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
