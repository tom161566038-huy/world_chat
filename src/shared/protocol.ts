/** WebSocket 协议。阶段 2 实现时按此扩展，保持向后兼容的字段名。 */

import type { RoomThemeId } from "./roomThemes"
import type { ChatMessage, LanguageCode, MessageTranslation, RoomMemberProfile } from "./types"

/** 房间背景载荷（阶段 16）：theme = 内置 SVG 场景，image = 房主上传的压缩 dataURL。 */
export interface RoomBackgroundPayload {
  theme?: RoomThemeId
  image?: string
}

/**
 * 随 join / profile 更新上报的档案载荷（游客身份阶段）：全部选填字段，
 * 服务端清洗后按 userId 存一份 RoomMemberProfile 并广播，不嵌进消息。
 */
export interface ProfilePayload {
  displayName: string
  countryCode?: string
  avatar?: string
  gender?: string
  age?: number
  job?: string
  hobbies?: string
  bio?: string
}

export type ClientEvent =
  | {
      type: "join"
      roomId: string
      displayName: string
      language: LanguageCode
      /**
       * 加入时一并上报的档案（游客身份阶段）：头像/国旗/资料卡数据源。
       * 选填，旧客户端不带也能加入（退回纯 senderName 行为）。
       */
      profile?: ProfilePayload
      /**
       * 浏览器本地持久的访客 id（阶段 10 引入、阶段 11 升格为稳定身份）：
       * 校验合法后作为该访客的 userId（消息归属、presence、限流统一），
       * 缺省或非法时服务端退回本连接的临时随机 id。
       */
      visitorId?: string
      /**
       * 重连补拉游标（阶段 11）：客户端已收到的最大消息 seq，
       * 服务端下发 seq 大于它的消息；缺省时回退为「最近 N 条历史」。
       */
      lastSeq?: number
    }
  | { type: "leave"; roomId: string }
  | { type: "send"; roomId: string; text: string; sourceLang: LanguageCode }
  | { type: "report"; messageId?: string; userId?: string; reason: string }
  /**
   * 会话中更新档案（游客身份阶段）：改昵称/头像/国旗/资料字段后尽快广播
   * 给同房间的人；服务端清洗、落存储并广播 member_profile。
   */
  | { type: "profile_update"; profile: ProfilePayload }
  /**
   * 主页访客足迹（阶段 17）：客户端打开别人的资料卡/主页时上报一次，
   * 服务端去重（同一访客 10 分钟内同一目标只记一次）、限流后落存储，
   * 并把「有人看过你」实时通知在线的目标。绝不生成假访客。
   */
  | { type: "visit"; targetId: string }
  /** 拉取自己的主页访客名单（阶段 17）：只发给请求者本人。 */
  | { type: "get_visits" }
  /**
   * 心动（阶段 17）：对同房真人（非 AI、非自己）表达好感。
   * 单向心动绝不通知对方；双向命中时服务端自动创建私密限时房并通知双方。
   */
  | { type: "like"; targetId: string }
  /**
   * 房间内送礼（2026-12-01）：对同房真人送出礼物（🌹5✦/🍫20✦/🚗100✦）。
   * 服务端调目录 DO 真实扣款（余额不足拒），成功才向全房广播 room_gift
   * 横幅——付款与广播都在服务端闭环，客户端无法伪造横幅。
   */
  | { type: "gift"; targetId: string; amount: number }

/**
 * 主页访客条目（阶段 17）：viewer 信息是访问当时的快照（头像/名字随
 * 档案滚动清理也不受影响）。真实访问记录，没有、也不会有假数据。
 */
export interface ProfileVisitEntry {
  viewerId: string
  viewerName: string
  viewerAvatar?: string
  viewerCountryCode?: string
  at: number
}

/**
 * 心动配对的私聊房邀请（阶段 17）：双向命中后系统自动创建的 2 人私密
 * 限时房（24 小时，到期销毁）。withName 是对方的显示名。
 */
export interface MatchRoomInvite {
  slug: string
  title: string
  withName: string
  at: number
}

export type ServerEvent =
  | {
      type: "joined"
      roomId: string
      userId: string
      /**
       * 加入时的房间背景（阶段 16）：theme + 房主上传的图片 dataURL。
       * 选填，旧客户端忽略；图片只随 joined 单发给新加入者。
       */
      background?: RoomBackgroundPayload
      /**
       * 错过 match 事件的补偿（阶段 17）：不在线时错过的相互心动私聊房，
       * 下次进房随 joined 下发一次（服务端随即清掉，不重复打扰）。
       */
      pendingMatch?: MatchRoomInvite
    }
  | { type: "message"; message: ChatMessage; seq: number }
  | {
      type: "history"
      messages: Array<{
        message: ChatMessage
        translation?: MessageTranslation
        /** 消息序号（阶段 11）：客户端记下最大的作为重连补拉游标。 */
        seq: number
      }>
    }
  /** 译文在原文广播后异步送达：只发给需要该目标语言的连接。 */
  | { type: "translation"; translation: MessageTranslation }
  /**
   * 翻译失败信号（阶段 8）：整条 Provider 链都失败时发给对应语言的连接，
   * 前端据此显示「翻译暂时不可用」而不是默默只剩原文。
   */
  | { type: "translation_failed"; messageId: string; targetLang: LanguageCode }
  /**
   * 在房人数（阶段 9）：有人 join/离开/断开时广播给房内所有人，
   * 人数以该房间 DO 当前 WebSocket 会话数为准；新加入的连接也会先收到一条。
   */
  | { type: "presence"; count: number }
  /** 自建房间到点关闭（阶段 9）：收到后不能再发言，服务端随后会断开连接。 */
  | { type: "room_closed" }
  /**
   * 房间主题背景变更（阶段 16）：房主换主题/清主题时广播给房内所有人，
   * theme 缺省 = 清除主题。
   */
  | { type: "room_theme"; theme?: RoomThemeId }
  /**
   * 房间上传背景变更（阶段 16）：房主上传/删除自定义图片时广播；
   * image = 压缩 dataURL 或 null（删除，回落主题或无背景）。
   */
  | { type: "room_background"; image: string | null }
  /**
   * 某人的档案更新/加入（游客身份阶段）：广播给房内所有人；
   * 前端按 userId 缓存，用于消息头像/国旗与资料卡。
   */
  | { type: "member_profile"; member: RoomMemberProfile }
  /**
   * 加入时的档案批量回放：历史消息的发送者 + 当前在房的人，
   * 只发给刚加入的这条连接（补齐历史消息的头像与国旗）。
   */
  | { type: "member_profiles"; members: RoomMemberProfile[] }
  /** 有人看了你的主页（阶段 17）：只发给被看的本人，实时轻提示用。 */
  | { type: "profile_visit"; visit: ProfileVisitEntry }
  /** 自己的主页访客名单（阶段 17）：响应 get_visits，只发给请求者。 */
  | { type: "profile_visits"; visits: ProfileVisitEntry[] }
  /**
   * 心动回执（阶段 17）：只发给心动的人。mutual=false 时对方不会收到
   * 任何通知；mutual=true 时 match 带私聊房邀请（创建失败时 roomFailed）。
   */
  | {
      type: "liked"
      targetId: string
      mutual: boolean
      /** 重复心动已有记录时为真（配对过则 match 再发一次现成的房）。 */
      alreadyLiked?: boolean
      match?: MatchRoomInvite
      roomFailed?: boolean
    }
  /** 相互心动（阶段 17）：推给在线的双方；离线方落 pending，进房补发。 */
  | { type: "match"; match: MatchRoomInvite }
  /**
   * 有人心动了你（阶段 17 审阅修订）：单向心动时发给被心动的人的实时
   * 匿名提示——只说有人，不说是谁（身份在相互心动后才互相公开）。
   */
  | { type: "liked_you" }
  /**
   * 房间内礼物横幅（2026-12-01）：全房广播，前端大字特殊样式展示
   * 「from 送了礼物给 to」；amount 100（🚗小汽车）附加烟花动画。
   * 瞬态事件不落消息历史，重进不回放。
   */
  | {
      type: "room_gift"
      fromId: string
      fromName: string
      toId: string
      toName: string
      amount: number
    }
  | { type: "error"; code: string; message: string }
  | { type: "reported"; ok: true }
