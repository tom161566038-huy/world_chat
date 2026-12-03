/**
 * 大厅底部五 Tab 栏（阶段 19A，2026-12-01 图标重做）：首页 / 搭子 / 动态 /
 * 房间 / 我的。纯按钮 + pushState（navigate），不引入路由库。
 * 图标（2026-12-01）：统一实心 SVG（fill currentColor，随选中变色），24px：
 * 首页=实心房子 / 搭子=两个挨着的人（聊天软件用户列表惯例） / 动态=实心笔 /
 * 房间=相邻多所房子 / 我的=默认头像式人物半身。
 * 角标（2026-12-01）：有新消息时首页 tab 右上角红点、我的 tab 右上角红圆
 * （白字未读数）——未读数走 InboxPanel 共享的 30s 轮询 hook。
 */
import { useCallback, useEffect, useState } from "react"
import type { ReactNode } from "react"
import type { LanguageCode } from "../shared/types"
import { fetchInbox, getVisitorId } from "./api"
import LanguageSwitcher from "./LanguageSwitcher"
import { t } from "./i18n"
import type { TabName } from "./router"
import { navigate, tabPath } from "./router"

/** 未读消息轮询（InboxPanel 铃铛与 TabBar 角标共用）：30s 一次。 */
const POLL_MS = 30_000

export function useUnreadCount(ping = 0): number {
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

  return unread
}

/* ── 五个实心图标：线条贴近 24px 网格，fill 继承文字色（选中自动点亮）── */

function HomeIcon(): ReactNode {
  // 实心房子 + 门洞
  return (
    <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" fill="currentColor">
      <path d="M12 2.6 2.4 11h2.2v10h5.6v-6.2h3.6V21h5.6V11h2.2z" />
    </svg>
  )
}

function BuddiesIcon(): ReactNode {
  // 两个挨着的人：左大右小，头 + 半身，同聊天软件「用户列表」惯用形
  return (
    <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" fill="currentColor">
      <circle cx="8.6" cy="7.6" r="3.4" />
      <path d="M2 19.6c0-3.6 3-6 6.6-6s6.6 2.4 6.6 6V21H2z" />
      <circle cx="17.4" cy="8.8" r="2.7" />
      <path d="M17 13.9c2.8.4 5 2.4 5 5.2V21h-4.9c.3-.7.4-1.4.4-2.2 0-1.9-.2-3.5-.5-4.9z" />
    </svg>
  )
}

function FeedIcon(): ReactNode {
  // 实心笔（斜置钢笔尖）
  return (
    <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" fill="currentColor">
      <path d="M3.4 20.6 4.6 16 15.8 4.8l3.4 3.4L8 19.4zM17 3.6l1.4-1.4c.7-.7 1.9-.7 2.6 0l.8.8c.7.7.7 1.9 0 2.6L20.4 7z" />
    </svg>
  )
}

function RoomsIcon(): ReactNode {
  // 单所房子（2026-12-01 三修，用户指定）：方窗洞（evenodd）区别于首页的门洞房
  return (
    <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" fill="currentColor" fillRule="evenodd">
      <path d="M12 2.6 2.4 11h2.2v10h14.8V11h2.2zM9.6 12.8h4.8v4.4H9.6z" />
    </svg>
  )
}

function MeIcon(): ReactNode {
  // 默认头像式：人物半身（圆头 + 齐肩身形）
  return (
    <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" fill="currentColor">
      <circle cx="12" cy="7.4" r="3.8" />
      <path d="M3.8 20.6c.6-4.4 4-6.8 8.2-6.8s7.6 2.4 8.2 6.8l.1.9H3.7z" />
    </svg>
  )
}

const TABS: Array<{
  tab: TabName
  icon: () => ReactNode
  key: "tabHome" | "tabBuddies" | "tabFeed" | "tabRooms" | "tabMe"
}> = [
  { tab: "home", icon: HomeIcon, key: "tabHome" },
  { tab: "buddies", icon: BuddiesIcon, key: "tabBuddies" },
  { tab: "feed", icon: FeedIcon, key: "tabFeed" },
  { tab: "rooms", icon: RoomsIcon, key: "tabRooms" },
  { tab: "me", icon: MeIcon, key: "tabMe" },
]

export default function TabBar({
  active,
  language,
  onLanguageChange,
}: {
  active: TabName
  language: LanguageCode
  /** PC 侧栏底部语言切换（2026-12-03）：传了才渲染，手机底栏 CSS 隐藏 */
  onLanguageChange?: (language: LanguageCode) => void
}) {
  const unread = useUnreadCount()
  return (
    <nav className="tabbar" aria-label={t(language, "tabHome")}>
      {/* PC 左侧栏品牌位（2026-12-03，参考 kayoujia 布局）：手机底栏不显示 */}
      <span className="tabbar-brand" aria-hidden="true">
        WorldChat
      </span>
      {TABS.map(({ tab, icon, key }) => (
        <button
          key={tab}
          type="button"
          className={tab === active ? "tabbar-btn tabbar-btn--active" : "tabbar-btn"}
          aria-current={tab === active ? "page" : undefined}
          onClick={() => navigate(tabPath(tab))}
        >
          <span className="tabbar-ic" aria-hidden="true">
            {icon()}
            {tab === "home" && unread > 0 && <span className="tabbar-dot" />}
            {tab === "me" && unread > 0 && (
              <span className="tabbar-badge">{unread > 99 ? "99+" : unread}</span>
            )}
          </span>
          <span className="tabbar-label">{t(language, key)}</span>
        </button>
      ))}
      {/* PC 侧栏底部语言切换（kayoujia side-foot 位置）：钉底、分割线隔开 */}
      {onLanguageChange && (
        <span className="tabbar-lang">
          <LanguageSwitcher language={language} onChange={onLanguageChange} />
        </span>
      )}
    </nav>
  )
}
