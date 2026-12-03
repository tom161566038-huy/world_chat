/**
 * 首页 tab（阶段 19A）：轻量聚合页——问候 + 每日打卡 + 最近去过的房间 +
 * 热门房间 top3。列表数据 GET /api/rooms 单次拉取不轮询（完整列表在房间
 * tab）；最近房间逻辑从 Rooms 迁入；全局收件箱信封从 Rooms 移到这里。
 */
import { useEffect, useState } from "react"
import { BUILTIN_ROOMS, HOT_ROOM_MIN } from "../shared/rooms"
import type { RoomMemberChip } from "../shared/roomDirectory"
import type { LanguageCode, Profile, Room } from "../shared/types"
import { fetchRooms } from "./api"
import CheckinCard from "./CheckinCard"
import InboxPanel from "./InboxPanel"
import LanguageSwitcher from "./LanguageSwitcher"
import { htmlLangOf, roomMeta, t } from "./i18n"
import { displayNameOf } from "./profile"
import { loadRecentRooms } from "./recentRooms"
import RoomFoot, { closesLabel, useNowTick } from "./RoomFoot"

interface HomePageProps {
  profile: Profile
  onEnter: (slug: string) => void
  onLanguageChange: (language: LanguageCode) => void
}

export default function HomePage({ profile, onEnter, onLanguageChange }: HomePageProps) {
  const lang: LanguageCode = profile.language
  /** 最近去过的房间（进入房间时写入，首页只读一次）。 */
  const [recent] = useState(() => loadRecentRooms())
  const [occupancy, setOccupancy] = useState<Record<string, number>>({})
  const [vibes, setVibes] = useState<Record<string, string>>({})
  /** slug → 在房成员快照（2026-12-01，最多 4 个）：热门房右下角头像条。 */
  const [members, setMembers] = useState<Record<string, RoomMemberChip[]>>({})
  const [userRooms, setUserRooms] = useState<Room[]>([])
  const [hotLoaded, setHotLoaded] = useState(false)
  /** 关闭倒计时逐分钟刷新（热门房数据只拉一次，靠 tick 重算文案）。 */
  const now = useNowTick(60_000)

  // 热门房间：进页面拉一次 + 每次回到前台再拉（2026-12-02 用户要求切进来
  // 看最新人数）；不轮询（房间 tab 里才有完整实时列表）
  useEffect(() => {
    let cancelled = false
    const load = () =>
      fetchRooms().then((data) => {
        if (cancelled || !data) return
        setUserRooms(data.rooms)
        setOccupancy(data.occupancy)
        setVibes(data.vibes ?? {})
        setMembers(data.members ?? {})
        setHotLoaded(true)
      })
    void load()
    const onVisible = () => {
      if (document.visibilityState === "visible") void load()
    }
    document.addEventListener("visibilitychange", onVisible)
    return () => {
      cancelled = true
      document.removeEventListener("visibilitychange", onVisible)
    }
  }, [])

  // 最近去过：内置房始终可进；自建房从目录列表消失（关闭/过期）就不再展示
  const recentRooms = recent
    .flatMap((item) => {
      const room = BUILTIN_ROOMS.find((r) => r.slug === item.slug) ??
        userRooms.find((r) => r.slug === item.slug)
      return room ? [{ slug: item.slug, title: roomMeta(lang, item.slug, room).title }] : []
    })
    .slice(0, 8)

  // 热门 top3：内置 + 自建一起按在房人数排，稳定排序
  const hotRooms = [
    ...BUILTIN_ROOMS.map((room) => ({ room, count: occupancy[room.slug] ?? 0 })),
    ...userRooms.map((room) => ({ room, count: occupancy[room.slug] ?? 0 })),
  ]
    .sort((a, b) => b.count - a.count)
    .slice(0, 3)

  return (
    <main className="setup">
      <div className="page-top">
        {/* PC 左侧栏已有品牌位，桌面端隐藏首页标题避免重复（2026-12-03） */}
        <h1 className="home-brand">WorldChat</h1>
        <span className="page-top-actions">
          {/* 收件箱铃铛 2026-12-01 移到搭子页提示行右端（与打招呼花5同一行） */}
          <LanguageSwitcher language={lang} onChange={onLanguageChange} />
        </span>
      </div>
      {/* 问候行（2026-12-01）：左问候语 · 右收件箱铃铛（全站唯一入口，点开进消息页） */}
      <div className="home-greet-row">
        <p className="subtitle">
          {t(lang, "homeWelcome", {
            date: new Intl.DateTimeFormat(htmlLangOf(lang), {
              year: "numeric",
              month: "long",
              day: "numeric",
            }).format(new Date()),
            name: displayNameOf(profile),
          })}
        </p>
        <InboxPanel language={lang} />
      </div>

      <CheckinCard language={lang} />

      {recentRooms.length > 0 && (
        <div className="rooms">
          <div className="recent-rooms">
            <h2>{t(lang, "recentRoomsHeading")}</h2>
            <div className="recent-chips">
              {recentRooms.map((r) => (
                <button key={r.slug} className="recent-chip" onClick={() => onEnter(r.slug)}>
                  {r.title}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      <div className="rooms">
        <h2>
          {t(lang, "hotRoomsHeading")}{" "}
          <span className="fire-badge" aria-hidden="true">
            🔥
          </span>
        </h2>
        {hotLoaded ? (
          <ul className="room-card-list">
            {hotRooms.map(({ room, count }) => {
              const meta = roomMeta(lang, room.slug, room)
              const isHot = count > 0
              // 火标与房间 tab 同一阈值（HOT_ROOM_MIN）
              const onFire = count >= HOT_ROOM_MIN
              const vibe = vibes[room.slug]
              // 自建房关闭倒计时跟在名字右侧，逐分钟刷新（官方房无 closesAt 不显示）
              const closes = room.closesAt ? closesLabel(lang, room.closesAt, now) : undefined
              // 列表封面 banner：与房间 tab 同一规则（bg 原图优先，主题用缩略图）
              const cover = room.bg ?? (room.theme ? `/themes/${room.theme}-thumb.jpg` : undefined)
              const rowClass = [
                "room-row",
                isHot ? "room-row--occupied room-row--hot" : "",
                cover ? "room-row--themed" : "",
              ]
                .filter(Boolean)
                .join(" ")
              return (
                <li key={room.slug}>
                  <div
                    className={rowClass}
                    style={
                      cover
                        ? ({ "--room-cover": `url(${cover})` } as React.CSSProperties)
                        : undefined
                    }
                  >
                    <button className="room-item" onClick={() => onEnter(room.slug)}>
                      <span className="room-title">
                        {meta.title}
                        {room.ai ? <span className="ai-badge">AI</span> : null}
                        {onFire ? (
                          <span className="fire-badge" aria-label={t(lang, "hotBadge")}>
                            🔥
                          </span>
                        ) : null}
                        {closes ? <span className="room-closes">{closes}</span> : null}
                      </span>
                      <span className="room-topic">{meta.topic}</span>
                      {vibe ? <span className="room-vibe">{vibe}</span> : null}
                      {/* 底行（2026-12-01）：左房主卡 · 中共 N 人 · 右在房成员头像 */}
                      <RoomFoot
                        language={lang}
                        room={room}
                        count={count}
                        members={members[room.slug]}
                      />
                    </button>
                  </div>
                </li>
              )
            })}
          </ul>
        ) : (
          <p className="load-error">{t(lang, "homeEmptyHot")}</p>
        )}
      </div>
    </main>
  )
}
