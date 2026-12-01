/**
 * 全屏消息页（2026-12-01，/inbox 路由）：铃铛点击直接进来（不再弹框）。
 * 头部共用二级页规格——中间标题、左侧返回、右侧占位（暂无用藏为空）。
 * 下方消息按类型点击触发不同操作：
 * - 打招呼/心动/访客/礼物 → 打开对方主页（App 层 profileTarget overlay）
 * - 配对私聊 / 邀请进房 / 房间即将关闭 → 直接进入房间
 * 进入页面即把已读水位推到当前时刻；30 秒轮询保持新鲜。
 */
import { useCallback, useEffect, useState } from "react"
import type { InboxEntry } from "../shared/types"
import type { LanguageCode } from "../shared/types"
import { fetchInbox, getVisitorId, markInboxRead } from "./api"
import { entryIcon, entryText } from "./InboxPanel"
import { flagEmoji } from "./profile"
import { navigate } from "./router"
import { t } from "./i18n"

const POLL_MS = 30_000

/** 行是否可点（有目标动作才渲染成按钮）。 */
function rowAction(
  entry: InboxEntry,
): "profile" | "room" | null {
  if (entry.kind === "invite" || entry.kind === "closing") {
    return entry.slug ? "room" : null
  }
  if (entry.kind === "match") return entry.matchSlug ? "room" : "profile"
  // 打招呼/心动/礼物带发起者 id → 对方主页；历史匿名心动无 id 不可点
  return entry.fromId ? "profile" : null
}

export default function MessagesPage({
  language,
  onOpenProfile,
  onEnterRoom,
}: {
  language: LanguageCode
  onOpenProfile: (member: { userId: string; displayName: string; countryCode?: string }) => void
  onEnterRoom: (slug: string) => void
}) {
  const [entries, setEntries] = useState<InboxEntry[] | null>(null)
  const [conversations, setConversations] = useState<
    Array<{ slug: string; withName: string; createdAt: number }>
  >([])

  const refresh = useCallback(async () => {
    const data = await fetchInbox(getVisitorId())
    if (data) {
      setEntries(data.entries)
      setConversations(data.conversations)
    }
  }, [])

  useEffect(() => {
    void refresh()
    // 进入即已读：角标清零（水位在服务端）
    void markInboxRead(getVisitorId())
    const timer = setInterval(() => void refresh(), POLL_MS)
    return () => clearInterval(timer)
  }, [refresh])

  function open(entry: InboxEntry): void {
    const action = rowAction(entry)
    if (action === "room") {
      onEnterRoom(entry.kind === "match" ? (entry.matchSlug as string) : (entry.slug as string))
      return
    }
    if (action === "profile" && entry.fromId) {
      onOpenProfile({
        userId: entry.fromId,
        displayName: entry.name,
        ...(entry.countryCode ? { countryCode: entry.countryCode } : {}),
      })
    }
  }

  return (
    <main className="setup msg-page">
      {/* 二级页头部：左返回 ‹ + 居中标题 + 右占位（右侧按钮暂无用，藏） */}
      <div className="panel-top msg-top">
        <button
          type="button"
          className="panel-close"
          onClick={() => {
            // 铃铛是 pushState 进来的，back 回上一 tab；直接刷新进来的回首页
            if (window.history.length > 1) window.history.back()
            else navigate("/")
          }}
          aria-label={t(language, "closeBtn")}
        >
          ‹
        </button>
        <h2>{t(language, "inboxTitle")}</h2>
        <span className="panel-spacer" aria-hidden="true" />
      </div>

      <div className="inbox-section msg-body">
        {entries === null ? null : entries.length === 0 ? (
          <p className="inbox-empty">{t(language, "inboxEmpty")}</p>
        ) : (
          entries.map((entry) => {
            const action = rowAction(entry)
            const inner = (
              <>
                <span className="inbox-kind" aria-hidden="true">
                  {entryIcon(entry.kind)}
                </span>
                <div className="inbox-main">
                  <span className="inbox-text">{entryText(language, entry)}</span>
                  {entry.kind === "greet" && entry.greetText && (
                    <span className="inbox-quote">「{entry.greetText}」</span>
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
              </>
            )
            return action ? (
              <button
                type="button"
                className="inbox-row inbox-row--link"
                key={entry.id}
                onClick={() => open(entry)}
              >
                {inner}
              </button>
            ) : (
              <div className="inbox-row" key={entry.id}>
                {inner}
              </div>
            )
          })
        )}
      </div>

      {conversations.length > 0 && (
        <div className="inbox-section inbox-section--chats msg-body">
          <h3>{t(language, "inboxChats")}</h3>
          {conversations.map((conversation) => (
            <div className="inbox-row inbox-row--chat" key={conversation.slug}>
              <span className="inbox-kind" aria-hidden="true">
                ♥
              </span>
              <span className="inbox-text">
                {t(language, "inboxChatWith", { name: conversation.withName })}
              </span>
              <button
                type="button"
                className="inbox-enter"
                onClick={() => onEnterRoom(conversation.slug)}
              >
                {t(language, "enterMatchRoom")}
              </button>
            </div>
          ))}
        </div>
      )}
    </main>
  )
}
