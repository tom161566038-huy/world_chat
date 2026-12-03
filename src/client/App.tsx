import { useEffect, useRef, useState } from "react"
import { BUILTIN_ROOMS } from "../shared/rooms"
import type { Profile, Room, RoomMemberProfile } from "../shared/types"
import { deleteMyProfile, fetchCountryCode, getVisitorId, lookupRoom, resetVisitorId } from "./api"
import Chat from "./Chat"
import ComposePage from "./ComposePage"
import DiscoverPage from "./DiscoverPage"
import Docs from "./Docs"
import FeedPage from "./FeedPage"
import HomePage from "./HomePage"
import Landing from "./Landing"
import MePage from "./MePage"
import MessagesPage from "./MessagesPage"
import ProfileHome from "./ProfileHome"
import PushTicker from "./PushTicker"
import Rooms from "./Rooms"
import Settings from "./Settings"
import TabBar from "./TabBar"
import { detectLanguage, htmlLangOf, roomMeta, t } from "./i18n"
import { clearProfile, createGuestProfile, displayNameOf, loadProfile, saveProfile } from "./profile"
import { navigate, useRoute } from "./router"

function NoticePage({ title, body, backLabel }: { title: string; body: string; backLabel: string }) {
  return (
    <main className="setup">
      <h1>{title}</h1>
      <p className="subtitle">{body}</p>
      <button className="link" onClick={() => navigate("/rooms")}>
        {backLabel}
      </button>
    </main>
  )
}

/**
 * /r/<slug> 的房间解析（阶段 9）：内置房间直接进；自建房间先查目录，
 * 关闭的房间给明确「已关闭」页，不存在的按旧逻辑提示。
 * 游客身份阶段：没有档案时自动以游客身份进入该房间（房间仍要先解析是否关闭）。
 */
function RoomRoute({
  slug,
  profile,
  onProfile,
  onOpenSettings,
}: {
  slug: string
  profile: Profile | null
  onProfile: (profile: Profile) => void
  onOpenSettings: () => void
}) {
  const uiLang = profile?.language ?? detectLanguage()
  const builtin = BUILTIN_ROOMS.find((r) => r.slug === slug)
  const [userRoom, setUserRoom] = useState<Room | null>(null)
  const [lookupState, setLookupState] = useState<"loading" | "ok" | "closed" | "not_found">(
    builtin ? "ok" : "loading",
  )

  useEffect(() => {
    if (builtin) return
    let cancelled = false
    setUserRoom(null)
    setLookupState("loading")
    // 带上访客 id：目录命中创建者时 room.isCreator 为真，
    // 聊天页据此显示「背景」管理入口（阶段 16）。房主判定只在服务端。
    lookupRoom(slug, getVisitorId()).then((result) => {
      if (cancelled) return
      if (result.status === "ok") {
        setUserRoom(result.room)
        setLookupState("ok")
      } else {
        setLookupState(result.status)
      }
    })
    return () => {
      cancelled = true
    }
  }, [slug, builtin])

  const room = builtin ?? userRoom
  // 房间存在且已解析，但本地还没有档案：自动建游客档案进入（不必先起名）。
  // 房间关闭/不存在的判断仍在前面，不会带人进错房间。
  useEffect(() => {
    if (lookupState === "ok" && room && !profile) {
      onProfile(createGuestProfile(uiLang))
    }
  }, [lookupState, room, profile, uiLang, onProfile])

  if (lookupState === "loading") {
    return (
      <main className="setup">
        <p className="subtitle">{t(uiLang, "loadingRoom")}</p>
      </main>
    )
  }
  if (lookupState === "closed") {
    return (
      <NoticePage
        title={t(uiLang, "roomClosedTitle")}
        body={t(uiLang, "roomClosedBody")}
        backLabel={t(uiLang, "backToRooms")}
      />
    )
  }
  if (lookupState === "not_found") {
    return (
      <NoticePage
        title={t(uiLang, "notFoundTitle")}
        body={t(uiLang, "notFoundBody", { room: slug })}
        backLabel={t(uiLang, "backToRooms")}
      />
    )
  }
  if (!room || !profile) return null
  return (
    <Chat
      key={room.id}
      room={room}
      profile={profile}
      onLeave={() => navigate("/rooms")}
      onOpenSettings={onOpenSettings}
    />
  )
}

export default function App() {
  const route = useRoute()
  const [profile, setProfile] = useState<Profile | null>(() => loadProfile())
  const [settingsOpen, setSettingsOpen] = useState(false)
  /**
   * 大厅侧的主页 overlay（阶段 19B）：搭子/动态列表点人开主页。最小构造
   * { userId, displayName }，displayName 用列表快照兜底（权威展示面由
   * ProfileHome 自己拉 /api/user 合并）。
   */
  const [profileTarget, setProfileTarget] = useState<RoomMemberProfile | null>(null)
  /** 国家码只在每次拿到档案后拉一次；识别失败不清已有国家码。 */
  const geoFetched = useRef(false)

  useEffect(() => {
    if (profile) saveProfile(profile)
    else clearProfile()
  }, [profile])

  // 边缘国家码：有档案后拉一次 /api/geo，有效才写入（无效不动已有值）。
  // 手动设定过国家/地区（countrySet）的一律跳过——自报优先于探测，
  // 挂 VPN 也不改。换身份清空档案后允许重拉一次。
  useEffect(() => {
    if (!profile) {
      geoFetched.current = false
      return
    }
    if (geoFetched.current || profile.countrySet) return
    geoFetched.current = true
    void fetchCountryCode().then((country) => {
      if (!country) return
      setProfile((prev) =>
        prev && prev.countryCode !== country ? { ...prev, countryCode: country } : prev,
      )
    })
  }, [profile])

  // html lang 与页面标题跟随当前视图 + 语言
  const uiLang = profile?.language ?? detectLanguage()

  /** 更换身份（游客身份阶段）：档案 + 稳定访客 id 一起清，头像与资料字段
   * 随档案清空，下次进入重新生成新游客名。阶段 18 起同时删掉目录 DO 里的
   * 全局档案/照片/收件箱/星币钱包（隐私承诺）；不等返回——服务端删多键
   * 很快，失败也不影响本地换新身份。 */
  function resetIdentity(): void {
    void deleteMyProfile(getVisitorId())
    resetVisitorId()
    clearProfile()
    setProfile(null)
  }

  useEffect(() => {
    document.documentElement.lang = htmlLangOf(uiLang)
  }, [uiLang])
  useEffect(() => {
    if (route.name === "room") {
      const room = BUILTIN_ROOMS.find((r) => r.slug === route.slug)
      document.title = room
        ? `${roomMeta(uiLang, room.slug, room).title} · WorldChat`
        : "WorldChat"
    } else if (route.name === "privacy" || route.name === "terms") {
      document.title = `${t(uiLang, route.name === "privacy" ? "privacyLink" : "termsLink")} · WorldChat`
    } else {
      document.title = "WorldChat"
    }
  }, [route, uiLang])

  // 大厅 tab / 二级页切换时滚回顶部（2026-12-01）：页面是 window 滚动
  useEffect(() => {
    window.scrollTo({ top: 0 })
  }, [route.name])

  if (route.name === "privacy") {
    return <Docs kind="privacy" lang={uiLang} />
  }
  if (route.name === "terms") {
    return <Docs kind="terms" lang={uiLang} />
  }

  if (route.name === "room") {
    return (
      <>
        <RoomRoute
          slug={route.slug}
          profile={profile}
          onProfile={setProfile}
          onOpenSettings={() => setSettingsOpen(true)}
        />
        {/* 全站顶部走马灯（阶段 25）：聊天页也覆盖，Chat.tsx 零改动 */}
        <PushTicker language={uiLang} />
        {settingsOpen && profile && (
          <Settings
            profile={profile}
            onSave={setProfile}
            onClose={() => setSettingsOpen(false)}
            onResetIdentity={resetIdentity}
          />
        )}
      </>
    )
  }

  // 大厅五 Tab（阶段 19A）：有身份看 tab 壳（首页/搭子/动态/房间/我的），
  // 没有先看落地页（昵称可选，不填就是游客）——Landing 不带 TabBar。
  if (profile) {
    let page
    if (route.name === "rooms") {
      page = (
        <Rooms
          profile={profile}
          onEnter={(slug) => navigate(`/r/${encodeURIComponent(slug)}`)}
        />
      )
    } else if (route.name === "me") {
      page = (
        <MePage
          profile={profile}
          onOpenSettings={() => setSettingsOpen(true)}
          onSaveProfile={setProfile}
          onOpenProfile={(member) =>
            setProfileTarget({ userId: member.userId, displayName: member.displayName, ...(member.countryCode ? { countryCode: member.countryCode } : {}) })
          }
        />
      )
    } else if (route.name === "inbox") {
      // 全屏消息页（2026-12-01）：铃铛直进的二级页，无底栏 TabBar
      page = (
        <MessagesPage
          language={uiLang}
          onOpenProfile={(member) =>
            setProfileTarget({ userId: member.userId, displayName: member.displayName, ...(member.countryCode ? { countryCode: member.countryCode } : {}) })
          }
          onEnterRoom={(slug) => navigate(`/r/${encodeURIComponent(slug)}`)}
        />
      )
    } else if (route.name === "compose") {
      // 动态发布页（2026-12-01）：二级页，无底栏 TabBar
      page = <ComposePage profile={profile} />
    } else if (route.name === "buddies") {
      // 搭子 tab（阶段 25）：全站用户列表（BuddiesPage 关注/粉丝页撤入口但组件保留）
      page = (
        <DiscoverPage
          profile={profile}
          onOpenProfile={(member) =>
            setProfileTarget({ userId: member.userId, displayName: member.displayName, ...(member.countryCode ? { countryCode: member.countryCode } : {}) })
          }
        />
      )
    } else if (route.name === "feed") {
      page = (
        <FeedPage
          profile={profile}
          onOpenProfile={(member) =>
            setProfileTarget({ userId: member.userId, displayName: member.displayName, ...(member.countryCode ? { countryCode: member.countryCode } : {}) })
          }
        />
      )
    } else {
      // 首页 tab（"/"，兼容旧书签）：轻量聚合 + 打卡
      page = (
        <HomePage
          profile={profile}
          onEnter={(slug) => navigate(`/r/${encodeURIComponent(slug)}`)}
          onLanguageChange={(language) => setProfile({ ...profile, language })}
        />
      )
    }
    return (
      <div className="tab-shell">
        {page}
        {/* 全站顶部走马灯（阶段 25）：大厅所有 tab 覆盖 */}
        <PushTicker language={uiLang} />
        {/* 消息/发布页是二级页：不带底栏（2026-12-01） */}
        {route.name !== "inbox" && route.name !== "compose" && (
          <TabBar
            active={route.name}
            language={uiLang}
            onLanguageChange={(language) => setProfile({ ...profile, language })}
          />
        )}
        {/* 大厅侧主页 overlay（阶段 19B）：非自己时带操作条（关注/打招呼/送礼） */}
        {profileTarget && (
          <ProfileHome
            member={profileTarget}
            language={uiLang}
            isSelf={profileTarget.userId === getVisitorId()}
            visits={null}
            onBack={() => setProfileTarget(null)}
            onEditProfile={() => {
              setProfileTarget(null)
              setSettingsOpen(true)
            }}
            viewerName={displayNameOf(profile)}
            viewerCountry={profile.countryCode}
          />
        )}
        {settingsOpen && (
          <Settings
            profile={profile}
            onSave={setProfile}
            onClose={() => setSettingsOpen(false)}
            onResetIdentity={resetIdentity}
            allowDeleteAccount
          />
        )}
      </div>
    )
  }
  return (
    <Landing
      onSubmit={(result) =>
        setProfile({ ...createGuestProfile(result.language), nickname: result.nickname })
      }
    />
  )
}
