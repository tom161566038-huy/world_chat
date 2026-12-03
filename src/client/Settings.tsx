/**
 * 设置面板（游客身份阶段）：随时可改的选填资料——头像、昵称、性别、年龄、
 * 工作、喜好、简介、技能、想找什么样的人、照片墙。不填也能聊天；昵称清空
 * 回到当前语言的游客名（短号不变）。本地档案存 localStorage 并广播给同房间
 * 的人；阶段 18 起保存时同步目录 DO 的全局档案（主页权威展示面）——上传的
 * 新头像经 AI 审核（fail-closed：服务忙则头像暂不更新，文字字段照常保存）。
 * 照片墙 6 槽即选即传（每槽独立接口，覆盖写），不等「保存」按钮。
 */
import { useEffect, useRef, useState } from "react"
import type { GlobalPhoto, LanguageCode, Profile } from "../shared/types"
import { MAX_PHOTOS, MAX_PHOTO_CAPTION_CHARS } from "../shared/profile"
import Avatar from "./Avatar"
import { fetchUserPhotos, getVisitorId, saveMyProfile, savePhoto } from "./api"
import {
  clearInstallPrompt,
  getInstallPrompt,
  subscribeInstallPrompt,
  type InstallPromptEvent,
} from "./installPrompt"
import {
  COUNTRY_CODES,
  compressAvatar,
  compressHero,
  compressImage,
  displayNameOf,
  guestName,
  regionName,
  stripHtml,
} from "./profile"
import { t } from "./i18n"

const GENDER_OPTIONS = ["", "male", "female", "other", "private"] as const

/** 照片墙压缩档：最长边 800px 起、≤300k（与服务端 MAX_PHOTO_CHARS 对齐）。 */
const PHOTO_COMPRESS = { sizes: [800, 640, 480], qualities: [0.8, 0.65, 0.5], maxChars: 300_000 }

function genderOptionLabel(lang: LanguageCode, value: string): string {
  if (value === "male") return t(lang, "genderMale")
  if (value === "female") return t(lang, "genderFemale")
  if (value === "other") return t(lang, "genderOther")
  if (value === "private") return t(lang, "genderPrivate")
  return t(lang, "unsetOption")
}

/** 保存的全局同步结果：正常关闭，或留在面板上给原因。 */
type SaveOutcome = "close" | "rejected" | "busy" | "failed"

export default function Settings({
  profile,
  onSave,
  onClose,
  onResetIdentity,
  allowDeleteAccount = false,
}: {
  profile: Profile
  onSave: (next: Profile) => void
  onClose: () => void
  /** 注销当前身份（重操作）：由 App 层执行——删服务端全局档案 + 换访客 id。 */
  onResetIdentity: () => void
  /**
   * 是否显示「注销账户」（阶段 24）：全局只有「我的 → 设置」打开时为真；
   * 聊天页顶栏打开的设置面板不给注销入口（防误触重操作）。
   */
  allowDeleteAccount?: boolean
}) {
  const lang = profile.language
  /** 注销二次确认弹窗：点「注销账户」只弹出确认框，确认才真注销。 */
  const [resetArmed, setResetArmed] = useState(false)
  /** 添加到主屏幕（2026-12-01 从房间页迁入）：能一键安装时显示安装按钮。 */
  const [installEvent, setInstallEvent] = useState<InstallPromptEvent | null>(getInstallPrompt)
  const [nickname, setNickname] = useState(profile.nickname ?? "")
  const [gender, setGender] = useState(profile.gender ?? "")
  const [age, setAge] = useState(profile.age !== undefined ? String(profile.age) : "")
  const [job, setJob] = useState(profile.job ?? "")
  const [hobbies, setHobbies] = useState(profile.hobbies ?? "")
  const [bio, setBio] = useState(profile.bio ?? "")
  const [skills, setSkills] = useState(profile.skills ?? "")
  const [goals, setGoals] = useState(profile.goals ?? "")
  /** 国家/地区（阶段 18）：空串 = 自动探测；选了就永久覆盖探测结果。 */
  const [country, setCountry] = useState(profile.countrySet ? (profile.countryCode ?? "") : "")
  const [avatar, setAvatar] = useState(profile.avatar ?? "")
  /**
   * 本次新选的背景墙原图（2026-12-02）：与头像同一张照片的高清版，保存时
   * 随头像一起送审+落盘；换回预设色/保存被拒时一并作废。
   */
  const [heroImage, setHeroImage] = useState<string | null>(null)
  const [avatarError, setAvatarError] = useState(false)
  const [ageError, setAgeError] = useState<"invalid" | "too_young" | null>(null)
  const fileRef = useRef<HTMLInputElement | null>(null)
  /** 保存中（全局同步要等 AI 审核，按钮禁用防重复提交）。 */
  const [saving, setSaving] = useState(false)
  /** 同步结果提示：rejected / busy / failed 留在面板上，成功直接关闭。 */
  const [outcome, setOutcome] = useState<SaveOutcome | null>(null)

  /** 照片墙（阶段 18）：6 槽，null = 空。打开时拉一次服务端权威值。 */
  const [photos, setPhotos] = useState<Array<GlobalPhoto | null> | null>(null)
  /** 正在上传/删除的槽（该格图片上转圈）；null = 空闲。 */
  const [busySlot, setBusySlot] = useState<number | null>(null)
  const [photoError, setPhotoError] = useState(false)
  const photoFileRef = useRef<HTMLInputElement | null>(null)
  const uploadSlotRef = useRef(0)

  useEffect(() => {
    let cancelled = false
    fetchUserPhotos(getVisitorId()).then((list) => {
      if (!cancelled) setPhotos(list)
    })
    return () => {
      cancelled = true
    }
  }, [])

  // 浏览器安装事件通常在页面加载早期触发，订阅补抓（与 InstallHint 同款）
  useEffect(() => subscribeInstallPrompt(() => setInstallEvent(getInstallPrompt())), [])

  /** 一键安装（Android/桌面 Chrome）：事件只能 prompt 一次，用完即弃。 */
  async function installApp() {
    if (!installEvent) return
    await installEvent.prompt()
    await installEvent.userChoice.catch(() => null)
    clearInstallPrompt()
    setInstallEvent(null)
  }

  async function pickAvatarFile(file: File | undefined) {
    if (!file) return
    setAvatarError(false)
    // 客户端压缩裁切：头像最长边 ≤192px（约 100KB，免费额度友好）；
    // 同一张照片再压一份 1280px 高清版做主页背景墙（小头像放大会锯齿）
    const [data, hero] = await Promise.all([compressAvatar(file), compressHero(file)])
    if (data) {
      setAvatar(data)
      setHeroImage(hero)
    } else {
      setAvatarError(true)
    }
  }

  async function pickPhotoFile(slot: number, file: File | undefined) {
    if (!file) return
    setPhotoError(false)
    const data = await compressImage(file, PHOTO_COMPRESS)
    if (!data) {
      setPhotoError(true)
      return
    }
    // 乐观插入：压缩完先把图摆进格子（上传圈盖在图上），失败再撤掉
    setPhotos((prev) => {
      const base = prev ?? Array.from({ length: MAX_PHOTOS }, () => null)
      const next = [...base]
      next[slot] = { image: data, updatedAt: Date.now() }
      return next
    })
    setBusySlot(slot)
    const result = await savePhoto(getVisitorId(), slot, data)
    setBusySlot(null)
    if (!result.ok) {
      setPhotos((prev) => {
        const base = prev ?? Array.from({ length: MAX_PHOTOS }, () => null)
        if (base[slot]?.image !== data) return base
        const next = [...base]
        next[slot] = null
        return next
      })
      setPhotoError(true)
    }
  }

  /** 保存单张照片的文字描述（失焦即存）：只传 caption，不动原图。 */
  async function savePhotoCaption(slot: number, text: string) {
    const caption = stripHtml(text).trim().slice(0, MAX_PHOTO_CAPTION_CHARS) || undefined
    const prev = photos?.[slot]
    if (prev && (prev.caption ?? "") === (caption ?? "")) return
    const result = await savePhoto(getVisitorId(), slot, undefined, caption)
    if (result.ok) {
      setPhotos((current) => {
        const base = current ?? Array.from({ length: MAX_PHOTOS }, () => null)
        const next = [...base]
        const photo = next[slot]
        if (!photo) return base
        next[slot] = { ...photo, ...(caption ? { caption } : {}) }
        return next
      })
    } else {
      setPhotoError(true)
    }
  }

  async function removePhoto(slot: number) {
    setBusySlot(slot)
    const result = await savePhoto(getVisitorId(), slot, null)
    setBusySlot(null)
    if (result.ok) {
      setPhotos((prev) => {
        const base = prev ?? Array.from({ length: MAX_PHOTOS }, () => null)
        const next = [...base]
        next[slot] = null
        return next
      })
    } else {
      setPhotoError(true)
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (saving) return
    // 年龄：可空；填写则必须是 13–120 的整数，小于 13 不给保存
    const trimmedAge = age.trim()
    let ageValue: number | undefined
    if (trimmedAge !== "") {
      ageValue = Number(trimmedAge)
      if (!Number.isInteger(ageValue) || ageValue < 13 || ageValue > 120) {
        setAgeError(ageValue < 13 && Number.isFinite(ageValue) ? "too_young" : "invalid")
        return
      }
    }
    setAgeError(null)
    setSaving(true)
    setOutcome(null)
    const next: Profile = {
      ...profile,
      nickname: nickname.trim() ? nickname.trim().slice(0, 20) : undefined,
      gender: gender || undefined,
      age: ageValue,
      job: stripHtml(job).trim().slice(0, 40) || undefined,
      hobbies: stripHtml(hobbies).trim().slice(0, 80) || undefined,
      bio: stripHtml(bio).trim().slice(0, 200) || undefined,
      skills: stripHtml(skills).trim().slice(0, 80) || undefined,
      goals: stripHtml(goals).trim().slice(0, 80) || undefined,
      avatar: avatar || undefined,
      // 手动选了国家就锁定（边缘探测不再覆盖）；选「自动探测」交还探测，
      // 保留已探测到的码，下次刷新 /api/geo 还会更新
      countryCode: country || profile.countryCode,
      countrySet: country ? true : undefined,
    }
    // 同步全局档案（主页权威展示面）：头像新图在这里过 AI 审核。
    // rejected / busy / 网络失败时服务端保留旧头像，本地也回退并提示，
    // 面板不关，让用户知道为什么头像没换成。
    const sync = await saveMyProfile(getVisitorId(), {
      displayName: displayNameOf(next),
      ...(next.countryCode ? { countryCode: next.countryCode } : {}),
      ...(next.gender ? { gender: next.gender } : {}),
      ...(next.age !== undefined ? { age: next.age } : {}),
      ...(next.job ? { job: next.job } : {}),
      ...(next.hobbies ? { hobbies: next.hobbies } : {}),
      ...(next.bio ? { bio: next.bio } : {}),
      ...(next.skills ? { skills: next.skills } : {}),
      ...(next.goals ? { goals: next.goals } : {}),
      // 头像空值也要显式发 ""：服务端 rawAvatar === "" 分支才清旧头像
      // （2026-12-03 修复——之前省略字段导致「恢复默认」清不掉，旧预设色
      // 残留成首字母色块，主页还以为你设过头像不给「上传头像」遮罩）
      avatar: next.avatar ?? "",
      // 背景墙原图（与头像同审同落）：只在本次真选了新头像时才带
      ...(next.avatar && next.avatar.startsWith("data:image/") && heroImage
        ? { heroImage }
        : {}),
    })
    setSaving(false)
    if (!sync.ok) {
      setOutcome("failed")
      return
    }
    if (sync.avatarStatus === "rejected" || sync.avatarStatus === "busy") {
      // 被拒/服务忙：新头像都不落盘，本地回退到旧头像（墙图一并作废）
      setAvatar(profile.avatar ?? "")
      setHeroImage(null)
      onSave({ ...next, avatar: profile.avatar || undefined })
      setOutcome(sync.avatarStatus === "rejected" ? "rejected" : "busy")
      return
    }
    onSave(next)
    onClose()
  }

  /** 头像上传中：保存触发且本次是新图（要走 AI 审核）→ 头像上转圈。 */
  const avatarUploading =
    saving && avatar.startsWith("data:image/") && avatar !== (profile.avatar ?? "")

  const outcomeText =
    outcome === "rejected"
      ? t(lang, "avatarRejected")
      : outcome === "busy"
        ? t(lang, "avatarModerationBusy")
        : outcome === "failed"
          ? t(lang, "profileSyncFailed")
          : null

  const slotList = photos ?? Array.from({ length: MAX_PHOTOS }, () => null)
  const placedCount = slotList.filter((photo) => photo !== null).length
  const firstEmptySlot = slotList.findIndex((photo) => photo === null)

  return (
    <div className="overlay" onClick={onClose} role="presentation">
      <form
        className="settings-panel"
        onClick={(e) => e.stopPropagation()}
        onSubmit={submit}
        role="dialog"
        aria-label={t(lang, "settingsTitle")}
      >
        {/* 弹层统一顶栏（2026-12-01）：左关闭 + 居中标题 */}
        <div className="panel-top">
          <button
            type="button"
            className="panel-close"
            onClick={onClose}
            aria-label={t(lang, "closeBtn")}
          >
            ×
          </button>
          <h2>{t(lang, "settingsTitle")}</h2>
          <span className="panel-spacer" aria-hidden="true" />
        </div>

        {/* 头像圈本身即上传入口（阶段 22）：点头像自然上传，不摆文字按钮；
            已不是默认头像时右侧给「恢复默认」 */}
        <div className="settings-row avatar-row">
          <div className="avatar-editor">
            <div className="avatar-editor-row">
              {/* 上传中（保存触发 AI 审核）：头像本体上盖转圈，防止以为没反应 */}
              <span className="avatar-busy-wrap">
                <span className="profile-avatar-wrap">
                  <Avatar
                    avatar={avatar}
                    seed={getVisitorId()}
                    label={displayNameOf(profile)}
                    size={64}
                    onClick={() => fileRef.current?.click()}
                    title={t(lang, "avatarUpload")}
                  />
                  {/* 没设头像（无真图片）时：底部 1/3 遮罩「上传头像」，
                      点击同样直开文件选择（2026-12-03 用户修订） */}
                  {!(avatar && avatar.startsWith("data:image/")) && (
                    <button
                      type="button"
                      className="avatar-upload-hint"
                      onClick={() => fileRef.current?.click()}
                    >
                      {t(lang, "avatarHintUpload")}
                    </button>
                  )}
                </span>
                {avatarUploading && <span className="upload-spin upload-spin--round" aria-hidden="true" />}
              </span>
              {avatar && (
                <button
                  type="button"
                  className="toggle"
                  onClick={() => {
                    setAvatar("")
                    setHeroImage(null)
                  }}
                >
                  {t(lang, "avatarReset")}
                </button>
              )}
            </div>
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              hidden
              onChange={(e) => {
                void pickAvatarFile(e.target.files?.[0])
                e.target.value = ""
              }}
            />
          </div>
        </div>
        {avatarError && <p className="settings-error">{t(lang, "avatarTooLarge")}</p>}

        {/* 照片墙（阶段 24 编辑态改版）：已传几张就摆几张（带删除 × + 描述框），
            后面只补一个「+」空槽（指向第一个空位），传满 6 张后不再出现空槽。 */}
        <div className="settings-row photo-wall-editor">
          <span className="settings-label">{t(lang, "photoWallLabel")}</span>
          <div className="photo-grid photo-grid--editor">
            {(photos ?? Array.from({ length: MAX_PHOTOS }, () => null))
              .map((photo, index) => ({ photo, index }))
              .filter((entry): entry is { photo: GlobalPhoto; index: number } => entry.photo !== null)
              .map(({ photo, index }) => (
                <div className="photo-slot" key={index}>
                  <button
                    type="button"
                    className="photo-cell photo-cell--remove"
                    onClick={() => void removePhoto(index)}
                    disabled={busySlot !== null}
                    title={t(lang, "photoRemove")}
                  >
                    <img src={photo.image} alt="" />
                    <span aria-hidden="true">×</span>
                    {busySlot === index && <span className="upload-spin" aria-hidden="true" />}
                  </button>
                  <input
                    className="photo-caption-input"
                    defaultValue={photo.caption ?? ""}
                    placeholder={t(lang, "photoCaptionPlaceholder")}
                    maxLength={MAX_PHOTO_CAPTION_CHARS}
                    onBlur={(e) => void savePhotoCaption(index, e.target.value)}
                  />
                </div>
              ))}
            {placedCount < MAX_PHOTOS && (
              <button
                type="button"
                className="photo-cell photo-cell--empty"
                onClick={() => {
                  uploadSlotRef.current = firstEmptySlot
                  photoFileRef.current?.click()
                }}
                disabled={busySlot !== null}
                title={t(lang, "photoAdd")}
              >
                +
              </button>
            )}
          </div>
          <input
            ref={photoFileRef}
            type="file"
            accept="image/*"
            hidden
            onChange={(e) => {
              void pickPhotoFile(uploadSlotRef.current, e.target.files?.[0])
              e.target.value = ""
            }}
          />
        </div>
        {photoError && <p className="settings-error">{t(lang, "photoSaveFailed")}</p>}

        <label className="settings-row">
          <span className="settings-label">{t(lang, "nicknameLabel")}</span>
          <input
            value={nickname}
            onChange={(e) => setNickname(e.target.value)}
            placeholder={guestName(lang, profile.guestSuffix)}
            maxLength={20}
          />
        </label>
        <p className="settings-hint">{t(lang, "nicknameHint", { name: guestName(lang, profile.guestSuffix) })}</p>

        <label className="settings-row">
          <span className="settings-label">{t(lang, "genderLabel")}</span>
          <select value={gender} onChange={(e) => setGender(e.target.value)}>
            {GENDER_OPTIONS.map((value) => (
              <option key={value} value={value}>
                {genderOptionLabel(lang, value)}
              </option>
            ))}
          </select>
        </label>

        <label className="settings-row">
          <span className="settings-label">{t(lang, "countryLabel")}</span>
          <select value={country} onChange={(e) => setCountry(e.target.value)}>
            <option value="">
              {t(lang, "countryAuto")}
              {profile.countryCode ? ` (${regionName(lang, profile.countryCode)})` : ""}
            </option>
            {COUNTRY_CODES.map((code) => (
              <option key={code} value={code}>
                {regionName(lang, code)}
              </option>
            ))}
          </select>
        </label>

        <label className="settings-row">
          <span className="settings-label">{t(lang, "ageLabel")}</span>
          <input
            value={age}
            onChange={(e) => setAge(e.target.value)}
            placeholder={t(lang, "agePlaceholder")}
            inputMode="numeric"
          />
        </label>
        {ageError && (
          <p className="settings-error">
            {t(lang, ageError === "too_young" ? "errAgeTooYoung" : "errAgeInvalid")}
          </p>
        )}

        <label className="settings-row">
          <span className="settings-label">{t(lang, "jobLabel")}</span>
          <input value={job} onChange={(e) => setJob(e.target.value)} maxLength={40} />
        </label>

        <label className="settings-row">
          <span className="settings-label">{t(lang, "hobbiesLabel")}</span>
          <input value={hobbies} onChange={(e) => setHobbies(e.target.value)} maxLength={80} />
        </label>

        <label className="settings-row settings-bio">
          <span className="settings-label">{t(lang, "bioLabel")}</span>
          <textarea value={bio} onChange={(e) => setBio(e.target.value)} maxLength={200} rows={3} />
        </label>

        <label className="settings-row">
          <span className="settings-label">{t(lang, "skillsLabel")}</span>
          <input
            value={skills}
            onChange={(e) => setSkills(e.target.value)}
            placeholder={t(lang, "skillsPlaceholder")}
            maxLength={80}
          />
        </label>

        <label className="settings-row">
          <span className="settings-label">{t(lang, "goalsLabel")}</span>
          <input
            value={goals}
            onChange={(e) => setGoals(e.target.value)}
            placeholder={t(lang, "goalsPlaceholder")}
            maxLength={80}
          />
        </label>

        {outcomeText && (
          <p className="settings-error" role="alert">
            {outcomeText}
          </p>
        )}

        <span className="form-actions">
          <button type="submit" disabled={saving}>
            {saving ? t(lang, "savingBtn") : t(lang, "saveBtn")}
          </button>
          <button type="button" className="link" onClick={onClose}>
            {t(lang, "cancel")}
          </button>
        </span>

        {/* 添加到主屏幕（2026-12-01 从房间页底部迁入）：指引一句 +
            Android/桌面 Chrome 可一键安装；已装成独立窗口时按钮自然消失。 */}
        <div className="settings-reset">
          <p className="settings-install-tip">{t(lang, "installMenuHint")}</p>
          {installEvent && (
            <button type="button" className="settings-install-btn" onClick={() => void installApp()}>
              {t(lang, "installBtn")}
            </button>
          )}
        </div>

        {/* 注销当前身份（阶段 24 收口）：全局只有「我的 → 设置」打开时给入口，
            点击弹出二次确认弹窗，确认才真执行（聊天页顶栏设置面板无此入口）。 */}
        {allowDeleteAccount && (
          <div className="settings-reset">
            <button type="button" className="settings-reset-btn" onClick={() => setResetArmed(true)}>
              {t(lang, "changeIdentity")}
            </button>
          </div>
        )}
      </form>

      {/* 注销二次确认弹窗（2026-12-01 统一样式）：顶部标题+左关闭、中间内容、
          底部横向居中取消/确认。独立于表单之外的全屏遮罩，确认才真注销。 */}
      {resetArmed && (
        <div className="overlay overlay--confirm" onClick={() => setResetArmed(false)} role="presentation">
          <div
            className="confirm-panel"
            onClick={(e) => e.stopPropagation()}
            role="alertdialog"
            aria-label={t(lang, "changeIdentity")}
          >
            <div className="panel-top">
              <button
                type="button"
                className="panel-close"
                onClick={() => setResetArmed(false)}
                aria-label={t(lang, "closeBtn")}
              >
                ×
              </button>
              <h2>{t(lang, "changeIdentity")}</h2>
              <span className="panel-spacer" aria-hidden="true" />
            </div>
            <p className="confirm-text">{t(lang, "resetConfirmText")}</p>
            <div className="confirm-actions">
              <button type="button" className="confirm-cancel" onClick={() => setResetArmed(false)}>
                {t(lang, "cancel")}
              </button>
              <button type="button" className="confirm-ok" onClick={onResetIdentity}>
                {t(lang, "resetConfirmBtn")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
