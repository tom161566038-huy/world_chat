/**
 * 收件箱铃铛（阶段 18 引入，2026-12-01 改版为纯入口）：未读角标轮询 +
 * 点击跳全屏消息页（/inbox 路由，MessagesPage）。原弹层面板已迁到
 * MessagesPage——铃铛不再弹框。30 秒轮询维持角标新鲜；聊天页收到
 * visit/liked_you/match 推送时由父组件递增 ping 触发即时刷新。
 * 未读只显示一个红色 (xx)：打开消息页看过即清零（服务端水位），
 * 之后来的新消息再重新显示——不再叠加「+xx」闪烁提示（2026-12-01 用户要求）。
 */
import type { ReactNode } from "react"
import type { InboxEntry } from "../shared/types"
import type { LanguageCode } from "../shared/types"
import { navigate } from "./router"
import { giftItemOf } from "./giftItems"
import { goldStars } from "./star"
import { useUnreadCount } from "./TabBar"
import { t } from "./i18n"

/** 铃铛按钮：未读数 > 0 时右侧显示红色 (xx)，看过即清零。 */
function EnvelopeButton({ language, unread }: { language: LanguageCode; unread: number }) {
  return (
    <button
      className="inbox-btn toggle invite"
      onClick={() => navigate("/inbox")}
      aria-label={t(language, "inboxTitle")}
    >
      🔔
      {unread > 0 && <span className="inbox-count">({unread > 99 ? "99+" : unread})</span>}
    </button>
  )
}

/** 通知类型符号：配对 ♥ / 心动 💐 / 访客 👀 / 礼物 ✦ / 打招呼 ♡ / 邀请 🏠 /
 *  关房 ⏳ / 随房删帖 🗑 / 关注系（被关注 👥 / 已关注 ➕ / 发帖 📝 / 开房 📣 / 进房 📍）。 */
export function entryIcon(kind: InboxEntry["kind"]): string {
  if (kind === "match") return "♥"
  if (kind === "liked_you") return "💐"
  if (kind === "gift") return "✦"
  if (kind === "greet") return "♡"
  if (kind === "invite") return "🏠"
  if (kind === "closing") return "⏳"
  if (kind === "post_removed") return "🗑️"
  if (kind === "follow_in") return "👥"
  if (kind === "follow_out") return "➕"
  if (kind === "follow_post") return "📝"
  if (kind === "follow_room") return "📣"
  if (kind === "follow_join") return "📍"
  if (kind === "mention") return "@"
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
    // 2026-12-03 道具化：能识别的礼物报具体物品名并提示道具栏变现
    const item = giftItemOf(language, entry.amount ?? 0)
    return goldStars(
      t(
        language,
        item ? "inboxGiftItem" : "inboxGift",
        { name: entry.name, ...(item ? { item: item.name } : {}), count: String(entry.amount ?? 0) },
      ),
    )
  }
  if (entry.kind === "greet") return t(language, "inboxGreet", { name: entry.name })
  // 2026-12-01 新增：邀请进房 / 自己的房间即将关闭
  if (entry.kind === "invite") return t(language, "inboxInvite", { name: entry.name })
  if (entry.kind === "closing") return t(language, "inboxClosing", { room: entry.name })
  // 2026-12-03：房间过期连带删帖的系统通知（纯告知，无点击动作）
  if (entry.kind === "post_removed") return t(language, "inboxPostRemoved", { room: entry.name })
  // 2026-12-03 关注体系：双方通知 + 粉丝感知（发帖/开房/进房）
  if (entry.kind === "follow_in") return t(language, "inboxFollowIn", { name: entry.name })
  if (entry.kind === "follow_out") return t(language, "inboxFollowOut", { name: entry.name })
  if (entry.kind === "follow_post") return t(language, "inboxFollowPost", { name: entry.name })
  if (entry.kind === "follow_room") return t(language, "inboxFollowRoom", { name: entry.name })
  if (entry.kind === "follow_join") return t(language, "inboxFollowJoin", { name: entry.name })
  // 2026-12-04 房间 @ 提及：被 @ 时不在房，消息中心补一条（点击回房间）
  if (entry.kind === "mention") return t(language, "inboxMention", { name: entry.name, room: entry.room ?? "" })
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
  // 未读轮询抽到 TabBar 的共享 hook（2026-12-01）：TabBar 角标与铃铛同源
  const unread = useUnreadCount(ping)
  return <EnvelopeButton language={language} unread={unread} />
}
