/**
 * 大厅底部五 Tab 栏（阶段 19A）：首页 / 搭子 / 动态 / 房间 / 我的。
 * 纯按钮 + pushState（navigate），不引入路由库；字形用符号字符，不用 emoji。
 */
import type { LanguageCode } from "../shared/types"
import { t } from "./i18n"
import type { TabName } from "./router"
import { navigate, tabPath } from "./router"

const TABS: Array<{ tab: TabName; glyph: string; key: "tabHome" | "tabBuddies" | "tabFeed" | "tabRooms" | "tabMe" }> = [
  { tab: "home", glyph: "⌂", key: "tabHome" },
  { tab: "buddies", glyph: "♡", key: "tabBuddies" },
  { tab: "feed", glyph: "✎", key: "tabFeed" },
  { tab: "rooms", glyph: "▤", key: "tabRooms" },
  { tab: "me", glyph: "☺", key: "tabMe" },
]

export default function TabBar({
  active,
  language,
}: {
  active: TabName
  language: LanguageCode
}) {
  return (
    <nav className="tabbar" aria-label={t(language, "tabHome")}>
      {TABS.map(({ tab, glyph, key }) => (
        <button
          key={tab}
          type="button"
          className={tab === active ? "tabbar-btn tabbar-btn--active" : "tabbar-btn"}
          aria-current={tab === active ? "page" : undefined}
          onClick={() => navigate(tabPath(tab))}
        >
          <span className="tabbar-glyph" aria-hidden="true">
            {glyph}
          </span>
          <span className="tabbar-label">{t(language, key)}</span>
        </button>
      ))}
    </nav>
  )
}
