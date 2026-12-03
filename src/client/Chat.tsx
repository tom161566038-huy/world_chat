import { useEffect, useMemo, useRef, useState } from "react"
import type {
  ClientEvent,
  MatchRoomInvite,
  ProfileVisitEntry,
  ServerEvent,
} from "../shared/protocol"
import type { RoomThemeId } from "../shared/roomThemes"
import { AI_SENDER_PREFIX } from "../shared/rooms"
import type {
  ChatMessage,
  GlobalProfile,
  LanguageCode,
  MessageTranslation,
  Profile,
  Room,
  RoomMemberProfile,
} from "../shared/types"
import Avatar from "./Avatar"
import { ADMIN_ID_PREFIX, OFFICIAL_ROOM_ADMIN } from "../shared/roomAdmins"
import { GIFT_TIERS, giftItemOf } from "./giftItems"
import InboxPanel from "./InboxPanel"
import ProfileHome from "./ProfileHome"
import { fetchUserProfile, getVisitorId, updateRoomTheme, uploadRoomBackground } from "./api"
import { roomMeta, sameLanguage, serverErrorMessage, t } from "./i18n"
import { ROOM_THEME_OPTIONS, ThemePicker } from "./roomThemes"
import { compressBackground, displayNameOf, memberOf, profilePayloadOf } from "./profile"
import { recordRecentRoom } from "./recentRooms"
import { navigate, roomLink } from "./router"
import { copyText } from "./share"
import { goldStars, StarSym } from "./star"
import { wsUrl } from "./wsUrl"

interface ChatProps {
  room: Room
  profile: Profile
  onLeave: () => void
  /** 打开设置面板（游客身份阶段）：顶栏随时可进。 */
  onOpenSettings: () => void
}

type ConnectionState = "connecting" | "open" | "closed"

/** 断线后自动重连的间隔；重连由 attempt 计数触发 effect 重建。 */
const RETRY_DELAY_MS = 3000

/** 单条消息的举报流程状态：隐藏 → 填理由 → 提交中 → 完成/失败。 */
type ReportUiState = "hidden" | "form" | "sending" | "done" | "failed" | "rate_limited"

/** 举报提交结果：成功 / 被服务端拒绝 / 举报太频繁 / 连接问题或超时。 */
type ReportResult = "ok" | "bad" | "rate_limited" | "network"

/** 发送者一行：头像 + 名字 + 国旗。点击看主页；长按 0.45s 插入 @名字（2026-12-02）。 */
const MENTION_PRESS_MS = 450

function SenderLine({
  name,
  member,
  senderId,
  onOpenHome,
  onMention,
}: {
  name: string
  member?: RoomMemberProfile
  senderId: string
  onOpenHome: (userId: string) => void
  onMention: (name: string) => void
}) {
  const pressTimer = useRef<number | undefined>(undefined)
  const longPressed = useRef(false)
  function pressStart() {
    longPressed.current = false
    pressTimer.current = window.setTimeout(() => {
      longPressed.current = true
      onMention(name)
    }, MENTION_PRESS_MS)
  }
  function pressCancel() {
    if (pressTimer.current !== undefined) {
      clearTimeout(pressTimer.current)
      pressTimer.current = undefined
    }
  }
  // 长按松开不再触发点击（点开的 @ 不连带跳主页）
  function tapOpen() {
    if (longPressed.current) {
      longPressed.current = false
      return
    }
    onOpenHome(senderId)
  }
  return (
    <span className="sender-line">
      <Avatar
        avatar={member?.avatar}
        seed={senderId}
        label={name}
        size={20}
        onClick={tapOpen}
        onLongPressStart={pressStart}
        onLongPressCancel={pressCancel}
        title={name}
      />
      <button
        type="button"
        className="sender sender-btn"
        onClick={tapOpen}
        onPointerDown={pressStart}
        onPointerUp={pressCancel}
        onPointerLeave={pressCancel}
        onContextMenu={(e) => e.preventDefault()}
      >
        {name}
      </button>
      {member?.isAi ? <span className="ai-badge">AI</span> : null}
    </span>
  )
}

/** 单条消息：自己发的永远看原文；别人的消息优先显示成自己语言的译文，可展开原文。
 * AI 场景房例外（阶段 15 修订）：AI 的消息英文原文为主、译文点开才显示，保住练习价值。 */
function MessageRow({
  message,
  mine,
  translation,
  translationFailed,
  myLanguage,
  member,
  aiMessage,
  onOpenHome,
  onMention,
  onReport,
}: {
  message: ChatMessage
  mine: boolean
  translation?: MessageTranslation
  /** 服务端明确通知过「这条译不出来」，UI 给出说明而不是默默显示原文。 */
  translationFailed: boolean
  myLanguage: LanguageCode
  /** AI 伙伴的消息（房间带 ai 人设且 senderId 为 ai: 前缀）：英文为主展示。 */
  aiMessage: boolean
  /** 发送者档案（头像/国旗/资料卡数据源）；旧消息查不到就没有。 */
  member?: RoomMemberProfile
  onOpenHome: (userId: string) => void
  onMention: (name: string) => void
  /** 提交举报，返回结果状态；失败时表单保留已填的理由便于重试。 */
  onReport: (reason: string) => Promise<ReportResult>
}) {
  const [showOriginal, setShowOriginal] = useState(false)
  const [showTranslation, setShowTranslation] = useState(false)
  const [reportUi, setReportUi] = useState<ReportUiState>("hidden")
  const [reason, setReason] = useState("")
  const translated =
    !mine &&
    translation !== undefined &&
    translation.targetLang === myLanguage &&
    translation.text !== message.sourceText
  // 与原语言相同本来就不翻译；不同语言但译文还没到时给「翻译中/失败」提示
  const needsTranslation = !mine && !sameLanguage(message.sourceLang, myLanguage)

  async function submitReport() {
    setReportUi("sending")
    const result = await onReport(reason)
    // 失败/被限流都保留 reason，重试不必重填（阶段 10）
    if (result === "ok") setReportUi("done")
    else if (result === "rate_limited") setReportUi("rate_limited")
    else setReportUi("failed")
  }

  function translationNote() {
    if (translated || !needsTranslation) return null
    if (translationFailed) {
      return (
        <button className="tr-failed" onClick={() => setShowOriginal(true)}>
          {t(myLanguage, "translationFailed")}
        </button>
      )
    }
    return <span className="tr-pending">{t(myLanguage, "translating")}</span>
  }

  return (
    <div className={mine ? "mine" : "others"}>
      <SenderLine
        name={message.senderName}
        member={member}
        senderId={message.senderId}
        onOpenHome={onOpenHome}
        onMention={onMention}
      />
      {translated ? (
        aiMessage ? (
          <>
            <p className="bubble">{message.sourceText}</p>
            <button className="toggle" onClick={() => setShowTranslation((v) => !v)}>
              {showTranslation
                ? t(myLanguage, "hideTranslation")
                : t(myLanguage, "showTranslation")}
            </button>
            {showTranslation && <p className="original">{translation.text}</p>}
          </>
        ) : (
          <>
            <p className="bubble">{translation.text}</p>
            <button className="toggle" onClick={() => setShowOriginal((v) => !v)}>
              {showOriginal ? t(myLanguage, "hideOriginal") : t(myLanguage, "showOriginal")}
            </button>
            {showOriginal && <p className="original">{message.sourceText}</p>}
          </>
        )
      ) : (
        <>
          <p className="bubble">{message.sourceText}</p>
          {translationNote()}
          {showOriginal && <p className="original">{message.sourceText}</p>}
        </>
      )}

      {/* AI 伙伴的消息不提供举报（成员档案带 isAi 标记，阶段 15） */}
      {!mine && !member?.isAi && (
        <span className="report-area">
          {reportUi === "hidden" && (
            <button className="toggle" onClick={() => setReportUi("form")}>
              {t(myLanguage, "report")}
            </button>
          )}
          {(reportUi === "form" || reportUi === "sending") && (
            <>
              <input
                className="report-reason"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder={t(myLanguage, "reportPlaceholder")}
                maxLength={200}
                disabled={reportUi === "sending"}
              />
              <button className="toggle" disabled={reportUi === "sending"} onClick={submitReport}>
                {reportUi === "sending" ? t(myLanguage, "submitting") : t(myLanguage, "submitBtn")}
              </button>
              <button
                className="toggle"
                disabled={reportUi === "sending"}
                onClick={() => setReportUi("hidden")}
              >
                {t(myLanguage, "cancel")}
              </button>
            </>
          )}
          {reportUi === "done" && (
            <span className="report-done">{t(myLanguage, "reportDone")}</span>
          )}
          {(reportUi === "failed" || reportUi === "rate_limited") && (
            <>
              <span className="report-failed">
                {t(
                  myLanguage,
                  reportUi === "rate_limited" ? "errReportRateLimited" : "reportFailed",
                )}
              </span>
              <button className="toggle" onClick={submitReport}>
                {t(myLanguage, "retryReport")}
              </button>
            </>
          )}
        </span>
      )}
    </div>
  )
}

export default function Chat({
  room,
  profile,
  onLeave,
  onOpenSettings,
}: ChatProps) {
  const language = profile.language
  const displayName = displayNameOf(profile)
  const profilePayload = profilePayloadOf(profile, displayName)
  const [messages, setMessages] = useState<ChatMessage[]>([])
  /** messageId -> 译文，原文广播后服务端会异步推送过来。 */
  const [translations, setTranslations] = useState<Record<string, MessageTranslation>>({})
  /** 服务端通知过「翻译失败」的消息 id（按我的语言），用于显示失败说明。 */
  const [failedTranslations, setFailedTranslations] = useState<Set<string>>(new Set())
  const [draft, setDraft] = useState("")
  const [status, setStatus] = useState<ConnectionState>("connecting")
  const [myUserId, setMyUserId] = useState<string | null>(null)
  /** 服务端 error 事件（按 code 本地化），短暂展示后自动消失。 */
  const [serverError, setServerError] = useState<string | null>(null)
  const [inviteCopied, setInviteCopied] = useState(false)
  /** 在房人数（阶段 9）：join 后和每次变化时服务端都会推 presence。 */
  const [occupantCount, setOccupantCount] = useState<number | null>(null)
  /** 自建房间到点关闭（阶段 9）：停止重连、禁用输入、显示关闭横幅。 */
  const [roomClosed, setRoomClosed] = useState(false)
  const roomClosedRef = useRef(false)
  /** 断线后 +1 触发 effect 重建 WebSocket，实现自动重连。 */
  const [attempt, setAttempt] = useState(0)
  const socketRef = useRef<WebSocket | null>(null)
  const listRef = useRef<HTMLDivElement | null>(null)
  /** 已收到的最大消息 seq（阶段 11）：重连 join 带上它补拉断线期间错过的消息。 */
  const lastSeqRef = useRef(-1)
  /** 房间成员档案（游客身份阶段）：userId -> 档案，头像/国旗/资料卡的数据源。 */
  const [members, setMembers] = useState<Record<string, RoomMemberProfile>>({})
  /** 最近一次长按 @ 的人（userId）：再开送礼弹层时默认选他，可换（2026-12-02）。 */
  const lastMentionRef = useRef<string | null>(null)
  /** @ 选人弹层（2026-12-02）：正文敲 @ 弹出在房成员列表，点选插入 @名字。 */
  const [mentionOpen, setMentionOpen] = useState(false)
  /** 「共 N 人」点开的在房成员列表弹层（2026-12-02）。 */
  const [membersOpen, setMembersOpen] = useState(false)
  /** 打开的用户主页对应的 userId（应用内视图状态，不新增路由）；null = 关着。 */
  const [homeUserId, setHomeUserId] = useState<string | null>(null)
  /** 最近一次上报给服务端的档案（JSON）：避免 join 后重复发 profile_update。 */
  const lastSentProfileRef = useRef<string | null>(null)
  /**
   * 房间背景（阶段 16）：bgTheme = 内置 SVG 场景、bgImage = 房主上传的
   * dataURL（优先于主题显示）。先用 room.theme 即时上墙（房间记录带着），
   * joined 事件的 background 再校正为 Room DO bg 键里的权威值；
   * room_theme / room_background 广播实时跟进房主的修改。
   */
  const [bgTheme, setBgTheme] = useState<RoomThemeId | undefined>(room.theme)
  const [bgImage, setBgImage] = useState<string | null>(null)
  /** 背景管理面板（个人房间人人可用，审阅修订：不再限房主）。 */
  const [bgPanelOpen, setBgPanelOpen] = useState(false)
  const [bgUploading, setBgUploading] = useState(false)
  const [bgError, setBgError] = useState<string | null>(null)
  /**
   * 房主卡 + 活跃成员条（2026-12-01）：
   * - ownerProfile：自建房房主的全局档案（头像/国旗/名字），房间左下角。
   * - people：右下角最多 4 个最近发言者（按最新发言，AI 伙伴不算），
   *   头像/国旗来自全局档案，拉取结果缓存在 ref 防重复请求。
   */
  const [ownerProfile, setOwnerProfile] = useState<GlobalProfile | null>(null)
  const [people, setPeople] = useState<
    Array<{ userId: string; name: string; profile: GlobalProfile | null }>
  >([])
  const peopleCacheRef = useRef<Map<string, GlobalProfile | null>>(new Map())
  /**
   * 缘分与人气（阶段 17）：
   * - visitToast：「xx 看过你的主页」实时轻提示（几秒后自动消失）
   * - visitors：自己的主页访客名单（打开自己主页时拉一次）
   * - matchInvite：相互心动的弹层（enter 进私聊房）
   * - pendingMatch：离线错过的配对，进房随 joined 补发的横幅
   */
  const [visitToast, setVisitToast] = useState<string | null>(null)
  /** 「有人心动了你」匿名实时提示（阶段 17 审阅修订）：几秒后自动消失。 */
  const [likedYouToast, setLikedYouToast] = useState(false)
  const [visitors, setVisitors] = useState<ProfileVisitEntry[] | null>(null)
  const [matchInvite, setMatchInvite] = useState<MatchRoomInvite | null>(null)
  const [pendingMatch, setPendingMatch] = useState<MatchRoomInvite | null>(null)
  /** 收件箱刷新信号（阶段 18）：收到 visit/liked_you/match 推送时 +1，信封角标即时更新。 */
  const [inboxPing, setInboxPing] = useState(0)
  /**
   * 房间内送礼（2026-12-01）：
   * - giftPanel：弹层开合 + 选中的收礼人（null = 没选）
   * - giftNote：弹层内错误提示（余额不足/限流直接在面板里说）
   * - giftBanner：room_gift 全房横幅（大字，几秒后消失）
   * - fireworks：递增 key，触发烟花动画层（仅 🚗100✦ 档）
   */
  const [giftPanel, setGiftPanel] = useState<{ target: string | null; pending: number | null } | null>(
    null,
  )
  const [giftNote, setGiftNote] = useState("")
  const [giftBanner, setGiftBanner] = useState<{
    fromName: string
    toName: string
    amount: number
    key: number
  } | null>(null)
  const [fireworks, setFireworks] = useState<{ key: number } | null>(null)

  // 切换语言（界面小修复）：清掉旧语言的译文缓存并把游标重置为 -1，
  // 随后 socket effect（依赖 language）重连时 join 不带 lastSeq，
  // 服务端回放整套新语言的历史译文；消息本体在 history 合并里按 id
  // 去重，聊天现场保留、不刷空。此 effect 需声明在 socket effect 之前。
  useEffect(() => {
    setTranslations({})
    setFailedTranslations(new Set())
    lastSeqRef.current = -1
  }, [language])

  // 未自定义昵称的游客：切语言只换前缀、短号不变 → 显示名变化触发重连，
  // join 会带上新语言前缀的游客名（displayNameOf 在每次渲染时重算）。
  useEffect(() => {
    let disposed = false
    let retryTimer: number | undefined
    const socket = new WebSocket(wsUrl(room.id))
    socketRef.current = socket
    const joinPayloadJson = JSON.stringify(profilePayload)

    socket.onopen = () => {
      setStatus("open")
      // visitorId：浏览器本地持久，服务端把它当稳定 userId（阶段 11）；
      // lastSeq：重连时告诉服务端补拉这之后的消息，聊天现场不断；
      // profile：头像/国旗/资料卡（游客身份阶段）
      const join: ClientEvent = {
        type: "join",
        roomId: room.id,
        displayName,
        language,
        visitorId: getVisitorId(),
        profile: profilePayload,
        ...(lastSeqRef.current >= 0 ? { lastSeq: lastSeqRef.current } : {}),
      }
      socket.send(JSON.stringify(join))
      // join 已带最新档案，避免 profile_update 效果重复上报
      lastSentProfileRef.current = joinPayloadJson
    }

    socket.onmessage = (e: MessageEvent) => {
      let event: ServerEvent
      try {
        event = JSON.parse(String(e.data)) as ServerEvent
      } catch {
        return
      }
      if (event.type === "joined") {
        setMyUserId(event.userId)
        if (event.background) {
          setBgTheme(event.background.theme)
          setBgImage(event.background.image ?? null)
        }
        // 离线期间错过的相互心动（阶段 17）：横幅补发一次
        if (event.pendingMatch) setPendingMatch(event.pendingMatch)
      } else if (event.type === "room_theme") {
        setBgTheme(event.theme)
      } else if (event.type === "room_background") {
        setBgImage(event.image)
      } else if (event.type === "history") {
        // 服务端回放的消息（初次进入 = 近期历史，重连 = 补拉错过的）。
        // 去重合并：重连时本地已有一部分，只 append 没见过的（按 id），
        // 聊天现场保持连续、不重复插一遍。
        setMessages((prev) => {
          const known = new Set(prev.map((m) => m.id))
          const fresh = event.messages
            .filter((item) => !known.has(item.message.id))
            .map((item) => item.message)
          return fresh.length > 0 ? [...prev, ...fresh] : prev
        })
        for (const item of event.messages) {
          if (item.seq > lastSeqRef.current) lastSeqRef.current = item.seq
        }
        const cached = event.messages
          .map((item) => item.translation)
          .filter((t): t is MessageTranslation => t !== undefined)
        if (cached.length > 0) {
          setTranslations((prev) => {
            const next = { ...prev }
            for (const item of cached) next[item.messageId] = item
            return next
          })
        }
      } else if (event.type === "message") {
        if (event.seq > lastSeqRef.current) lastSeqRef.current = event.seq
        setMessages((prev) =>
          prev.some((m) => m.id === event.message.id) ? prev : [...prev, event.message],
        )
      } else if (event.type === "translation") {
        setTranslations((prev) => ({
          ...prev,
          [event.translation.messageId]: event.translation,
        }))
        setFailedTranslations((prev) => {
          if (!prev.has(event.translation.messageId)) return prev
          const next = new Set(prev)
          next.delete(event.translation.messageId)
          return next
        })
      } else if (event.type === "translation_failed") {
        // 只关心发给「我的语言」的失败信号
        if (sameLanguage(event.targetLang, language)) {
          setFailedTranslations((prev) => new Set(prev).add(event.messageId))
        }
      } else if (event.type === "presence") {
        setOccupantCount(event.count)
      } else if (event.type === "member_profile") {
        // 房里有人改了资料/新人进来：更新本地缓存（自己的回执也走这里）
        setMembers((prev) => ({ ...prev, [event.member.userId]: event.member }))
      } else if (event.type === "member_profiles") {
        // 加入时的批量回放：历史消息发送者 + 当前在房的人
        setMembers((prev) => {
          const next = { ...prev }
          for (const member of event.members) next[member.userId] = member
          return next
        })
      } else if (event.type === "room_closed") {
        roomClosedRef.current = true
        setRoomClosed(true)
      } else if (event.type === "profile_visit") {
        // 有人看了我的主页（阶段 17）：轻提示几秒后自动消失
        setVisitToast(event.visit.viewerName)
        setInboxPing((n) => n + 1)
      } else if (event.type === "profile_visits") {
        setVisitors(event.visits)
      } else if (event.type === "liked") {
        // 心动回执：配对弹层走 match 事件，这里兜底重复心动与建房失败的提示
        if (event.mutual && event.roomFailed) {
          setServerError(t(language, "matchRoomFailed"))
        } else if (event.alreadyLiked && !event.mutual) {
          setServerError(t(language, "crushDupNote"))
        }
      } else if (event.type === "liked_you") {
        // 有人心动了你（匿名）：实时轻提示，不给名字，相互心动才公开身份
        setLikedYouToast(true)
        setInboxPing((n) => n + 1)
      } else if (event.type === "match") {
        // 相互心动（阶段 17）：弹层 + 进入私聊房
        setMatchInvite(event.match)
        setInboxPing((n) => n + 1)
      } else if (event.type === "room_gift") {
        // 房间内礼物横幅（2026-12-01）：全房大字提示；🚗100✦ 档附烟花。
        // 自己送的也会收到广播——据此关弹层当成功回执。
        setGiftBanner({
          fromName: event.fromName,
          toName: event.toName,
          amount: event.amount,
          key: Date.now(),
        })
        if (event.amount >= 100) setFireworks({ key: Date.now() })
        setGiftPanel(null)
        setGiftNote("")
        setInboxPing((n) => n + 1)
      } else if (event.type === "error") {
        // 送礼相关错误（余额不足/限流）写进面板提示：面板开着就能看见，
        // 关着也不影响（打开时清空）。socket 闭包里读不到最新 state，不判面板开关。
        if (event.code === "insufficient_balance" || event.code === "rate_limited") {
          setGiftNote(
            event.code === "insufficient_balance"
              ? t(language, "errInsufficientBalance")
              : t(language, "errRateLimited"),
          )
        }
        setServerError(serverErrorMessage(language, event.code))
      }
    }

    socket.onclose = () => {
      setStatus("closed")
      // 自动重连：稍等片刻重建连接（离开房间、房间到点关闭时不重连）
      if (!disposed && !roomClosedRef.current) {
        retryTimer = window.setTimeout(() => setAttempt((n) => n + 1), RETRY_DELAY_MS)
      }
    }
    socket.onerror = () => setStatus("closed")

    return () => {
      disposed = true
      if (retryTimer !== undefined) clearTimeout(retryTimer)
      socket.onclose = null
      socket.close()
      socketRef.current = null
    }
  }, [room.id, displayName, language, attempt])

  // 设置里改了资料（且没引起重连，例如只改了简介）：尽快广播给同房间的人。
  // join 时带过的档案记在 lastSentProfileRef，避免重复上报。
  const profilePayloadJson = JSON.stringify(profilePayload)
  useEffect(() => {
    if (!myUserId || status !== "open") return
    if (lastSentProfileRef.current === profilePayloadJson) return
    lastSentProfileRef.current = profilePayloadJson
    socketRef.current?.send(
      JSON.stringify({ type: "profile_update", profile: profilePayload } satisfies ClientEvent),
    )
  }, [profilePayloadJson, profilePayload, myUserId, status])

  // 新消息时滚到底部
  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight })
  }, [messages])

  // 服务端错误提示 4 秒后自动消失
  useEffect(() => {
    if (!serverError) return
    const timer = setTimeout(() => setServerError(null), 4000)
    return () => clearTimeout(timer)
  }, [serverError])

  // 「xx 看过你的主页」轻提示 5 秒后自动消失
  useEffect(() => {
    if (!visitToast) return
    const timer = setTimeout(() => setVisitToast(null), 5000)
    return () => clearTimeout(timer)
  }, [visitToast])

  // 「有人心动了你」匿名提示 5 秒后自动消失
  useEffect(() => {
    if (!likedYouToast) return
    const timer = setTimeout(() => setLikedYouToast(false), 5000)
    return () => clearTimeout(timer)
  }, [likedYouToast])

  // 打开自己的主页（阶段 17）：拉一次真实访客名单；关掉时清空
  useEffect(() => {
    if (homeUserId !== null && homeUserId === myUserId) {
      setVisitors(null)
      socketRef.current?.send(JSON.stringify({ type: "get_visits" } satisfies ClientEvent))
    }
  }, [homeUserId, myUserId])

  // 计时房间的剩余时间（顶部展示）：半分钟刷一次，关房横幅另由 WS 事件负责
  const [nowTick, setNowTick] = useState(Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNowTick(Date.now()), 30_000)
    return () => clearInterval(timer)
  }, [])
  const remainingLabel = (() => {
    if (room.closesAt === undefined || roomClosed) return null
    const minutes = Math.max(1, Math.ceil((room.closesAt - nowTick) / 60_000))
    return minutes < 60
      ? t(language, "closesInMinutes", { count: String(minutes) })
      : t(language, "closesInHours", { count: String(Math.ceil(minutes / 60)) })
  })()

  function send() {
    const text = draft.trim()
    if (!text || status !== "open" || roomClosed) return
    const event: ClientEvent = { type: "send", roomId: room.id, text, sourceLang: language }
    socketRef.current?.send(JSON.stringify(event))
    setDraft("")
    setMentionOpen(false)
  }

  async function copyInvite() {
    if (await copyText(roomLink(room.slug))) {
      setInviteCopied(true)
      setTimeout(() => setInviteCopied(false), 2000)
    }
  }

  /** 提交举报：等 reported / error 回执或超时，把结果告诉消息行（阶段 10 区分限流）。 */
  function reportMessage(messageId: string, reason: string): Promise<ReportResult> {
    return new Promise((resolve) => {
      const socket = socketRef.current
      if (!socket || status !== "open") {
        resolve("network")
        return
      }
      let settled = false
      const finish = (result: ReportResult) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        socket.removeEventListener("message", onReply)
        resolve(result)
      }
      const onReply = (e: MessageEvent) => {
        try {
          const ev = JSON.parse(String(e.data)) as ServerEvent
          if (ev.type === "reported") finish("ok")
          else if (ev.type === "error" && ev.code === "bad_report") finish("bad")
          else if (ev.type === "error" && ev.code === "report_rate_limited") {
            finish("rate_limited")
          }
        } catch {
          // 忽略坏帧
        }
      }
      const timer = setTimeout(() => finish("network"), 5000)
      socket.addEventListener("message", onReply)
      const event: ClientEvent = { type: "report", messageId, reason }
      socket.send(JSON.stringify(event))
    })
  }

  /** 资料卡数据：优先房内档案缓存；自己退回本地档案（join 回执前也能开自己主页）。 */
  function memberForCard(userId: string): RoomMemberProfile | null {
    if (userId === myUserId || (myUserId === null && userId === getVisitorId())) {
      return members[userId] ?? memberOf(profile, userId)
    }
    return members[userId] ?? null
  }

  /**
   * 打开用户主页（2026-12-02：消息头像/名字点击直达主页，替代原资料卡）。
   * 同时上报一次真实主页访问（服务端 10 分钟去重 + 限流；AI 与自己不记）。
   * 访客足迹由此而来，绝不造假。
   */
  function openHome(userId: string) {
    setHomeUserId(userId)
    if (status === "open" && userId !== myUserId && !userId.startsWith(AI_SENDER_PREFIX)) {
      socketRef.current?.send(
        JSON.stringify({ type: "visit", targetId: userId } satisfies ClientEvent),
      )
    }
  }

  /** 长按 @某人：名字插到输入框末尾（带尾随空格），并记为送礼默认人选。 */
  function mentionInsert(userId: string, name: string) {
    lastMentionRef.current = userId
    setDraft((prev) => `${prev}${prev && !prev.endsWith(" ") ? " " : ""}@${name} `)
    setMentionOpen(false)
  }

  // ── 在房成员列表（2026-12-02）────────────────────────────────
  // 官方 AI 管理员没有 WS 会话、不在 members 广播里——这里用人设补一个
  // 伪成员（排最前，@她必答所以最常用）；其余来自 members 实时档案。
  const adminPersona = OFFICIAL_ROOM_ADMIN.get(room.slug)
  const occupants = useMemo(() => {
    const list = Object.values(members).filter((m) => m.userId !== myUserId)
    if (adminPersona && !members[adminPersona.userId]) {
      list.unshift({
        userId: adminPersona.userId,
        displayName: adminPersona.name,
        isAi: true,
      })
    }
    return list
  }, [members, myUserId, adminPersona])

  // ── @ 选人弹层（2026-12-02）─────────────────────────────────
  // 正文敲 @ 弹出在房成员列表（自己除外）；@ 后继续打字按名字过滤。
  const mentionCandidates = useMemo(() => {
    const at = draft.lastIndexOf("@")
    const query = at >= 0 ? draft.slice(at + 1).trim().toLowerCase() : ""
    return occupants.filter(
      (m) => query === "" || m.displayName.toLowerCase().includes(query),
    )
  }, [occupants, draft])

  // 点输入框/弹层/顶栏成员列表以外的空白处收起弹层
  useEffect(() => {
    if (!mentionOpen && !membersOpen) return
    function onDown(e: PointerEvent): void {
      const el = e.target as Element | null
      if (el?.closest(".composer") || el?.closest(".occ-badge") || el?.closest(".members-pop")) {
        return
      }
      setMentionOpen(false)
      setMembersOpen(false)
    }
    document.addEventListener("pointerdown", onDown)
    return () => document.removeEventListener("pointerdown", onDown)
  }, [mentionOpen, membersOpen])

  /** 送礼可选对象：同房真人 + 本房官方 AI 管理员（房里没真人也能送管理员）。 */
  function giftTargetOf(userId: string | null): string | null {
    if (userId === null || userId === myUserId) return null
    const m = members[userId]
    if (!m || userId.startsWith(AI_SENDER_PREFIX)) return null
    if (m.isAi && !userId.startsWith(ADMIN_ID_PREFIX)) return null
    return userId
  }

  /**
   * 房间内送礼（2026-12-01）：WS 上报给 Room DO，服务端扣款成功后全房
   * 广播 room_gift——自己的那份广播就是成功回执（顺手关弹层）；
   * 失败走 error 事件（余额不足/限流在面板内提示）。
   */
  function sendRoomGift(targetId: string, amount: number) {
    if (status !== "open" || roomClosed) return
    socketRef.current?.send(
      JSON.stringify({ type: "gift", targetId, amount } satisfies ClientEvent),
    )
  }

  // 礼物横幅 6 秒自动消失（收到新的会换 key 重新计时）
  useEffect(() => {
    if (!giftBanner) return
    const timer = setTimeout(() => setGiftBanner(null), 6000)
    return () => clearTimeout(timer)
  }, [giftBanner])

  // 烟花层 4 秒后清掉（CSS 动画自身播完即停，留层只为可控移除）
  useEffect(() => {
    if (!fireworks) return
    const timer = setTimeout(() => setFireworks(null), 4000)
    return () => clearTimeout(timer)
  }, [fireworks])

  /** 从配对弹层/横幅进入私聊房：导航由路由接管，当前连接随组件卸载断开。 */
  function enterMatchRoom(slug: string) {
    setMatchInvite(null)
    setPendingMatch(null)
    navigate(`/r/${encodeURIComponent(slug)}`)
  }

  /** 背景操作错误码 → 本地化提示（阶段 16）。 */
  function bgErrorText(code: string): string {
    if (code === "forbidden") return t(language, "errBgForbidden")
    if (code === "bg_too_large") return t(language, "errBgTooLarge")
    if (code === "bg_invalid") return t(language, "errBgFormat")
    if (code === "rate_limited") return t(language, "errRateLimited")
    return t(language, "errBgSave")
  }

  /** 房主换主题 / 恢复默认；成功后本地即时跟进（广播也会回一份，幂等）。 */
  async function applyTheme(next: RoomThemeId | undefined) {
    setBgError(null)
    const result = await updateRoomTheme(room.slug, next ?? null, getVisitorId())
    if (result.ok) setBgTheme(next)
    else setBgError(bgErrorText(result.code))
  }

  /** 房主上传自定义背景：先压缩到 ≤300k dataURL，再走鉴权路由。 */
  async function pickBackground(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    // 清掉 value，同一张图删掉重传也能触发 change
    e.target.value = ""
    if (!file) return
    setBgUploading(true)
    setBgError(null)
    const data = await compressBackground(file)
    if (!data) {
      setBgUploading(false)
      setBgError(t(language, "errBgFormat"))
      return
    }
    const result = await uploadRoomBackground(room.slug, data, getVisitorId())
    setBgUploading(false)
    if (result.ok) setBgImage(data)
    else setBgError(bgErrorText(result.code))
  }

  /** 房主删除自定义图片：回落主题（或无背景）。 */
  async function clearBackgroundImage() {
    setBgError(null)
    const result = await uploadRoomBackground(room.slug, null, getVisitorId())
    if (result.ok) setBgImage(null)
    else setBgError(bgErrorText(result.code))
  }

  const roomTitle = roomMeta(language, room.slug, room).title

  // 成功打开房间（大厅进入或直链都会挂载到这里）：记进「最近去过」，
  // 标题用当前语言看到的房间名；换语言重进只是刷新时间，无副作用。
  useEffect(() => {
    recordRecentRoom(room.slug, roomTitle)
  }, [room.slug, roomTitle])
  const homeMember = homeUserId !== null ? memberForCard(homeUserId) : null
  const connLabel =
    status === "open"
      ? t(language, "connected")
      : status === "connecting"
        ? t(language, "connecting")
        : t(language, "reconnecting")
  // 内置房间的默认背景照片（2026-12-01）：官方房随房间记录自带，
  // 个人房仍走「无主题 = 无背景」，不会被官方底图干扰。
  const builtinBg = room.kind === "user" ? undefined : room.bg
  const hasBackground = bgTheme !== undefined || bgImage !== null || builtinBg !== undefined
  const activeTheme = ROOM_THEME_OPTIONS.find((o) => o.id === bgTheme)

  // 房主卡数据：进房拉一次房主的全局档案（头像/国旗/名字）
  const ownerId = room.kind === "user" ? room.ownerId : undefined
  useEffect(() => {
    setOwnerProfile(null)
    if (!ownerId) return
    let cancelled = false
    void fetchUserProfile(ownerId).then((p) => {
      if (!cancelled) setOwnerProfile(p)
    })
    return () => {
      cancelled = true
    }
  }, [ownerId])

  // 右下角活跃成员（2026-12-01）：最近 4 个发言的真人（AI 伙伴不算），
  // 头像/国旗来自全局档案，结果按 userId 缓存，同一人不重复拉。
  useEffect(() => {
    const seen: string[] = []
    for (let i = messages.length - 1; i >= 0 && seen.length < 4; i -= 1) {
      const id = messages[i]?.senderId
      if (!id || id.startsWith(AI_SENDER_PREFIX) || seen.includes(id)) continue
      seen.push(id)
    }
    const nameOf = (userId: string): string =>
      peopleCacheRef.current.get(userId)?.displayName ??
      members[userId]?.displayName ??
      messages.find((m) => m.senderId === userId)?.senderName ??
      "?"
    setPeople(seen.map((userId) => ({ userId, name: nameOf(userId), profile: peopleCacheRef.current.get(userId) ?? null })))
    for (const id of seen) {
      if (peopleCacheRef.current.has(id)) continue
      peopleCacheRef.current.set(id, null) // 先占位，防止 effect 重跑时重复发请求
      void fetchUserProfile(id).then((p) => {
        peopleCacheRef.current.set(id, p)
        setPeople((prev) =>
          prev.map((x) => (x.userId === id ? { ...x, profile: p, name: p?.displayName ?? x.name } : x)),
        )
      })
    }
  }, [messages, members])

  return (
    <main className={hasBackground ? "chat has-bg" : "chat"}>
      {hasBackground && (
        <div className="chat-bg chat-bg--photo" aria-hidden="true">
          {bgImage ? (
            <img src={bgImage} alt="" />
          ) : activeTheme ? (
            <img src={activeTheme.photo} alt="" />
          ) : builtinBg ? (
            <img src={builtinBg} alt="" />
          ) : null}
        </div>
      )}
      {/* 蓝紫粉渐变洗层（2026-12-01）：铺在背景/底色之上、内容之下，
          透明度 10-16%，没有背景图的房间也有一层氛围渐变 */}
      <div className="chat-wash" aria-hidden="true" />
      <header className="chat-header">
        <button className="link" onClick={onLeave}>
          {t(language, "leave")}
        </button>
        <span className="chat-title">
          {roomTitle}
          {occupantCount !== null && (
            <button
              type="button"
              className="occ-badge"
              onClick={() => setMembersOpen((v) => !v)}
            >
              {t(language, "occupants", { count: String(occupantCount) })}
            </button>
          )}
          {/* 计时房间（自建房）剩余时间：到点自动关闭，房里的人心里有数 */}
          {remainingLabel && <span className="closes-chip">{remainingLabel}</span>}
        </span>
        {/* 在房成员弹层（2026-12-02）：点「共 N 人」展开，点人进 TA 的主页 */}
        {membersOpen && (
          <div className="members-pop">
            {occupants.length === 0 ? (
              <p className="mention-empty">{t(language, "membersEmpty")}</p>
            ) : (
              occupants.map((m) => (
                <button
                  key={m.userId}
                  type="button"
                  className="mention-row"
                  onClick={() => {
                    setMembersOpen(false)
                    openHome(m.userId)
                  }}
                >
                  <Avatar avatar={m.avatar} seed={m.userId} label={m.displayName} size={24} />
                  <span className="mention-name">{m.displayName}</span>
                  {m.isAi ? <span className="ai-badge">AI</span> : null}
                </button>
              ))
            )}
          </div>
        )}
        <span className="header-right">
          {/* 语言切换统一收口在首页右上角（2026-12-02），房间内不再重复 */}
          {/* 全局收件箱铃铛（2026-12-01 改纯入口）：点击进全屏消息页 */}
          <InboxPanel language={language} ping={inboxPing} />
          {/* 背景入口（审阅修订）：所有个人房间（非官方）人人可换，
              不再限于房主；官方房间没有此入口 */}
          {room.kind === "user" && (
            <button className="toggle invite" onClick={() => setBgPanelOpen(true)}>
              {t(language, "bgChangeBtn")}
            </button>
          )}
          {/* 「我的」（阶段 18）：进展示页（谁看都一样），编辑入口在展示页内 */}
          <button
            className="toggle invite"
            onClick={() => setHomeUserId(myUserId ?? getVisitorId())}
          >
            {t(language, "meBtn")}
          </button>
          <button className="toggle invite" onClick={copyInvite}>
            {inviteCopied ? t(language, "inviteCopied") : t(language, "inviteBtn")}
          </button>
          <span className={`conn conn-${status}`}>{connLabel}</span>
        </span>
      </header>

      {/* PC 常驻成员列表（2026-12-03 响应式，≥1200px 才显示）：右侧竖栏，
          点人进主页；窄屏仍走顶栏「共 N 人」弹层 */}
      <aside className="chat-side">
        <p className="chat-side-title">
          {t(language, "occupants", { count: String(occupantCount ?? occupants.length) })}
        </p>
        {occupants.map((m) => (
          <button
            key={m.userId}
            type="button"
            className="mention-row"
            onClick={() => openHome(m.userId)}
          >
            <Avatar avatar={m.avatar} seed={m.userId} label={m.displayName} size={24} />
            <span className="mention-name">{m.displayName}</span>
            {m.isAi ? <span className="ai-badge">AI</span> : null}
          </button>
        ))}
      </aside>

      {roomClosed ? (
        <div className="offline-banner closed-banner" role="alert">
          {t(language, "roomClosedBanner")}
        </div>
      ) : (
        status === "closed" && (
          <div className="offline-banner" role="alert">
            {t(language, "offlineBanner")}
          </div>
        )
      )}

      <div className="messages" ref={listRef}>
        {/* 离线错过的相互心动（阶段 17）：进房补发的横幅，进入或关掉即消失 */}
        {pendingMatch && !roomClosed && (
          <div className="match-banner" role="status">
            <span>
              ♥ {t(language, "pendingMatchBanner", { name: pendingMatch.withName })}
            </span>
            <button type="button" onClick={() => enterMatchRoom(pendingMatch.slug)}>
              {t(language, "enterMatchRoom")}
            </button>
            <button
              type="button"
              className="match-banner-close"
              aria-label={t(language, "cancel")}
              onClick={() => setPendingMatch(null)}
            >
              ×
            </button>
          </div>
        )}
        {messages.length === 0 && (
          <p className="empty">
            {status === "open" ? t(language, "emptyRoom") : t(language, "joiningRoom")}
          </p>
        )}
        {!roomClosed && occupantCount !== null && occupantCount <= 1 && (
          <div className="invite-hint">
            <span>{t(language, "inviteHint")}</span>
            <button className="invite-hint-btn" onClick={copyInvite}>
              {inviteCopied ? t(language, "inviteCopied") : t(language, "inviteBtn")}
            </button>
          </div>
        )}
        {messages.map((msg) => (
          <MessageRow
            key={msg.id}
            message={msg}
            mine={msg.senderId === myUserId}
            translation={translations[msg.id]}
            translationFailed={failedTranslations.has(msg.id)}
            myLanguage={language}
            member={members[msg.senderId]}
            aiMessage={room.ai !== undefined && msg.senderId.startsWith(AI_SENDER_PREFIX)}
            onOpenHome={openHome}
            onMention={(name) => mentionInsert(msg.senderId, name)}
            onReport={(reason) => reportMessage(msg.id, reason)}
          />
        ))}
      </div>

      {/* 房间底部信息条（2026-12-01）：左下房主卡（仅个人房）+ 右下活跃
          成员头像（官方/个人都显示）。条子常驻但各自可空。 */}
      {(ownerId || people.length > 0) && (
        <div className="room-strip">
          <span className="room-strip-side">
            {ownerId && (
              <button
                type="button"
                className="room-owner"
                onClick={() => setHomeUserId(ownerId)}
                title={t(language, "roomOwner")}
              >
                <Avatar
                  avatar={ownerProfile?.avatar}
                  seed={ownerId}
                  label={ownerProfile?.displayName ?? room.createdByName ?? "?"}
                  size={28}
                />
                <span className="room-owner-name">
                  {ownerProfile?.displayName ?? room.createdByName ?? "?"}
                </span>
                <span className="room-owner-tag">{t(language, "roomOwner")}</span>
              </button>
            )}
          </span>
          {people.length > 0 && (
            <span className="room-people">
              {people.map((person) => (
                <Avatar
                  key={person.userId}
                  avatar={person.profile?.avatar}
                  seed={person.userId}
                  label={person.name}
                  size={28}
                  onClick={() => openHome(person.userId)}
                  title={person.name}
                />
              ))}
            </span>
          )}
        </div>
      )}

      {serverError && (
        <div className="error-toast" role="alert">
          {serverError}
        </div>
      )}

      {/* 有人看过我的主页（阶段 17）：真实访客的实时轻提示 */}
      {visitToast && (
        <div className="visit-toast" role="status">
          {t(language, "visitToast", { name: visitToast })}
        </div>
      )}

      {/* 有人心动了你（匿名）：只提示有人，相互心动才互相公开 */}
      {likedYouToast && (
        <div className="visit-toast visit-toast--like" role="status">
          {t(language, "likedYouToast")}
        </div>
      )}

      {/* 相互心动弹层（阶段 17）：双方都心动才配对，进入 24 小时私密房 */}
      {matchInvite && (
        <div className="overlay" onClick={() => setMatchInvite(null)} role="presentation">
          <div
            className="match-overlay-inner"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-label={t(language, "matchTitle")}
          >
            <div className="match-overlay-heart" aria-hidden="true">
              ♥
            </div>
            <h2>{t(language, "matchTitle")}</h2>
            <p>{t(language, "matchBody", { name: matchInvite.withName })}</p>
            <button
              type="button"
              className="match-overlay-enter"
              onClick={() => enterMatchRoom(matchInvite.slug)}
            >
              {t(language, "enterMatchRoom")}
            </button>
            <button
              type="button"
              className="match-overlay-close"
              onClick={() => setMatchInvite(null)}
            >
              {t(language, "cancel")}
            </button>
          </div>
        </div>
      )}

      {/* 背景管理面板（阶段 16，审阅修订人人可用）：换主题 / 上传图 / 恢复默认 / 合规提示 */}
      {bgPanelOpen && room.kind === "user" && (
        <div
          className="overlay"
          onClick={(e) => {
            if (e.target === e.currentTarget) setBgPanelOpen(false)
          }}
        >
          <div className="settings-panel">
            <h2>{t(language, "themeLabel")}</h2>
            <ThemePicker language={language} value={bgTheme} onPick={applyTheme} />
            <div className="bg-upload-row">
              <label className="bg-upload">
                <input
                  type="file"
                  accept="image/*"
                  disabled={bgUploading}
                  onChange={pickBackground}
                />
                {bgUploading ? t(language, "bgUploading") : t(language, "bgUploadLabel")}
              </label>
              {bgImage !== null && (
                <button type="button" className="link" onClick={clearBackgroundImage}>
                  {t(language, "bgClearBtn")}
                </button>
              )}
            </div>
            <p className="settings-hint">{t(language, "bgUploadNote")}</p>
            {bgError && (
              <p className="settings-error" role="alert">
                {bgError}
              </p>
            )}
            <div className="form-actions">
              <button type="button" className="link" onClick={() => setBgPanelOpen(false)}>
                {t(language, "closeBtn")}
              </button>
            </div>
          </div>
        </div>
      )}

      {homeMember && homeUserId !== null && (
        <ProfileHome
          member={homeMember}
          language={language}
          isSelf={homeUserId === myUserId}
          visits={homeUserId === myUserId ? visitors : null}
          inviteSlug={room.slug}
          onBack={() => setHomeUserId(null)}
          onEditProfile={() => {
            // 打开已有设置面板前先收起主页，保存后仍在房间里
            setHomeUserId(null)
            onOpenSettings()
          }}
        />
      )}

      <form
        className="composer"
        onSubmit={(e) => {
          e.preventDefault()
          send()
        }}
      >
        {/* @ 选人弹层（2026-12-02）：敲 @ 弹出，点选插入 @名字；@ 后打字可过滤 */}
        {mentionOpen && !roomClosed && (
          <div className="mention-pop" role="listbox" aria-label="@">
            {mentionCandidates.length === 0 ? (
              <p className="mention-empty">{t(language, "mentionEmpty")}</p>
            ) : (
              mentionCandidates.map((m) => (
                <button
                  key={m.userId}
                  type="button"
                  className="mention-row"
                  onClick={() => mentionInsert(m.userId, m.displayName)}
                >
                  <Avatar avatar={m.avatar} seed={m.userId} label={m.displayName} size={24} />
                  <span className="mention-name">{m.displayName}</span>
                  {m.isAi ? <span className="ai-badge">AI</span> : null}
                </button>
              ))
            )}
          </div>
        )}
        <input
          value={draft}
          onChange={(e) => {
            const value = e.target.value
            setDraft(value)
            setMentionOpen(value.includes("@"))
          }}
          placeholder={t(language, "inputPlaceholder")}
          maxLength={500}
          disabled={roomClosed}
        />
        {/* 房间内送礼入口（2026-12-01）：与发送按钮并排，点开选人+选礼物 */}
        <button
          type="button"
          className="composer-gift"
          disabled={roomClosed || status !== "open"}
          aria-label={t(language, "roomGiftTitle")}
          title={t(language, "roomGiftTitle")}
          onClick={() => {
            // 刚 @ 过谁就默认送谁（可换，2026-12-02）
            setGiftPanel({ target: giftTargetOf(lastMentionRef.current), pending: null })
            setGiftNote("")
          }}
        >
          🎁
        </button>
        <button type="submit" disabled={roomClosed || status !== "open" || !draft.trim()}>
          {t(language, "sendBtn")}
        </button>
      </form>

      {/* 房间内送礼弹层（2026-12-01）：上选收礼人（同房真人），下选礼物档位。
          送出后自己的 room_gift 广播就是成功回执（顺手关弹层）。 */}
      {giftPanel && (
        <div
          className="overlay"
          onClick={(e) => {
            if (e.target === e.currentTarget) setGiftPanel(null)
          }}
        >
          <div className="gift-room-panel" role="dialog" aria-label={t(language, "roomGiftTitle")}>
            <div className="panel-top">
              <button
                type="button"
                className="panel-close"
                onClick={() => setGiftPanel(null)}
                aria-label={t(language, "closeBtn")}
              >
                ×
              </button>
              <h2>{t(language, "roomGiftTitle")}</h2>
              <span className="panel-spacer" aria-hidden="true" />
            </div>
            <h3 className="gift-room-sub">{t(language, "roomGiftPickTarget")}</h3>
            <div className="gift-targets">
              {Object.values(members)
                .filter((m) => giftTargetOf(m.userId) !== null)
                .map((m) => (
                  <button
                    key={m.userId}
                    type="button"
                    className={`gift-target${giftPanel.target === m.userId ? " gift-target--on" : ""}`}
                    onClick={() => setGiftPanel({ target: m.userId, pending: null })}
                  >
                    <Avatar avatar={m.avatar} seed={m.userId} label={m.displayName} size={36} />
                    <span className="gift-target-name">{m.displayName}</span>
                  </button>
                ))}
              {Object.values(members).filter((m) => giftTargetOf(m.userId) !== null).length === 0 && (
                <span className="gift-target-empty">{t(language, "emptyRoom")}</span>
              )}
            </div>
            <div className="gift-sheet-options gift-room-options">
              {GIFT_TIERS.map((item) => (
                <button
                  key={item.amount}
                  type="button"
                  className={`gift-cell gift-cell--${item.tone}`}
                  disabled={giftPanel.target === null}
                  onClick={() => setGiftPanel({ target: giftPanel.target, pending: item.amount })}
                >
                  <span className="gift-sheet-item" aria-hidden="true">
                    {item.sym}
                  </span>
                  <span className="gift-sheet-name">{t(language, item.key)}</span>
                  <span className="gift-sheet-price">
                    {item.amount} <StarSym />
                  </span>
                </button>
              ))}
            </div>
            {/* 二次确认（2026-12-04）：选档位后先问一句，确定才上报扣款 */}
            {giftPanel.pending !== null && giftPanel.target !== null && (
              <div className="gift-confirm">
                <p className="gift-confirm-ask">
                  {goldStars(
                    t(language, "giftConfirmAsk", {
                      name: members[giftPanel.target]?.displayName ?? "",
                      item: giftItemOf(language, giftPanel.pending)?.name ?? "",
                      count: String(giftPanel.pending),
                    }),
                  )}
                </p>
                <div className="gift-confirm-row">
                  <button
                    type="button"
                    className="gift-confirm-no"
                    onClick={() => setGiftPanel({ target: giftPanel.target, pending: null })}
                  >
                    {t(language, "giftConfirmNo")}
                  </button>
                  <button
                    type="button"
                    className="gift-confirm-yes"
                    onClick={() => {
                      const { target, pending } = giftPanel
                      if (target === null || pending === null) return
                      setGiftPanel({ target, pending: null })
                      sendRoomGift(target, pending)
                    }}
                  >
                    {t(language, "giftConfirmYes")}
                  </button>
                </div>
              </div>
            )}
            {giftNote && <p className="profile-action-note">{goldStars(giftNote)}</p>}
          </div>
        </div>
      )}

      {/* 礼物横幅（2026-12-01）：全房大字提示，特殊字体样式，6 秒自动消失 */}
      {giftBanner && (
        <div className="gift-banner" key={giftBanner.key} role="status">
          {(() => {
            const item = giftItemOf(language, giftBanner.amount)
            return (
              <>
                <span className="gift-banner-sym" aria-hidden="true">
                  {item ? item.sym : <StarSym />}
                </span>
                <span className="gift-banner-text">
                  {item
                    ? t(language, "roomGiftBanner", {
                        from: giftBanner.fromName,
                        item: item.name,
                        to: giftBanner.toName,
                      })
                    : goldStars(
                        t(language, "inboxGift", {
                          name: giftBanner.fromName,
                          count: String(giftBanner.amount),
                        }),
                      )}
                </span>
              </>
            )
          })()}
        </div>
      )}

      {/* 烟花层（2026-12-01）：🚗100✦ 贵重礼物专属，纯 CSS 粒子，穿透点击 */}
      {fireworks && (
        <div className="fireworks" key={fireworks.key} aria-hidden="true">
          {Array.from({ length: 16 }, (_, i) => (
            <span key={i} className={`firework-p firework-p-${i % 8}`}>
              {i % 2 === 0 ? "✨" : "🎉"}
            </span>
          ))}
        </div>
      )}
    </main>
  )
}
