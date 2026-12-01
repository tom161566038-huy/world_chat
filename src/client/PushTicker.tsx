/**
 * 全站顶部走马灯推送（阶段 25）：临时消息像电视台走马灯从右到左滚过
 * 一次即消失。自轮询收件箱（30s，与 InboxPanel 同节奏）；首拉只记基线
 * （最新条目 id 存 localStorage，不回放历史通知），之后发现新条目逐条
 * 入队播放。队列空时不渲染任何 DOM；浮层 z-60 在弹层(50)之上、照片
 * 查看器(90)之下，pointer-events: none 不挡操作。
 * 挂载点：App 的 tab-shell 与房间路由分支各一次，覆盖所有页面（含聊天页，
 * Chat.tsx 零改动）；Landing 无身份不挂。
 */
import { useEffect, useState } from "react"
import type { InboxEntry, LanguageCode } from "../shared/types"
import { fetchInbox, getVisitorId } from "./api"
import { entryText } from "./InboxPanel"

const POLL_MS = 30_000
/** 基线键：存最近一次见过的收件箱条目 id（无身份时与新用户首次拉取不播历史）。 */
const SEEN_KEY = "worldchat:pushTickerSeen"
/** 单条动画时长（与 CSS ticker-rtl 8s 对齐，外加 0.5s 余量的兜底计时）。 */
const TICKER_MS = 8_500

export default function PushTicker({ language }: { language: LanguageCode }) {
  /** 待播放队列（新的先进先出）。 */
  const [queue, setQueue] = useState<InboxEntry[]>([])

  useEffect(() => {
    let cancelled = false
    async function poll() {
      const data = await fetchInbox(getVisitorId())
      if (cancelled || !data || data.entries.length === 0) return
      const latest = data.entries[0]?.id ?? ""
      const seen = localStorage.getItem(SEEN_KEY)
      if (seen === null) {
        // 首拉只记基线：历史通知不回放（否则老用户会瞬间滚一长串旧事）
        localStorage.setItem(SEEN_KEY, latest)
        return
      }
      if (latest === seen) return
      // 新条目 = 列表里排在基线之前的（最新在前）；基线被挤出 50 条窗口时
      // 只播最新一条，绝不整段回放
      const fresh: InboxEntry[] = []
      for (const entry of data.entries) {
        if (entry.id === seen) break
        fresh.push(entry)
        if (fresh.length >= 3) break
      }
      if (fresh.length === 0) fresh.push(data.entries[0] as InboxEntry)
      localStorage.setItem(SEEN_KEY, latest)
      setQueue((prev) => [...prev, ...fresh])
    }
    void poll()
    const timer = setInterval(() => void poll(), POLL_MS)
    return () => {
      cancelled = true
      clearInterval(timer)
    }
  }, [])

  // 播完一条出队一条；onAnimationEnd 为主，定时器只兜底（标签页休眠等
  // 场景动画事件可能不触发）
  useEffect(() => {
    if (queue.length === 0) return
    const timer = setTimeout(() => {
      setQueue((prev) => prev.slice(1))
    }, TICKER_MS)
    return () => clearTimeout(timer)
  }, [queue])

  if (queue.length === 0) return null
  const current = queue[0] as InboxEntry
  return (
    <div className="push-ticker" aria-live="polite">
      <span
        className="push-ticker-inner"
        key={current.id}
        onAnimationEnd={() => setQueue((prev) => prev.slice(1))}
      >
        {entryText(language, current)}
      </span>
    </div>
  )
}
