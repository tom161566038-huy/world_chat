/**
 * 动态发布页（2026-12-01）：从动态 tab 右上角笔形入口进入的二级页。
 * - 顶栏：左上 × 关闭，右上「发布」（无文字置灰）；文字 + 话题计入 280 上限
 * - 正文输入框 → 配图（逐张添加：一张一入口，最多 4 张，可 × 删除）→
 *   「# 加入话题」输入框 → 「🏠 带上我的房间」（2026-12-01：只列自己建的、
 *   生命期内的自建房，选一个附在帖子上，读者点帖子里的房间条直接进房）
 * - 草稿：点 × 时若内容有变化，询问是否保存到草稿本（localStorage）；
 *   下次打开自动恢复文字 + 话题 + 图片；发布成功后清空草稿
 * - 编辑态（2026-12-02）：我的页动态段点帖子上的笔进入，从原帖回填
 *   正文/话题/配图/房间，保存走 POST /api/feed-edit 更新原帖（不发新帖、
 *   不占每日限额）；编辑态不带草稿逻辑，× 直接返回「我的」页
 * 压缩档与照片墙对齐但更紧（最长边 640 起、≤150k），服务端同样只查形状。
 */
import { useEffect, useRef, useState } from "react"
import type { FeedPost, LanguageCode, MyRoomsEntry, Profile } from "../shared/types"
import { createPost, fetchMyRooms, getVisitorId, updatePost } from "./api"
import { compressImage, displayNameOf, hasCompletedProfile } from "./profile"
import { navigate, tabPath } from "./router"
import { t } from "./i18n"

const TEXT_MAX = 280
const TOPIC_MAX = 20
const IMAGES_MAX = 4
/** 草稿 localStorage 键（文字 + 话题 + 图片 dataURL 整组恢复）。 */
const DRAFT_KEY = "worldchat:feedDraft"
/** 配图压缩档：最长边 640 起、≤150k 字符（发布页专用，比照片墙紧）。 */
const FEED_IMG_COMPRESS = { sizes: [640, 480, 360], qualities: [0.75, 0.6, 0.45], maxChars: 150_000 }

interface FeedDraft {
  text: string
  topic: string
  images: string[]
}

function loadDraft(): FeedDraft {
  try {
    const raw = localStorage.getItem(DRAFT_KEY)
    if (!raw) return { text: "", topic: "", images: [] }
    const parsed = JSON.parse(raw) as Partial<FeedDraft>
    return {
      text: typeof parsed.text === "string" ? parsed.text : "",
      topic: typeof parsed.topic === "string" ? parsed.topic : "",
      images: Array.isArray(parsed.images)
        ? parsed.images.filter((img) => typeof img === "string" && img.startsWith("data:image/")).slice(0, IMAGES_MAX)
        : [],
    }
  } catch {
    return { text: "", topic: "", images: [] }
  }
}

/**
 * 编辑帖的单帖传递（2026-12-02）：模块级暂存（帖子可能带 4 张 dataURL，
 * 塞 sessionStorage 会超限），startPostEdit 存入 + 导航，ComposePage
 * 挂载时 takePostEdit 一次性取走（StrictMode 双渲染安全：只取第一次）。
 */
let pendingEditPost: FeedPost | null = null

export function startPostEdit(post: FeedPost): void {
  pendingEditPost = post
  navigate("/compose")
}

function takePostEdit(): FeedPost | null {
  const post = pendingEditPost
  pendingEditPost = null
  return post
}

export default function ComposePage({
  profile,
}: {
  profile: Profile
}) {
  const lang: LanguageCode = profile.language
  const canPost = hasCompletedProfile(profile)
  // 编辑帖（2026-12-02）：ref 保证 StrictMode 双渲染下只消费一次
  const editingRef = useRef<FeedPost | null | undefined>(undefined)
  if (editingRef.current === undefined) editingRef.current = takePostEdit()
  const editing = editingRef.current
  const saved = useRef(loadDraft()).current
  // 编辑态从原帖回填：正文尾部若拼过「\n#话题」拆回来（拆出的长度超过
  // 话题上限就当没有话题、整段算正文）；配图/房间直接用帖子快照
  const initial = useRef(
    editing
      ? (() => {
          const idx = editing.text.lastIndexOf("\n#")
          const maybeTopic = idx >= 0 ? editing.text.slice(idx + 2) : ""
          const topic = maybeTopic && [...maybeTopic].length <= TOPIC_MAX ? maybeTopic : ""
          return {
            text: topic ? editing.text.slice(0, idx) : editing.text,
            topic,
            images: (editing.images ?? []).slice(0, IMAGES_MAX),
          }
        })()
      : saved,
  ).current
  const savedRef = useRef<FeedDraft>(initial)
  const [text, setText] = useState(initial.text)
  const [topic, setTopic] = useState(initial.topic)
  const [images, setImages] = useState<string[]>(initial.images)
  const [imgBusy, setImgBusy] = useState(false)
  const [imgError, setImgError] = useState(false)
  const [busy, setBusy] = useState(false)
  /** 关闭前草稿询问（内容有变化时弹）。 */
  const [askDraft, setAskDraft] = useState(false)
  /** 附房间（2026-12-01）：候选=我建的、生命期内自建房；选中一个随帖发布。
   *  编辑态（2026-12-02）初始选中=原帖附带房间（快照兜底，房间已过期也显示，
   *  保存时服务端会校验）。 */
  const [myRooms, setMyRooms] = useState<MyRoomsEntry[] | null>(null)
  const [pickedRoom, setPickedRoom] = useState<MyRoomsEntry | null>(() =>
    editing?.room ? { ...editing.room } : null,
  )
  const [roomPickOpen, setRoomPickOpen] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!canPost) return
    let cancelled = false
    fetchMyRooms(getVisitorId()).then((rooms) => {
      if (!cancelled) setMyRooms(rooms ?? [])
    })
    return () => {
      cancelled = true
    }
  }, [canPost])

  // 话题占用的配额：# + 话题 + 换行（发布时拼在正文尾部）
  const topicCost = topic.trim() ? [...("#" + topic.trim())].length + 1 : 0
  const textRoom = Math.max(0, TEXT_MAX - topicCost)
  const canPublish = !busy && text.trim().length > 0

  async function pickImage(file: File | undefined): Promise<void> {
    if (!file || imgBusy || images.length >= IMAGES_MAX) return
    setImgBusy(true)
    setImgError(false)
    const data = await compressImage(file, FEED_IMG_COMPRESS)
    setImgBusy(false)
    if (!data) {
      setImgError(true)
      return
    }
    setImages((prev) => (prev.length >= IMAGES_MAX ? prev : [...prev, data]))
  }

  /** 内容相对「上次存档的草稿」是否有变化（有变化才在关闭时询问）。 */
  function dirty(): boolean {
    return (
      text !== savedRef.current.text ||
      topic !== savedRef.current.topic ||
      images.length !== savedRef.current.images.length ||
      images.some((img, i) => img !== savedRef.current.images[i])
    )
  }

  function saveDraft(): void {
    const draft: FeedDraft = { text, topic, images }
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify(draft))
    } catch {
      // 存不下（超配额）就放弃草稿，不挡返回
    }
    savedRef.current = draft
  }

  /** 发布成功：新帖清草稿回动态列表；编辑保存回「我的」页（入口所在）。 */
  async function publish(): Promise<void> {
    if (!canPublish) return
    setBusy(true)
    const body = text.trim()
    const cleanTopic = topic.trim()
    const finalText = cleanTopic ? `${body}\n#${cleanTopic}` : body
    const result = editing
      ? await updatePost(editing.id, finalText, images, pickedRoom?.slug ?? "")
      : await createPost(finalText, {
          name: displayNameOf(profile),
          ...(profile.countryCode ? { countryCode: profile.countryCode } : {}),
          ...(profile.gender ? { gender: profile.gender } : {}),
          ...(profile.avatar && !profile.avatar.startsWith("data:image/")
            ? { avatar: profile.avatar }
            : {}),
          ...(images.length > 0 ? { images } : {}),
          ...(pickedRoom ? { roomSlug: pickedRoom.slug } : {}),
        })
    setBusy(false)
    if (result.ok) {
      if (!editing) {
        savedRef.current = { text: "", topic: "", images: [] }
        try {
          localStorage.removeItem(DRAFT_KEY)
        } catch {
          // ignore
        }
        navigate(tabPath("feed"))
      } else {
        navigate(tabPath("me"))
      }
    } else {
      // 失败留在本页，发布钮恢复；错误码与发帖规则一致（限流/日限/过滤）
      setAskDraft(false)
    }
  }

  /** 点 ×：编辑态直接回（不带草稿）；无变化或已存档一致 → 直接回；有变化 → 先问草稿。 */
  function requestClose(): void {
    if (editing || !dirty()) {
      navigate(editing ? tabPath("me") : tabPath("feed"))
      return
    }
    setAskDraft(true)
  }

  if (!canPost) {
    return (
      <main className="setup compose-page">
        <div className="page-top page-top--center">
          <h1>{t(lang, "feedSubmitBtn")}</h1>
        </div>
        <p className="feed-guest-hint">
          {t(lang, "feedNeedProfile")}{" "}
          <button type="button" className="link" onClick={() => navigate(tabPath("me"))}>
            {t(lang, "editProfile")}
          </button>
        </p>
      </main>
    )
  }

  return (
    <main className="setup compose-page">
      <div className="compose-top">
        <button
          type="button"
          className="compose-close"
          onClick={requestClose}
          aria-label={t(lang, "closeBtn")}
        >
          ×
        </button>
        <h2 className="compose-title">
          {t(lang, editing ? "composeEditTitle" : "tabFeed")}
        </h2>
        <button
          type="button"
          className="compose-publish"
          disabled={!canPublish}
          onClick={() => void publish()}
        >
          {t(lang, editing ? "composeEditSave" : "feedSubmitBtn")}
        </button>
      </div>

      <textarea
        className="compose-input"
        value={text}
        maxLength={textRoom}
        placeholder={t(lang, "feedComposerPlaceholder")}
        onChange={(e) => {
          const value = e.target.value
          setText(value)
          // 正文里敲 @（2026-12-02）：调出我的房间列表引用（与下方 🏠 入口
          // 同一弹层）；@ 本身不进正文，选中后正文保持干净
          if (value.endsWith("@") && (myRooms?.length ?? 0) > 0) {
            setText(value.slice(0, -1))
            setRoomPickOpen(true)
          }
        }}
        autoFocus
      />

      {/* 配图：缩略图（可删）+ 「下一张」入口；4 张封顶后入口消失 */}
      <div className="compose-imgs">
        {images.map((img, index) => (
          <span className="compose-img-slot" key={`${index}:${img.slice(-16)}`}>
            <img src={img} alt="" />
            <button
              type="button"
              className="compose-img-remove"
              aria-label={t(lang, "photoRemove")}
              onClick={() => setImages((prev) => prev.filter((_, i) => i !== index))}
            >
              ×
            </button>
          </span>
        ))}
        {images.length < IMAGES_MAX && (
          <button
            type="button"
            className="compose-img-add"
            disabled={imgBusy}
            onClick={() => fileRef.current?.click()}
          >
            {imgBusy ? <span className="upload-spin" aria-hidden="true" /> : "+"}
            <span className="compose-img-add-label">{t(lang, "composeAddImage")}</span>
          </button>
        )}
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          hidden
          onChange={(e) => {
            void pickImage(e.target.files?.[0])
            e.target.value = ""
          }}
        />
      </div>
      {imgError && <p className="settings-error">{t(lang, "composeImgFailed")}</p>}

      {/* 话题：发布时拼成 #话题 追加在正文后（占 280 字配额） */}
      <div className="compose-topic">
        <span className="compose-topic-hash" aria-hidden="true">
          #
        </span>
        <input
          value={topic}
          maxLength={TOPIC_MAX}
          placeholder={t(lang, "composeTopicPlaceholder")}
          onChange={(e) => setTopic(e.target.value)}
        />
      </div>

      {/* 附房间（2026-12-01）：有候选房间或已选中（编辑回填）才出Section；
          选中显示带 × 的房间章，点章上的 × 移除。 */}
      {(myRooms === null ? false : myRooms.length > 0) || pickedRoom !== null ? (
        <div className="compose-room">
          {pickedRoom ? (
            <span className="compose-room-chip">
              <span className="compose-room-chip-icon" aria-hidden="true">
                🏠
              </span>
              <span className="compose-room-chip-title">{pickedRoom.title}</span>
              <button
                type="button"
                className="compose-room-chip-remove"
                aria-label={t(lang, "closeBtn")}
                onClick={() => setPickedRoom(null)}
              >
                ×
              </button>
            </span>
          ) : (
            <button
              type="button"
              className="compose-room-add"
              onClick={() => setRoomPickOpen(true)}
            >
              <span aria-hidden="true">🏠</span>
              {t(lang, "composeRoomAdd")}
            </button>
          )}
        </div>
      ) : null}

      {/* 选房弹层：列出我生命期内的自建房，点一条即选中并关闭 */}
      {roomPickOpen && (
        <div className="overlay">
          <div className="compose-room-panel" role="dialog" aria-label={t(lang, "composeRoomPickTitle")}>
            <div className="panel-top">
              <button
                type="button"
                className="panel-close"
                onClick={() => setRoomPickOpen(false)}
                aria-label={t(lang, "closeBtn")}
              >
                ×
              </button>
              <h2>{t(lang, "composeRoomPickTitle")}</h2>
              <span className="panel-spacer" aria-hidden="true" />
            </div>
            {myRooms?.map((room) => (
              <button
                type="button"
                className="compose-room-item"
                key={room.slug}
                onClick={() => {
                  setPickedRoom(room)
                  setRoomPickOpen(false)
                }}
              >
                <span className="compose-room-item-title">{room.title}</span>
                <span className="compose-room-item-time">
                  {new Date(room.closesAt).toLocaleString(lang, {
                    month: "short",
                    day: "numeric",
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* 草稿询问：内容有变化时点 × 才出现 */}
      {askDraft && (
        <div className="overlay">
          <div className="compose-draft-panel" role="dialog" aria-label={t(lang, "composeDraftPrompt")}>
            <p>{t(lang, "composeDraftPrompt")}</p>
            <div className="filter-panel-actions">
              <button
                type="button"
                className="link"
                onClick={() => navigate(tabPath("feed"))}
              >
                {t(lang, "composeDraftLeave")}
              </button>
              <button
                type="button"
                onClick={() => {
                  saveDraft()
                  navigate(tabPath("feed"))
                }}
              >
                {t(lang, "composeDraftSave")}
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  )
}
