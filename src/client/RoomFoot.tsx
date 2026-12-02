/**
 * 房间列表条目底部一行（2026-12-01）：左下房主卡（头像/名字/国旗，仅
 * 自建房有 ownerId 时显示）· 中间「共 N 人」（+ 自建房关闭倒计时）·
 * 右下最多 4 个在房成员头像（Room DO 随占用上报的紧凑快照，Avatar 用
 * userId 稳定派生色块，不传头像 dataURL）。官方房无房主，左侧留空。
 * 头像不带 onClick——整个列表条目本身是 <button>，不能嵌套按钮。
 */
import { useEffect, useState } from "react"
import type { RoomMemberChip } from "../shared/roomDirectory"
import { OFFICIAL_ROOM_ADMIN } from "../shared/roomAdmins"
import type { LanguageCode, Room } from "../shared/types"
import { fetchUserProfile } from "./api"
import Avatar from "./Avatar"
import { t } from "./i18n"
import { flagEmoji } from "./profile"

/** 房主档案模块级缓存：跨列表刷新（12 秒轮询）与 Rooms/HomePage 共享。 */
const ownerCache = new Map<string, GlobalProfileLike | null>()

interface GlobalProfileLike {
  displayName: string
  countryCode?: string
  avatar?: string
}

function useOwnerProfile(ownerId?: string): GlobalProfileLike | null {
  const [owner, setOwner] = useState<GlobalProfileLike | null>(
    () => (ownerId ? ownerCache.get(ownerId) ?? null : null),
  )
  useEffect(() => {
    if (!ownerId) return
    const cached = ownerCache.get(ownerId)
    if (cached !== undefined) {
      setOwner(cached)
      return
    }
    // 先占位 null 防止并发重复拉取，成功后才回填缓存
    ownerCache.set(ownerId, null)
    let cancelled = false
    void fetchUserProfile(ownerId).then((profile) => {
      if (cancelled) return
      const like = profile
        ? { displayName: profile.displayName, countryCode: profile.countryCode, avatar: profile.avatar }
        : null
      ownerCache.set(ownerId, like)
      setOwner(like)
    })
    return () => {
      cancelled = true
    }
  }, [ownerId])
  return owner
}

interface RoomFootProps {
  language: LanguageCode
  room: Room
  count: number
  members?: RoomMemberChip[]
}

/**
 * 每分钟跳一次的当前时间戳：关闭倒计时（xx小时后关闭）要逐分钟刷新，
 * 房间列表 12 秒轮询会顺带重渲染，但首页热门房只拉一次，得靠这个 tick。
 */
export function useNowTick(intervalMs = 60_000): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), intervalMs)
    return () => clearInterval(timer)
  }, [intervalMs])
  return now
}

/** 自建房关闭倒计时文案（now 由调用方注入：useNowTick 每分钟跳一次驱动刷新）。 */
export function closesLabel(lang: LanguageCode, closesAt: number, now: number): string {
  const minutes = Math.max(1, Math.ceil((closesAt - now) / 60_000))
  if (minutes < 60) return t(lang, "closesInMinutes", { count: String(minutes) })
  return t(lang, "closesInHours", { count: String(Math.ceil(minutes / 60)) })
}

export default function RoomFoot({ language, room, count, members }: RoomFootProps) {
  const ownerId = room.ownerId
  // 官方房（无房主）：左下角显示本房 AI 管理员（2026-12-02），档案走同一个
  // 全局档案缓存（fetchUserProfile，含审核过的头像）
  const admin = ownerId ? undefined : OFFICIAL_ROOM_ADMIN.get(room.slug)
  const footProfile = useOwnerProfile(ownerId ?? admin?.userId)
  const owner = ownerId ? footProfile : null
  const ownerName = owner?.displayName ?? room.createdByName ?? ""
  const ownerFlag = owner ? flagEmoji(owner.countryCode) : ""
  const adminName = admin ? footProfile?.displayName ?? admin.name : ""

  return (
    // 无房主（官方房）：管理员卡（或「共 N 人」）靠左、成员头像靠右；有房主：房主 | 居中 | 成员。
    // 无房主且无管理员时不渲染空占位——flex gap 会把「共 N 人」顶出 8px，与上方描述错位
    <span className={ownerId || admin ? "room-foot" : "room-foot room-foot--no-owner"}>
      {ownerId ? (
        <span className="room-foot-owner">
          <Avatar avatar={owner?.avatar} seed={ownerId} label={ownerName} size={22} />
          {ownerName ? <span className="room-foot-owner-name">{ownerName}</span> : null}
          {ownerFlag ? <span className="flag">{ownerFlag}</span> : null}
        </span>
      ) : admin ? (
        <span className="room-foot-owner">
          <Avatar avatar={footProfile?.avatar} seed={admin.userId} label={adminName} size={22} />
          {adminName ? <span className="room-foot-owner-name">{adminName}</span> : null}
          {flagEmoji(footProfile?.countryCode || admin.countryCode) ? (
            <span className="flag">{flagEmoji(footProfile?.countryCode || admin.countryCode)}</span>
          ) : null}
          <span className="room-foot-tag">{t(language, "roomAdmin")}</span>
        </span>
      ) : null}
      <span className="room-foot-count">
        {t(language, "occupantsTotal", { count: String(count) })}
      </span>
      <span className="room-foot-people">
        {(members ?? []).map((member) => {
          const flag = flagEmoji(member.countryCode)
          return (
            <span key={member.userId} className="room-person" title={member.displayName}>
              <Avatar seed={member.userId} label={member.displayName} size={20} />
              {flag ? <span className="room-person-flag">{flag}</span> : null}
            </span>
          )
        })}
      </span>
    </span>
  )
}
