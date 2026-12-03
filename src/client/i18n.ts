/**
 * 界面文案（阶段 8）：所有界面铬按用户语言渲染，支持 zh/en/ja/es/fr。
 * 服务端 error 事件带 code，客户端按 code 映射本地化文案（i18nServerCode），
 * 不直接展示服务端的中文 message。
 * 房间标题/话题也在这里本地化，找不到时退回 src/shared/rooms.ts 的中文原文。
 */
import type { LanguageCode } from "../shared/types"

export const LANGUAGES: Array<{
  code: LanguageCode
  label: string
  htmlLang: string
  /** 界面语言对应国旗（切换器左侧外挂展示，2026-12-01）。 */
  flag: string
}> = [
  { code: "zh", label: "中文", htmlLang: "zh-CN", flag: "🇨🇳" },
  { code: "en", label: "English", htmlLang: "en", flag: "🇺🇸" },
  { code: "ja", label: "日本語", htmlLang: "ja", flag: "🇯🇵" },
  { code: "es", label: "Español", htmlLang: "es", flag: "🇪🇸" },
  { code: "fr", label: "Français", htmlLang: "fr", flag: "🇫🇷" },
]

export function htmlLangOf(code: LanguageCode): string {
  return LANGUAGES.find((l) => l.code === code)?.htmlLang ?? "zh-CN"
}

/** 首次访问时按浏览器语言猜界面语言（zh/en/ja/es/fr），猜不中默认中文。 */
export function detectLanguage(): LanguageCode {
  const codes = LANGUAGES.map((l) => l.code)
  for (const pref of navigator.languages ?? [navigator.language]) {
    const base = pref.toLowerCase().split("-")[0] ?? ""
    if (codes.includes(base)) return base
  }
  return "zh"
}

/** 同语言不翻译，与服务端 sameLanguage 的语义保持一致。 */
export function sameLanguage(a: LanguageCode, b: LanguageCode): boolean {
  return a.toLowerCase() === b.toLowerCase()
}

/** 文档页（隐私/条款）的小节结构。 */
export interface DocSection {
  h: string
  p: string[]
}

interface Strings {
  // 落地页 / 入口
  tagline: string
  pointTranslate: string
  pointFree: string
  pointInstall: string
  landingIntro: string
  landingNote: string
  // 安装到主屏幕（PWA）
  installBtn: string
  installHintText: string
  installIosHint: string
  installMenuHint: string
  howTitle: string
  how1: string
  how2: string
  how3: string
  nameLabel: string
  namePlaceholder: string
  langLabel: string
  continueBtn: string
  enterRoomNote: string // {room}
  // 房间列表
  helloRooms: string // {name}
  /** 首页问候（2026-12-01）：日期 + 欢迎，{date} 已按语言本地化。 */
  homeWelcome: string // {date} {name}
  roomsHeading: string
  createRoomFee: string // {count} 建房扣星币提示
  changeIdentity: string
  /** 注销当前身份（设置面板内）两步确认文案。 */
  resetConfirmText: string
  resetConfirmBtn: string
  copyLink: string
  copied: string
  recentRoomsHeading: string
  // 房间不存在
  notFoundTitle: string
  notFoundBody: string // {room}
  backToRooms: string
  // 页脚
  privacyLink: string
  termsLink: string
  donateCnLink: string
  donateIntlLink: string
  // 聊天
  leave: string
  connected: string
  connecting: string
  reconnecting: string
  offlineBanner: string
  joiningRoom: string
  emptyRoom: string
  inputPlaceholder: string
  mentionEmpty: string
  membersEmpty: string
  sendBtn: string
  showOriginal: string
  hideOriginal: string
  /** 动态帖房间条：房间已过期时点进的提示。 */
  feedRoomExpired: string
  /** 帖子配图网格：超过 3 张时第 3 格盖的「更多」。 */
  feedImagesMore: string
  /** 本帖图片二级页标题。 */
  feedImagesTitle: string
  /** 个人主页动态段：帖子上的笔形编辑钮。 */
  feedEditBtn: string
  showTranslation: string
  hideTranslation: string
  translating: string
  translationFailed: string
  inviteBtn: string
  inviteCopied: string
  report: string
  reportPlaceholder: string
  submitting: string
  submitBtn: string
  cancel: string
  reportDone: string
  reportFailed: string
  retryReport: string
  errReportRateLimited: string
  // 服务端错误码 → 本地化文案
  errBadJson: string
  errNotJoined: string
  errTooLong: string
  errFiltered: string
  errRateLimited: string
  errBadReport: string
  errFallback: string
  // 阶段 9：自建房间 / 在房人数 / 关闭
  userRoomsHeading: string
  createRoom: string
  roomTitleLabel: string
  roomTitlePlaceholder: string
  roomTopicLabel: string
  roomTopicPlaceholder: string
  durationLabel: string
  duration1h: string
  duration3h: string
  duration12h: string
  duration24h: string
  createSubmit: string
  creating: string
  roomCreated: string
  occupants: string // {count}
  occupantsTotal: string // {count} 房间列表底行居中的「共 N 人」
  closesInMinutes: string // {count}
  closesInHours: string // {count}
  errCreateRateLimited: string
  errCreateFull: string
  errCreateInvalid: string
  errCreateFallback: string
  errLoadRooms: string
  roomClosedTitle: string
  roomClosedBody: string
  roomClosedBanner: string
  errRoomClosed: string
  inviteHint: string
  loadingRoom: string
  feedLoading: string
  // 房间主题背景（阶段 16）
  themeLabel: string
  themeDefault: string
  bgChangeBtn: string
  bgUploadLabel: string
  bgUploadNote: string
  bgClearBtn: string
  bgUploading: string
  errCreateFiltered: string
  errBgTooLarge: string
  errBgFormat: string
  errBgForbidden: string
  errBgSave: string
  // 房间名 / 话题（按 slug）
  roomLobbyTitle: string
  roomLobbyTopic: string
  roomTravelTitle: string
  roomTravelTopic: string
  roomFoodTitle: string
  roomFoodTopic: string
  roomLanguageTitle: string
  roomLanguageTopic: string
  // AI 场景房（阶段 15）
  roomEnglishTitle: string
  roomEnglishTopic: string
  roomRoleplayTitle: string
  roomRoleplayTopic: string
  roomSmalltalkTitle: string
  roomSmalltalkTopic: string
  // 游客身份 / 设置 / 资料卡
  settingsBtn: string
  settingsTitle: string
  avatarLabel: string
  avatarUpload: string
  avatarHintUpload: string
  avatarReset: string
  avatarHint: string
  avatarTooLarge: string
  nicknameLabel: string
  nicknameHint: string // {name}
  genderLabel: string
  genderMale: string
  genderFemale: string
  genderOther: string
  genderPrivate: string
  unsetOption: string
  ageLabel: string
  regionLabel: string
  agePlaceholder: string
  errAgeInvalid: string
  errAgeTooYoung: string
  jobLabel: string
  hobbiesLabel: string
  bioLabel: string
  saveBtn: string
  closeBtn: string
  profileCardEmpty: string
  // 用户主页（资料卡上的「查看主页」入口）
  viewProfileHome: string
  profileHomeLocked: string
  backToChat: string
  editProfile: string
  // 缘分与人气（阶段 17）：心动、配对、主页访客、深色主题
  likeBtn: string
  likeDone: string
  crushHint: string
  crushSentNote: string
  crushDupNote: string
  matchTitle: string
  matchBody: string // {name}
  enterMatchRoom: string
  matchRoomFailed: string
  pendingMatchBanner: string // {name}
  visitToast: string // {name}
  likedYouToast: string
  visitorsHeading: string
  visitorsEmpty: string
  // 我的主页 / 全局档案 / 收件箱（阶段 18）
  meBtn: string
  skillsLabel: string
  skillsPlaceholder: string
  goalsLabel: string
  goalsPlaceholder: string
  photoWallLabel: string
  photosMine: string
  photosHis: string
  photosHers: string
  photosTheir: string
  photoAdd: string
  photoRemove: string
  photoCaptionPlaceholder: string
  photoPrev: string
  photoNext: string
  photoSaveFailed: string
  avatarModerationHint: string
  avatarRejected: string
  avatarModerationBusy: string
  profileSyncFailed: string
  savingBtn: string
  inboxTitle: string
  inboxEmpty: string
  inboxVisit: string // {name}
  inboxLikedYou: string
  inboxLikedYouNamed: string // {name}；旧匿名条目仍用 inboxLikedYou
  inboxMatch: string // {name}
  inboxChats: string
  inboxChatWith: string // {name}
  /** 阶段 18 补充：手动设定国家/地区（覆盖边缘自动探测）。 */
  countryLabel: string
  countryAuto: string
  // 五 Tab 大厅 / 星币钱包 / 每日打卡（阶段 19A）
  tabHome: string
  tabBuddies: string
  tabFeed: string
  tabRooms: string
  tabMe: string
  hotRoomsHeading: string
  /** 房间左下角房主卡的角色标签（2026-12-01）。 */
  roomOwner: string
  /** 官方房房卡左下角 AI 管理员的角色标签（2026-12-02）。 */
  roomAdmin: string
  homeEmptyHot: string
  /** 房间卡片人气「火」标志（阶段 20）：有人在房时显示。 */
  hotBadge: string
  starsName: string
  meWalletHeading: string
  checkinTitle: string
  checkinBtn: string // {count}
  checkinClaimed: string
  checkinStreak: string // {count}
  checkinDay: string // {count}
  checkinDay7: string
  errCheckinClaimed: string
  errCheckinFailed: string
  errLoadWallet: string
  buddiesPlaceholderTitle: string
  buddiesPlaceholderBody: string
  feedPlaceholderTitle: string
  feedPlaceholderBody: string
  // 关注体系 / 动态 / 礼物 / 打招呼（阶段 19B）
  buddiesFollowingLabel: string
  buddiesFansLabel: string
  buddiesEmptyFollowing: string
  buddiesEmptyFans: string
  buddiesLoadFailed: string
  unfollowBtn: string
  retryBtn: string
  feedComposerPlaceholder: string
  feedSubmitBtn: string
  composeAddImage: string
  composeTopicPlaceholder: string
  composeRoomAdd: string
  composeRoomPickTitle: string
  composeDraftPrompt: string
  composeDraftSave: string
  composeDraftLeave: string
  composeImgFailed: string
  feedPosted: string
  feedPostReward: string
  feedEmpty: string
  feedEmptyOther: string
  feedLoadFailed: string
  feedDeleteBtn: string
  /** 发布页编辑态：标题与右上保存钮。 */
  composeEditTitle: string
  composeEditSave: string
  actionFollow: string
  actionFollowDone: string
  actionGreet: string
  actionInvite: string
  inviteSent: string
  actionGift: string
  aiBadge: string
  giftTitle: string
  giftBalance: string // {count}
  /** 送礼二次确认（2026-12-04）。 */
  giftConfirmAsk: string // {name} {item} {count}
  giftConfirmYes: string
  giftConfirmNo: string
  giftSent: string
  giftsHeading: string
  giftsEmpty: string
  giftFrom: string // {name} {count}
  giftItemFlower: string
  giftItemCandy: string
  giftItemTeddy: string
  giftItemDiamond: string
  giftItemCrown: string
  giftItemChoco: string
  giftItemCar: string
  giftFromItem: string // {name} {item} {count}
  roomGiftTitle: string
  roomGiftPickTarget: string
  roomGiftSend: string // {item} {count}
  roomGiftBanner: string // {from} {item} {to}
  greetTitle: string
  greetPlaceholder: string
  greetHint: string // {count}
  greetSendBtn: string // {count}
  greetSent: string
  inboxGift: string // {name} {count}
  inboxGiftItem: string // {name} {item} {count}
  inboxGreet: string // {name}
  inboxInvite: string // {name}
  inboxClosing: string // {room}
  inboxPostRemoved: string // {room}
  // 关注体系（2026-12-03）：双方通知 + 粉丝感知 + 黑名单 + 道具栏
  inboxFollowIn: string // {name}
  inboxFollowOut: string // {name}
  inboxFollowPost: string // {name}
  inboxFollowRoom: string // {name}
  inboxFollowJoin: string // {name}
  /** 房间 @ 提及通知（2026-12-04）。 */
  inboxMention: string // {name} {room}
  errFollowBlocked: string
  blockBtn: string
  unblockBtn: string
  propsOpenBtn: string
  propsTitle: string
  propsHint: string
  propsSellBtn: string // {total}
  propsSoldNote: string // {count} {total}
  giftSoldTag: string
  walletGiftSell: string
  errInsufficientBalance: string
  errDailyLimit: string
  greetDupToast: string
  errAlreadyFollowing: string
  // 全站用户列表 + 走马灯（阶段 25）
  discoverTitle: string
  filterAll: string
  filterUnknown: string
  filterTitle: string
  filterReset: string
  filterDone: string
  filterGender: string
  filterCountry: string
  filterAge: string
  ageRange1317: string
  ageRange1824: string
  ageRange2534: string
  ageRange3549: string
  ageRange50p: string
  searchPlaceholder: string
  discoverEmpty: string
  discoverLoadFailed: string
  greetDefaultText: string
  discoverGreetHint: string
  // 我的页 HelloTalk 风改版（阶段 22）
  /** 我的页「我的礼物」统计卡（2026-12-03）：点开即道具栏。 */
  meGiftsCard: string
  meGiftsHint: string
  meFollowingCount: string // {count}
  meFollowersCount: string // {count}
  meStatStreak: string
  meStreakMore: string // {days} {reward}
  meStatLikedYou: string
  meLikedYouHint: string
  likedYouTitle: string
  likedYouIntro: string
  likedYouEmpty: string
  likedYouLoadFailed: string
  meFeedRow: string
  feedNeedProfile: string
  // 我的页/主页统一 Tab 改版（阶段 23）：三 tab + 成就区
  profileTabProfile: string
  profileTabFeed: string
  profileTabAchievements: string
  achStreakLabel: string
  achDaysLabel: string
  achMilestonesHeading: string
  achStarsLabel: string
  achFansLabel: string
  achGreetsLabel: string
  achGiftsLabel: string
  achRewardsHeading: string
  achRewardsEmpty: string
  achMsStreak7: string
  achMsStreak30: string
  achMsDays30: string
  achMsDays100: string
  achMsFans10: string
  achMsFans50: string
  achMsGifts1: string
  achMsGifts10: string
  achMsGreets10: string
  walletCheckin: string
  walletPostBonus: string
  walletGiftSend: string
  walletGiftRecv: string
  walletGreetSend: string
  walletRoomCreate: string
}

const STRINGS: Record<string, Strings> = {
  zh: {
    tagline: "在地球村，遇见和你同频的那个人",
    pointTranslate: "消息自动实时翻译，各看各的母语",
    pointFree: "免费，无需注册，缘分说来就来",
    pointInstall: "可加到手机主屏，像 App 一样用",
    landingIntro:
      "你说你的语言，心意自然能抵达。缘分从不看护照——聊着聊着，也许就遇见那个和你想到一起的人。来看看地球村此刻的心事，你的全球缘分，就从这里开始。",
    landingNote: "免费，不用注册。也可以把网站加到手机主屏，当 App 来用。",
    installBtn: "安装到主屏幕",
    installHintText: "把 WorldChat 加到主屏幕，下次打开更快。",
    installIosHint: "在 Safari 底部点「分享 → 添加到主屏幕」，就能像 App 一样使用。",
    installMenuHint: "在浏览器菜单里选「添加到主屏幕」即可安装。",
    howTitle: "怎么用",
    how1: "选好你的语言就能开始，会自动有一个游客名，随时可在设置里改成自己的昵称。",
    how2: "进入一个话题房间，或打开朋友分享给你的房间链接。",
    how3: "用自己的语言打字。大家看到的是他们自己的语言，点「查看原文」随时能看到对方的原话。",
    nameLabel: "显示名称",
    namePlaceholder: "给自己起个名字",
    langLabel: "我的语言",
    continueBtn: "继续",
    enterRoomNote: "填好后将进入房间「{room}」。",
    helloRooms: "你好，{name}！挑个房间开聊吧。",
    homeWelcome: "{date}，欢迎你，{name}！",
    roomsHeading: "房间",
    createRoomFee: "创建将花费 {count}✦ 星币（打卡、发帖都能免费赚）",
    changeIdentity: "注销账户",
    resetConfirmText: "注销后当前身份、主页资料、收件箱和星币都会清空，无法恢复。确定要换新身份吗？",
    resetConfirmBtn: "确认注销，换新身份",
    copyLink: "复制链接",
    copied: "已复制",
    recentRoomsHeading: "最近去过",
    notFoundTitle: "找不到这个房间",
    notFoundBody: "房间「{room}」不存在，可能链接有误。",
    backToRooms: "回到房间列表",
    privacyLink: "隐私说明",
    termsLink: "服务条款",
    donateCnLink: "支持我们（微信/支付宝）",
    donateIntlLink: "请我们喝杯咖啡（Ko-fi）",
    leave: "← 离开",
    connected: "已连接",
    connecting: "连接中…",
    reconnecting: "重连中…",
    offlineBanner: "连接已断开，正在重新连接…此期间消息发不出去。",
    joiningRoom: "正在进入房间…",
    emptyRoom: "还没有消息，打个招呼吧~",
    inputPlaceholder: "输入消息…",
    mentionEmpty: "房间里没有匹配的人",
    membersEmpty: "房间里目前只有你一个人",
    sendBtn: "发送",
    showOriginal: "查看原文",
    hideOriginal: "收起原文",
    feedRoomExpired: "您要进入的房间已经过期了",
    feedImagesMore: "更多",
    feedImagesTitle: "帖子图片",
    feedEditBtn: "编辑",
    showTranslation: "查看译文",
    hideTranslation: "收起译文",
    translating: "翻译中…",
    translationFailed: "翻译暂时不可用，可点此查看原文",
    inviteBtn: "邀请",
    inviteCopied: "邀请链接已复制",
    report: "举报",
    reportPlaceholder: "举报理由（选填）",
    submitting: "提交中…",
    submitBtn: "提交",
    cancel: "取消",
    reportDone: "已收到举报，感谢反馈",
    reportFailed: "提交失败，请稍后重试",
    retryReport: "重试",
    errReportRateLimited: "举报得太频繁了，请稍后再试",
    errBadJson: "消息格式错误",
    errNotJoined: "请先加入房间",
    errTooLong: "消息太长了，请删减后再发",
    errFiltered: "消息被过滤，请修改后再发",
    errRateLimited: "发得太快啦，歇一歇再发",
    errBadReport: "举报提交失败，请稍后重试",
    errFallback: "出错了，请稍后重试",
    roomLobbyTitle: "大厅",
    roomLobbyTopic: "自由聊天，认识来自世界的朋友",
    roomTravelTitle: "旅行",
    roomTravelTopic: "分享目的地、攻略和路上的故事",
    roomFoodTitle: "美食",
    roomFoodTopic: "聊聊各地好吃的和家常菜",
    roomLanguageTitle: "语言交换",
    roomLanguageTopic: "互相教学，练口语练写作",
    roomEnglishTitle: "英语会话",
    roomEnglishTopic: "和 AI 伙伴 Emma 练日常英语",
    roomRoleplayTitle: "旅行问路",
    roomRoleplayTopic: "和 AI 伙伴 Marco 模拟问路、点餐、住店",
    roomSmalltalkTitle: "轻松闲聊",
    roomSmalltalkTopic: "和 AI 伙伴 Luna 日常闲聊解闷",
    userRoomsHeading: "自建房间",
    createRoom: "创建房间",
    roomTitleLabel: "房间标题",
    roomTitlePlaceholder: "给房间起个名字（1–40 字）",
    roomTopicLabel: "话题（选填）",
    roomTopicPlaceholder: "这个房间聊什么？（最多 80 字）",
    durationLabel: "开放时长",
    duration1h: "1 小时",
    duration3h: "3 小时",
    duration12h: "12 小时",
    duration24h: "24 小时",
    createSubmit: "创建",
    creating: "创建中…",
    roomCreated: "房间创建好了！到点关闭前都可以聊，把链接发给朋友吧：",
    occupants: "{count} 人在房",
    occupantsTotal: "共{count}人",
    closesInMinutes: "{count} 分钟后关闭",
    closesInHours: "{count} 小时后关闭",
    errCreateRateLimited: "创建太频繁了，一小时后再试",
    errCreateFull: "自建房间太多啦，等现有房间关闭后再创建",
    errCreateInvalid: "填写的内容不合适，改一下再创建",
    errCreateFallback: "创建失败，请稍后重试",
    errLoadRooms: "房间列表加载失败，稍后会自动重试",
    roomClosedTitle: "房间已关闭",
    roomClosedBody: "这个房间到点关闭了，去房间列表看看别的房间吧。",
    roomClosedBanner: "房间已关闭，不能再发言。",
    errRoomClosed: "房间已关闭",
    inviteHint: "只有你一个人？复制邀请链接，叫朋友进来聊吧。",
    loadingRoom: "正在打开房间…",
    feedLoading: "动态加载中…",
    themeLabel: "房间背景",
    themeDefault: "默认（无背景）",
    bgChangeBtn: "背景",
    bgUploadLabel: "上传自定义图片",
    bgUploadNote:
      "请上传适宜图片（风景、插画等），禁止色情、暴力或政治敏感内容；房间关闭后图片自动删除。",
    bgClearBtn: "恢复默认背景",
    bgUploading: "背景上传中…",
    errCreateFiltered: "标题或话题包含疑似垃圾内容，请修改后重试",
    errBgTooLarge: "图片太大了，换一张或裁小一点试试",
    errBgFormat: "图片处理失败，请换一张试试",
    errBgForbidden: "只有房主可以修改房间背景",
    errBgSave: "背景保存失败，请稍后重试",
    settingsBtn: "我的",
    settingsTitle: "我的主页",
    avatarLabel: "头像",
    avatarUpload: "上传图片",
    avatarHintUpload: "上传头像",
    avatarReset: "恢复默认",
    avatarHint: "上传的图片会自动压到 192px、约 100KB 以内；不选就用系统为你的身份生成的色块头像。",
    avatarTooLarge: "图片太大或处理失败，换一张试试",
    nicknameLabel: "昵称",
    nicknameHint: "留空就用当前语言的游客名：{name}",
    genderLabel: "性别",
    genderMale: "男",
    genderFemale: "女",
    genderOther: "其他",
    genderPrivate: "不愿透露",
    unsetOption: "不填",
    ageLabel: "年龄",
    regionLabel: "所在地",
    agePlaceholder: "13–120，选填",
    errAgeInvalid: "年龄需要是 13–120 的整数",
    errAgeTooYoung: "未满 13 岁不能使用本服务",
    jobLabel: "工作",
    hobbiesLabel: "喜好",
    bioLabel: "简介",
    saveBtn: "保存",
    closeBtn: "关闭",
    profileCardEmpty: "这位朋友还没有填写资料。",
    viewProfileHome: "查看主页",
    profileHomeLocked: "暂时无法查看主页",
    backToChat: "返回聊天",
    editProfile: "编辑资料",
    likeBtn: "心动",
    likeDone: "已心动",
    crushHint: "心动＝悄悄喜欢 TA：TA 会收到提示，并实名进 TA 的「心动你的人」列表；如果 TA 也心动你，会自动配对开一个只有你们两人的 24 小时私聊房。",
    crushSentNote: "心动已送达",
    crushDupNote: "已经心动过 TA 啦",
    matchTitle: "相互心动了！",
    matchBody: "你和{name}心动了彼此。开一个只有你们两个人的私密房间，聊 24 小时，到期自动销毁。",
    enterMatchRoom: "进入私聊",
    matchRoomFailed: "配对成功，但私聊房间创建失败（房间数已满），稍后再试",
    pendingMatchBanner: "你和{name}相互心动了，私聊房还开着（24 小时内有效）。",
    visitToast: "{name} 看过你的主页",
    likedYouToast: "有人对你心动了",
    visitorsHeading: "最近看过你的人",
    visitorsEmpty: "还没有人看过你的主页。去房间里打个招呼吧。",
    countryLabel: "国家/地区",
    countryAuto: "自动探测",
    tabHome: "首页",
    tabBuddies: "搭子",
    tabFeed: "动态",
    tabRooms: "房间",
    tabMe: "我的",
    hotRoomsHeading: "热门房间",
    roomOwner: "房主",
    roomAdmin: "管理员",
    homeEmptyHot: "现在还没拉到热门房间，去房间 tab 看看吧。",
    hotBadge: "火",
    starsName: "星币",
    meWalletHeading: "我的星币",
    checkinTitle: "每日打卡",
    checkinBtn: "打卡领 {count} ✦",
    checkinClaimed: "今天已打卡",
    checkinStreak: "连续 {count} 天",
    checkinDay: "第 {count} 天",
    checkinDay7: "第 7 天",
    errCheckinClaimed: "今天的星币已经领过啦。",
    errCheckinFailed: "打卡没成功，请稍后再试。",
    errLoadWallet: "星币钱包没加载出来，请稍后重试。",
    buddiesPlaceholderTitle: "搭子还在路上",
    buddiesPlaceholderBody: "这里以后能帮你找到聊得来的搭子。现在还在搭，先去房间和大家聊聊吧。",
    feedPlaceholderTitle: "动态还在路上",
    feedPlaceholderBody: "这里以后能看到大家的近况动态。现在还在搭，先去房间冒个泡。",
    buddiesFollowingLabel: "我关注的",
    buddiesFansLabel: "关注我的",
    buddiesEmptyFollowing: "还没有关注的人。看到聊得来的，去对方主页点「关注」吧。",
    buddiesEmptyFans: "还没有人来关注你。多在房间里聊天、发动态，会有人来找你的。",
    buddiesLoadFailed: "列表没拉到。",
    unfollowBtn: "取关",
    retryBtn: "重试",
    feedComposerPlaceholder: "说点什么吧（最多 280 字）…",
    feedSubmitBtn: "发布",
    composeAddImage: "添加图片",
    composeTopicPlaceholder: "加入话题（如：美食）",
    composeRoomAdd: "带上我的房间",
    composeRoomPickTitle: "选择要带上的房间",
    composeDraftPrompt: "内容还没发布，要保存到草稿本吗？",
    composeDraftSave: "保存草稿",
    composeDraftLeave: "不保存",
    composeImgFailed: "这张图片处理失败，换一张试试",
    feedPosted: "已发布",
    feedPostReward: "已发布，奖励 +2 ✦（每日前 3 帖）",
    feedEmpty: "还没有动态。发第一帖吧。",
    feedEmptyOther: "此用户还没有动态。",
    feedLoadFailed: "动态没拉到。",
    feedDeleteBtn: "删除",
    composeEditTitle: "编辑动态",
    composeEditSave: "保存",
    actionFollow: "关注",
    actionFollowDone: "已关注",
    actionGreet: "打招呼",
    actionInvite: "邀请",
    inviteSent: "已发出房间邀请",
    actionGift: "送礼",
    aiBadge: "AI 管理员",
    giftTitle: "送礼物",
    giftBalance: "我的余额：{count} ✦",
    giftConfirmAsk: "确定送出{item}（{count}✦）给 {name} 吗？",
    giftConfirmYes: "确定送出",
    giftConfirmNo: "再想想",
    giftSent: "已送出，礼物放进了对方的道具栏",
    giftsHeading: "收到的礼物",
    giftsEmpty: "还没收到过礼物。",
    giftFrom: "{name} 送了 {count} ✦",
    giftItemFlower: "小花",
    giftItemCandy: "棒棒糖",
    giftItemTeddy: "小熊玩偶",
    giftItemDiamond: "钻石",
    giftItemCrown: "王冠",
    giftItemChoco: "巧克力",
    giftItemCar: "小汽车",
    giftFromItem: "{name} 送了你一份 {item}（{count} ✦）",
    roomGiftTitle: "送个礼物",
    roomGiftPickTarget: "选择收礼的人",
    roomGiftSend: "送出 {item}（{count} ✦）",
    roomGiftBanner: "{from} 送了 {item} 给 {to}！",
    greetTitle: "打个招呼",
    greetPlaceholder: "附一句话介绍自己（最多 60 字）",
    greetHint: "发起花 {count} ✦，对方回应免费；回应后开一个只有你们两人的 24 小时私聊房。",
    greetSendBtn: "发送（花 {count} ✦）",
    greetSent: "已送达对方的收件箱，等 TA 回应吧",
    inboxGift: "{name} 送了你 {count} ✦",
    inboxGiftItem: "{name} 送了你 {item}，可在道具栏卖出换 {count}✦",
    inboxGreet: "{name} 向你打招呼",
    inboxInvite: "{name} 邀请你进 TA 的房间",
    inboxClosing: "你的房间「{room}」还有 5 分钟即将关闭",
    inboxPostRemoved: "你的房间「{room}」已过期，附带该房间的动态已移除",
    inboxFollowIn: "{name} 关注了你",
    inboxFollowOut: "你已关注 {name}",
    inboxFollowPost: "你关注的 {name} 发布了新动态",
    inboxFollowRoom: "你关注的 {name} 开了新房间，点击进入",
    inboxFollowJoin: "你关注的 {name} 进入了房间，点击围观",
    inboxMention: "{name} 在「{room}」@了你",
    errFollowBlocked: "对方已不允许被关注",
    blockBtn: "不允许关注",
    unblockBtn: "允许关注",
    meGiftsCard: "我的礼物",
    meGiftsHint: "点开道具栏，礼物按原价卖出换星币",
    propsOpenBtn: "道具栏",
    propsTitle: "道具栏",
    propsHint: "收到的礼物都在这里，按原价卖出换成星币",
    propsSellBtn: "卖出 +{total}✦",
    propsSoldNote: "已卖出 {count} 件，到账 {total}✦",
    giftSoldTag: "已卖出",
    walletGiftSell: "卖出礼物",
    errInsufficientBalance: "星币不够，先去首页打卡领星币吧",
    errDailyLimit: "今天的发帖数用完了（每天 5 帖），明天再来",
    greetDupToast: "今天已经打过招呼啦，明天再来吧。",
    errAlreadyFollowing: "已经关注过 TA 了",
    discoverTitle: "搭子",
    filterAll: "全部",
    filterUnknown: "未知",
    filterDone: "完成",
    filterReset: "重置",
    filterTitle: "筛选",
    filterGender: "性别",
    filterCountry: "国家/地区",
    filterAge: "年龄",
    ageRange1317: "13-17 岁",
    ageRange1824: "18-24 岁",
    ageRange2534: "25-34 岁",
    ageRange3549: "35-49 岁",
    ageRange50p: "50 岁以上",
    searchPlaceholder: "搜索昵称或 ID，支持模糊匹配",
    discoverEmpty: "没有符合条件的用户。",
    discoverLoadFailed: "列表没拉到。",
    greetDefaultText: "你好，交个朋友吧！",
    discoverGreetHint: "打招呼花 5 ✦，对方回应后开私聊房",
    meFollowingCount: "{count} 正在关注",
    meFollowersCount: "{count} 粉丝",
    meStatStreak: "连续登录天数",
    meStreakMore: "还需{days}天获得{reward}✦",
    meStatLikedYou: "心动你的人",
    meLikedYouHint: "点开看是谁心动你",
    likedYouTitle: "心动你的人",
    likedYouIntro: "这些人心动了你——心动回去就能配对开聊",
    likedYouEmpty: "还没有人心动你，去房间里多聊聊吧",
    likedYouLoadFailed: "心动列表加载失败",
    meFeedRow: "动态",
    feedNeedProfile: "完善个人资料后才能发动态，现在可以先浏览。",
    profileTabProfile: "个人档案",
    profileTabFeed: "动态",
    profileTabAchievements: "成就",
    achStreakLabel: "连续打卡",
    achDaysLabel: "累计打卡",
    achMilestonesHeading: "里程碑",
    achStarsLabel: "星币",
    achFansLabel: "粉丝",
    achGreetsLabel: "收到的招呼",
    achGiftsLabel: "收到的礼物",
    achRewardsHeading: "奖励",
    achRewardsEmpty: "还没有记录，去首页打卡领星币吧",
    achMsStreak7: "连续打卡 7 天",
    achMsStreak30: "连续打卡 30 天",
    achMsDays30: "累计打卡 30 天",
    achMsDays100: "累计打卡 100 天",
    achMsFans10: "粉丝 10 人",
    achMsFans50: "粉丝 50 人",
    achMsGifts1: "收到第一份礼物",
    achMsGifts10: "收到 10 份礼物",
    achMsGreets10: "收到 10 次招呼",
    walletCheckin: "每日打卡",
    walletPostBonus: "发帖奖励",
    walletGiftSend: "送出礼物",
    walletGiftRecv: "收到礼物",
    walletGreetSend: "发起招呼",
    walletRoomCreate: "创建房间",
    meBtn: "我的",
    skillsLabel: "技能",
    skillsPlaceholder: "一句话介绍你能做什么",
    goalsLabel: "想找的人",
    goalsPlaceholder: "你想认识什么样的人",
    photoWallLabel: "照片墙",
    photosTheir: "TA 的照片",
    photosHers: "她的照片",
    photosHis: "他的照片",
    photosMine: "我的照片",
    photoAdd: "添加照片",
    photoRemove: "删除这张照片",
    photoCaptionPlaceholder: "写一句描述…",
    photoPrev: "上一张",
    photoNext: "下一张",
    photoSaveFailed: "照片没保存上，请重试。",
    avatarModerationHint: "上传的头像会经 AI 自动审核，通过后全局可见。",
    avatarRejected: "头像未通过审核，已保留原头像；其他资料已保存。",
    avatarModerationBusy: "审核服务暂时不可用，头像稍后再试；其他资料已保存。",
    profileSyncFailed: "资料同步失败，请检查网络后重试。",
    savingBtn: "保存中…",
    inboxTitle: "通知",
    inboxEmpty: "还没有通知。有人看你的主页或心动你时会出现在这里。",
    inboxVisit: "{name} 看过你的主页",
    inboxLikedYou: "有人心动了你（匿名）",
    inboxLikedYouNamed: "{name} 对你心动了",
    inboxMatch: "你和 {name} 相互心动了！",
    inboxChats: "私聊",
    inboxChatWith: "和 {name} 的私聊房",
  },
  en: {
    tagline: "Meet the one on your wavelength, somewhere on Earth",
    pointTranslate: "Messages translate in real time — everyone reads in their own language",
    pointFree: "Free, no sign-up — let serendipity do the rest",
    pointInstall: "Add it to your home screen and use it like an app",
    landingIntro:
      "Speak your language — your heart still comes through. Serendipity never checks passports: keep chatting, and you might meet someone who thinks just like you. Come see what the world is feeling right now. Your story could start here.",
    landingNote: "It's free, and you don't need an account. You can also add it to your phone's home screen.",
    installBtn: "Install to home screen",
    installHintText: "Add WorldChat to your home screen — it opens faster next time.",
    installIosHint: "In Safari, tap Share → “Add to Home Screen” to use it like an app.",
    installMenuHint: "Use your browser menu's “Add to Home screen” to install.",
    howTitle: "How it works",
    how1: "Pick your language and jump in — you get a guest name and can set your own nickname anytime in Settings.",
    how2: "Join a topic room, or open a room link a friend shared with you.",
    how3: "Type in your own language. Everyone reads in theirs, and “Show original” reveals what the other person actually wrote.",
    nameLabel: "Display name",
    namePlaceholder: "Pick a name for yourself",
    langLabel: "My language",
    continueBtn: "Continue",
    enterRoomNote: "You'll join “{room}” after this.",
    helloRooms: "Hi, {name}! Pick a room and start chatting.",
    homeWelcome: "Welcome, {name}! Today is {date}.",
    roomsHeading: "Rooms",
    createRoomFee: "Creating costs {count}✦ stars (earn them free via check-ins and posts)",
    changeIdentity: "Delete account",
    resetConfirmText: "Resetting clears this identity — profile, home page, inbox and stars are wiped for good. Continue with a new identity?",
    resetConfirmBtn: "Confirm reset",
    copyLink: "Copy link",
    copied: "Copied",
    recentRoomsHeading: "Recently visited",
    notFoundTitle: "Room not found",
    notFoundBody: "The room “{room}” doesn't exist — the link may be wrong.",
    backToRooms: "Back to rooms",
    privacyLink: "Privacy",
    termsLink: "Terms",
    donateCnLink: "Support us (WeChat/Alipay)",
    donateIntlLink: "Buy us a coffee (Ko-fi)",
    leave: "← Leave",
    connected: "Connected",
    connecting: "Connecting…",
    reconnecting: "Reconnecting…",
    offlineBanner: "Connection lost, reconnecting… You can't send messages right now.",
    joiningRoom: "Entering the room…",
    emptyRoom: "No messages yet — say hi!",
    inputPlaceholder: "Type a message…",
    mentionEmpty: "No one in the room matches",
    membersEmpty: "You're the only one in the room right now",
    sendBtn: "Send",
    showOriginal: "Show original",
    hideOriginal: "Hide original",
    feedRoomExpired: "The room you're trying to join has expired",
    feedImagesMore: "More",
    feedImagesTitle: "Post photos",
    feedEditBtn: "Edit",
    showTranslation: "Show translation",
    hideTranslation: "Hide translation",
    translating: "Translating…",
    translationFailed: "Translation unavailable — tap to view the original",
    inviteBtn: "Invite",
    inviteCopied: "Invite link copied",
    report: "Report",
    reportPlaceholder: "Reason (optional)",
    submitting: "Submitting…",
    submitBtn: "Submit",
    cancel: "Cancel",
    reportDone: "Report received — thank you",
    reportFailed: "Failed to submit, please try again",
    retryReport: "Retry",
    errReportRateLimited: "You're reporting too often, please wait a bit",
    errBadJson: "Malformed message",
    errNotJoined: "Join the room first",
    errTooLong: "Message too long, please shorten it",
    errFiltered: "Message blocked by the filter, please rephrase",
    errRateLimited: "You're sending too fast — take a short break",
    errBadReport: "Could not submit the report, please try again",
    errFallback: "Something went wrong, please retry",
    roomLobbyTitle: "Lobby",
    roomLobbyTopic: "Free chat — meet people from around the world",
    roomTravelTitle: "Travel",
    roomTravelTopic: "Destinations, tips and stories from the road",
    roomFoodTitle: "Food",
    roomFoodTopic: "Local dishes, street food and home cooking",
    roomLanguageTitle: "Language Exchange",
    roomLanguageTopic: "Teach each other — practice speaking and writing",
    roomEnglishTitle: "English practice",
    roomEnglishTopic: "Practice everyday English with AI partner Emma",
    roomRoleplayTitle: "Travel role-play",
    roomRoleplayTopic: "Directions, dining and hotels with AI partner Marco",
    roomSmalltalkTitle: "Small talk",
    roomSmalltalkTopic: "Light everyday chat with AI partner Luna",
    userRoomsHeading: "Community rooms",
    createRoom: "Create a room",
    roomTitleLabel: "Room title",
    roomTitlePlaceholder: "Name your room (1–40 characters)",
    roomTopicLabel: "Topic (optional)",
    roomTopicPlaceholder: "What is this room about? (up to 80 characters)",
    durationLabel: "Open for",
    duration1h: "1 hour",
    duration3h: "3 hours",
    duration12h: "12 hours",
    duration24h: "24 hours",
    createSubmit: "Create",
    creating: "Creating…",
    roomCreated: "Your room is ready! Share the link with friends — it stays open until closing time:",
    occupants: "{count} in room",
    occupantsTotal: "{count} here",
    closesInMinutes: "Closes in {count} min",
    closesInHours: "Closes in {count} h",
    errCreateRateLimited: "Creating too often — try again in an hour",
    errCreateFull: "Too many open rooms right now; try again after some close",
    errCreateInvalid: "Please adjust the fields and try again",
    errCreateFallback: "Could not create the room, please retry",
    errLoadRooms: "Couldn't load rooms — retrying automatically",
    roomClosedTitle: "Room closed",
    roomClosedBody: "This room reached its closing time. Check the room list for others.",
    roomClosedBanner: "This room has closed — you can no longer send messages.",
    errRoomClosed: "Room closed",
    inviteHint: "All alone here? Copy the invite link and bring a friend in.",
    loadingRoom: "Opening the room…",
    feedLoading: "Loading posts…",
    themeLabel: "Room background",
    themeDefault: "Default (none)",
    bgChangeBtn: "Background",
    bgUploadLabel: "Upload custom image",
    bgUploadNote:
      "Please upload suitable images (landscapes, illustrations, etc.). Pornographic, violent, or politically sensitive content is not allowed; the image is deleted automatically when the room closes.",
    bgClearBtn: "Reset background",
    bgUploading: "Uploading background…",
    errCreateFiltered: "The title or topic looks like spam — please revise and retry",
    errBgTooLarge: "That image is too large — try a smaller or cropped one",
    errBgFormat: "Couldn't process that image — please try another",
    errBgForbidden: "Only the room creator can change the background",
    errBgSave: "Couldn't save the background, please retry",
    settingsBtn: "Me",
    settingsTitle: "My profile",
    avatarLabel: "Avatar",
    avatarUpload: "Upload image",
    avatarHintUpload: "Set avatar",
    avatarReset: "Use default",
    avatarHint: "Uploaded images are compressed to 192px and about 100KB; otherwise a color-block avatar is generated for your identity.",
    avatarTooLarge: "Image too large or failed to process — try another one",
    nicknameLabel: "Nickname",
    nicknameHint: "Leave empty to use the guest name for your language: {name}",
    genderLabel: "Gender",
    genderMale: "Male",
    genderFemale: "Female",
    genderOther: "Other",
    genderPrivate: "Prefer not to say",
    unsetOption: "Not set",
    ageLabel: "Age",
    regionLabel: "Location",
    agePlaceholder: "13–120, optional",
    errAgeInvalid: "Age must be an integer between 13 and 120",
    errAgeTooYoung: "You must be at least 13 to use this service",
    jobLabel: "Work",
    hobbiesLabel: "Hobbies",
    bioLabel: "About me",
    saveBtn: "Save",
    closeBtn: "Close",
    profileCardEmpty: "This person hasn't filled in their profile yet.",
    viewProfileHome: "View profile",
    profileHomeLocked: "The profile page isn't available right now.",
    backToChat: "Back to chat",
    editProfile: "Edit profile",
    likeBtn: "Crush",
    likeDone: "Crushed",
    crushHint: "A crush tells them you like them: they get a nudge and your name lands in their \"liked by\" list. If they crush you back, you match instantly and a private room just for you two opens for 24 hours.",
    crushSentNote: "Crush sent",
    crushDupNote: "You already crushed on them",
    matchTitle: "It's mutual!",
    matchBody: "You and {name} liked each other. A private room just for the two of you is open for 24 hours — then it's deleted automatically.",
    enterMatchRoom: "Open private chat",
    matchRoomFailed: "It's mutual, but the private room couldn't be created (room limit reached). Try again later.",
    pendingMatchBanner: "You and {name} liked each other! Your private room is still open (valid for 24 hours).",
    visitToast: "{name} viewed your profile",
    likedYouToast: "Someone has a crush on you",
    visitorsHeading: "Recent profile visitors",
    visitorsEmpty: "No profile visitors yet. Go say hi in a room!",
    countryLabel: "Country/Region",
    countryAuto: "Auto-detect",
    tabHome: "Home",
    tabBuddies: "Buddies",
    tabFeed: "Feed",
    tabRooms: "Rooms",
    tabMe: "Me",
    hotRoomsHeading: "Hot rooms",
    roomOwner: "Host",
    roomAdmin: "Admin",
    homeEmptyHot: "Couldn't load hot rooms right now — check the Rooms tab.",
    hotBadge: "Hot",
    starsName: "Stars",
    meWalletHeading: "My Stars",
    checkinTitle: "Daily check-in",
    checkinBtn: "Claim {count} ✦",
    checkinClaimed: "Claimed today",
    checkinStreak: "{count}-day streak",
    checkinDay: "Day {count}",
    checkinDay7: "Day 7",
    errCheckinClaimed: "You've already claimed today's Stars.",
    errCheckinFailed: "Check-in failed. Please try again later.",
    errLoadWallet: "Couldn't load your Stars wallet. Please try again later.",
    buddiesPlaceholderTitle: "Buddies are on the way",
    buddiesPlaceholderBody: "This is where you'll find chat buddies who click with you. Still being built — say hi in the rooms for now.",
    feedPlaceholderTitle: "Feed is on the way",
    feedPlaceholderBody: "This is where you'll see what everyone is up to. Still being built — drop by a room for now.",
    buddiesFollowingLabel: "Following",
    buddiesFansLabel: "Followers",
    buddiesEmptyFollowing: "No one yet. When you meet someone you click with, hit \"Follow\" on their profile.",
    buddiesEmptyFans: "No followers yet. Chat in rooms and post updates — people will find you.",
    buddiesLoadFailed: "Couldn't load the list.",
    unfollowBtn: "Unfollow",
    retryBtn: "Retry",
    feedComposerPlaceholder: "Say something (up to 280 characters)…",
    feedSubmitBtn: "Post",
    composeAddImage: "Add photo",
    composeTopicPlaceholder: "Add a topic (e.g. food)",
    composeRoomAdd: "Attach one of my rooms",
    composeRoomPickTitle: "Pick a room to attach",
    composeDraftPrompt: "Not posted yet — save to drafts?",
    composeDraftSave: "Save draft",
    composeDraftLeave: "Discard",
    composeImgFailed: "Couldn't process that photo — try another one",
    feedPosted: "Posted",
    feedPostReward: "Posted — earned +2 ✦ (first 3 posts each day)",
    feedEmpty: "No posts yet. Be the first to share something.",
    feedEmptyOther: "This user hasn't posted yet.",
    feedLoadFailed: "Couldn't load the feed.",
    feedDeleteBtn: "Delete",
    composeEditTitle: "Edit post",
    composeEditSave: "Save",
    actionFollow: "Follow",
    actionFollowDone: "Following",
    actionGreet: "Say hi",
    actionInvite: "Invite",
    inviteSent: "Room invite sent",
    actionGift: "Send a gift",
    aiBadge: "AI Admin",
    giftTitle: "Send a gift",
    giftBalance: "My balance: {count} ✦",
    giftConfirmAsk: "Send {item} ({count}✦) to {name}?",
    giftConfirmYes: "Send it",
    giftConfirmNo: "Not now",
    giftSent: "Sent — the gift is now in their items",
    giftsHeading: "Gifts received",
    giftsEmpty: "No gifts yet.",
    giftFrom: "{name} sent {count} ✦",
    giftItemFlower: "Flower",
    giftItemCandy: "Candy",
    giftItemTeddy: "Teddy bear",
    giftItemDiamond: "Diamond",
    giftItemCrown: "Crown",
    giftItemChoco: "Chocolate",
    giftItemCar: "Car",
    giftFromItem: "{name} sent you a {item} ({count} ✦)",
    roomGiftTitle: "Send a gift",
    roomGiftPickTarget: "Choose who receives it",
    roomGiftSend: "Send {item} ({count} ✦)",
    roomGiftBanner: "{from} sent a {item} to {to}!",
    greetTitle: "Say hi",
    greetPlaceholder: "Add a one-line intro (up to 60 characters)",
    greetHint: "Costs {count} ✦ to send; replying is free. If they reply, a private room just for you two opens for 24 hours.",
    greetSendBtn: "Send ({count} ✦)",
    greetSent: "Delivered to their inbox — wait for their reply",
    inboxGift: "{name} sent you {count} ✦",
    inboxGiftItem: "{name} sent you {item} — sell it in Items for {count}✦",
    inboxGreet: "{name} said hi to you",
    inboxInvite: "{name} invited you to their room",
    inboxClosing: "Your room \"{room}\" closes in 5 minutes",
    inboxPostRemoved: "Your room \"{room}\" has expired — posts linked to it were removed",
    inboxFollowIn: "{name} followed you",
    inboxFollowOut: "You followed {name}",
    inboxFollowPost: "{name} (someone you follow) posted a new update",
    inboxFollowRoom: "{name} (someone you follow) opened a new room — tap to join",
    inboxFollowJoin: "{name} (someone you follow) joined a room — tap to watch",
    inboxMention: "{name} @mentioned you in {room}",
    errFollowBlocked: "This person doesn't accept new followers",
    blockBtn: "Block follows",
    unblockBtn: "Allow follows",
    meGiftsCard: "My gifts",
    meGiftsHint: "Tap to open items — sell gifts at full price",
    propsOpenBtn: "Items",
    propsTitle: "Items",
    propsHint: "All your gifts live here — sell them at full price for stars",
    propsSellBtn: "Sell +{total}✦",
    propsSoldNote: "Sold {count} item(s), +{total}✦",
    giftSoldTag: "Sold",
    walletGiftSell: "Gift sold",
    errInsufficientBalance: "Not enough ✦ — claim today's check-in stars on the home tab first",
    errDailyLimit: "You've used up today's posts (5 per day) — come back tomorrow",
    greetDupToast: "Already greeted today. Come back tomorrow.",
    errAlreadyFollowing: "You already follow them",
    discoverTitle: "Buddies",
    filterAll: "All",
    filterUnknown: "Unknown",
    filterDone: "Done",
    filterReset: "Reset",
    filterTitle: "Filters",
    filterGender: "Gender",
    filterCountry: "Country",
    filterAge: "Age",
    ageRange1317: "13-17",
    ageRange1824: "18-24",
    ageRange2534: "25-34",
    ageRange3549: "35-49",
    ageRange50p: "50+",
    searchPlaceholder: "Search name or ID (fuzzy)",
    discoverEmpty: "No users match these filters.",
    discoverLoadFailed: "Couldn't load the list.",
    greetDefaultText: "Hi, let's be friends!",
    discoverGreetHint: "Saying hi costs 5 ✦ — when they reply, a private room opens",
    meFollowingCount: "{count} following",
    meFollowersCount: "{count} followers",
    meStatStreak: "Login streak",
    meStreakMore: "{days} more days to earn {reward}✦",
    meStatLikedYou: "Liked you",
    meLikedYouHint: "Tap to see who liked you",
    likedYouTitle: "Liked by others",
    likedYouIntro: "They liked you — like them back to match and start chatting",
    likedYouEmpty: "No one has liked you yet — go chat in a room",
    likedYouLoadFailed: "Couldn't load the list",
    meFeedRow: "Moments",
    feedNeedProfile: "Finish your profile to post. You can still browse.",
    profileTabProfile: "Profile",
    profileTabFeed: "Posts",
    profileTabAchievements: "Achievements",
    achStreakLabel: "Check-in streak",
    achDaysLabel: "Total check-ins",
    achMilestonesHeading: "Milestones",
    achStarsLabel: "Stars",
    achFansLabel: "Fans",
    achGreetsLabel: "Greets received",
    achGiftsLabel: "Gifts received",
    achRewardsHeading: "Rewards",
    achRewardsEmpty: "Nothing yet — check in on Home to earn stars",
    achMsStreak7: "7-day streak",
    achMsStreak30: "30-day streak",
    achMsDays30: "30 check-ins",
    achMsDays100: "100 check-ins",
    achMsFans10: "10 fans",
    achMsFans50: "50 fans",
    achMsGifts1: "First gift received",
    achMsGifts10: "10 gifts received",
    achMsGreets10: "10 greets received",
    walletCheckin: "Daily check-in",
    walletPostBonus: "Post bonus",
    walletGiftSend: "Gift sent",
    walletGiftRecv: "Gift received",
    walletGreetSend: "Greet sent",
    walletRoomCreate: "Room created",
    meBtn: "Me",
    skillsLabel: "Skills",
    skillsPlaceholder: "In one line, what you're good at",
    goalsLabel: "Looking for",
    goalsPlaceholder: "What kind of people you want to meet",
    photoWallLabel: "Photo wall",
    photosTheir: "Their photos",
    photosHers: "Her photos",
    photosHis: "His photos",
    photosMine: "My photos",
    photoAdd: "Add photo",
    photoRemove: "Remove this photo",
    photoCaptionPlaceholder: "Add a caption…",
    photoPrev: "Previous photo",
    photoNext: "Next photo",
    photoSaveFailed: "Couldn't save the photo, please try again.",
    avatarModerationHint: "Uploaded avatars go through automatic AI review before showing globally.",
    avatarRejected: "Your avatar didn't pass review. The previous avatar was kept; other fields were saved.",
    avatarModerationBusy: "Review service is temporarily unavailable. Try the avatar again later; other fields were saved.",
    profileSyncFailed: "Couldn't sync your profile. Check your network and try again.",
    savingBtn: "Saving…",
    inboxTitle: "Notifications",
    inboxEmpty: "No notifications yet. Profile visits and secret admirers will show up here.",
    inboxVisit: "{name} viewed your profile",
    inboxLikedYou: "Someone has a crush on you (anonymous)",
    inboxLikedYouNamed: "{name} has a crush on you",
    inboxMatch: "You and {name} liked each other!",
    inboxChats: "Private chats",
    inboxChatWith: "Private room with {name}",
  },
  ja: {
    tagline: "地球のどこかで、あなたと同じ波長の人に出会う",
    pointTranslate: "メッセージは自動でリアルタイム翻訳。各自が母語で読める",
    pointFree: "無料・登録不要。縁はふいに訪れる",
    pointInstall: "ホーム画面に追加して、アプリのように使える",
    landingIntro:
      "自分の言葉で話せば、想いはちゃんと届く。縁は国境を選ばない——話しているうちに、ふと「この人だ」と感じる瞬間が来るかもしれません。今、世界が何を想っているか、のぞいてみませんか。あなたの縁は、ここから始まります。",
    landingNote:
      "無料で、登録は不要です。スマホのホーム画面に追加して、アプリのように使うこともできます。",
    installBtn: "ホーム画面に追加",
    installHintText: "WorldChat をホーム画面に追加すると、次回すぐ開けます。",
    installIosHint: "Safari の「共有 → ホーム画面に追加」から、アプリのように使えます。",
    installMenuHint: "ブラウザのメニュー「ホーム画面に追加」からインストールできます。",
    howTitle: "使い方",
    how1: "言語を選ぶだけで始められます。ゲスト名が自動で付き、設定でいつでもニックネームに変更できます。",
    how2: "トピックの部屋に入るか、友達から共有された部屋のリンクを開きます。",
    how3: "自分の言語で入力しましょう。相手には相手の言語で表示され、「原文を見る」で相手が書いた原文を確認できます。",
    nameLabel: "表示名",
    namePlaceholder: "名前を決めましょう",
    langLabel: "自分の言語",
    continueBtn: "続ける",
    enterRoomNote: "入力すると「{room}」の部屋に入ります。",
    helloRooms: "こんにちは、{name}さん！部屋を選んでチャットを始めましょう。",
    homeWelcome: "{date}、ようこそ、{name}さん！",
    roomsHeading: "部屋",
    createRoomFee: "作成には {count}✦ スターがかかります（チェックインや投稿で無料で稼げます）",
    changeIdentity: "アカウント削除",
    resetConfirmText: "リセットすると現在の身元（プロフィール・ホーム・受信箱・スター）が消え、元に戻せません。新しい身元に切り替えますか？",
    resetConfirmBtn: "リセットを確認",
    copyLink: "リンクをコピー",
    copied: "コピーしました",
    recentRoomsHeading: "最近行った部屋",
    notFoundTitle: "部屋が見つかりません",
    notFoundBody: "「{room}」という部屋は存在しません。リンクが間違っているかもしれません。",
    backToRooms: "部屋の一覧に戻る",
    privacyLink: "プライバシー",
    termsLink: "利用規約",
    donateCnLink: "支援する（WeChat/Alipay）",
    donateIntlLink: "コーヒーをご馳走する（Ko-fi）",
    leave: "← 退出",
    connected: "接続中",
    connecting: "接続しています…",
    reconnecting: "再接続しています…",
    offlineBanner: "接続が切れました。再接続中…この間はメッセージを送れません。",
    joiningRoom: "部屋に入っています…",
    emptyRoom: "まだメッセージがありません。挨拶してみましょう！",
    inputPlaceholder: "メッセージを入力…",
    mentionEmpty: "一致するメンバーがいません",
    membersEmpty: "今はあなただけが部屋にいます",
    sendBtn: "送信",
    showOriginal: "原文を見る",
    hideOriginal: "原文を閉じる",
    feedRoomExpired: "入ろうとしたルームはすでに終了しています",
    feedImagesMore: "もっと",
    feedImagesTitle: "投稿の写真",
    feedEditBtn: "編集",
    showTranslation: "翻訳を見る",
    hideTranslation: "翻訳を閉じる",
    translating: "翻訳中…",
    translationFailed: "翻訳できません。タップで原文を確認",
    inviteBtn: "招待",
    inviteCopied: "招待リンクをコピーしました",
    report: "通報",
    reportPlaceholder: "理由（任意）",
    submitting: "送信中…",
    submitBtn: "送信",
    cancel: "キャンセル",
    reportDone: "通報を受け付けました。ありがとうございます",
    reportFailed: "送信できませんでした。もう一度お試しください",
    retryReport: "再試行",
    errReportRateLimited: "通報が多すぎます。しばらく待ってからお試しください",
    errBadJson: "メッセージの形式が正しくありません",
    errNotJoined: "先に部屋に入ってください",
    errTooLong: "メッセージが長すぎます。短くしてください",
    errFiltered: "メッセージがフィルターでブロックされました。書き直してください",
    errRateLimited: "送信が速すぎます。少し待ってください",
    errBadReport: "通報を送信できませんでした。もう一度お試しください",
    errFallback: "エラーが発生しました。もう一度お試しください",
    roomLobbyTitle: "ロビー",
    roomLobbyTopic: "自由におしゃべり。世界中の人と知り合おう",
    roomTravelTitle: "旅行",
    roomTravelTopic: "旅行先やおすすめ、道中の物語を共有しよう",
    roomFoodTitle: "グルメ",
    roomFoodTopic: "ご当地グルメや家庭料理の話題",
    roomLanguageTitle: "ランゲージエクスチェンジ",
    roomLanguageTopic: "教え合って、話す・書くを練習しよう",
    roomEnglishTitle: "英語会話",
    roomEnglishTopic: "AI パートナーの Emma と日常英語を練習しよう",
    roomRoleplayTitle: "旅のロールプレイ",
    roomRoleplayTopic: "AI パートナーの Marco と道尋ね・注文・チェックインを練習",
    roomSmalltalkTitle: "軽い雑談",
    roomSmalltalkTopic: "AI パートナーの Luna と気軽におしゃべり",
    userRoomsHeading: "みんなの部屋",
    createRoom: "部屋を作る",
    roomTitleLabel: "部屋の名前",
    roomTitlePlaceholder: "部屋の名前をどうぞ（1〜40 字）",
    roomTopicLabel: "トピック（任意）",
    roomTopicPlaceholder: "どんな話題の部屋？（80 字まで）",
    durationLabel: "公開時間",
    duration1h: "1 時間",
    duration3h: "3 時間",
    duration12h: "12 時間",
    duration24h: "24 時間",
    createSubmit: "作成",
    creating: "作成中…",
    roomCreated: "部屋ができました！閉鎖まで利用できるので、リンクを友達に送りましょう：",
    occupants: "{count} 人在室中",
    occupantsTotal: "共{count}人",
    closesInMinutes: "あと {count} 分で閉鎖",
    closesInHours: "あと {count} 時間で閉鎖",
    errCreateRateLimited: "作成が多すぎます。1 時間ほど待ってからお試しください",
    errCreateFull: "開いている部屋が多いため作成できません。いくつか閉じられた後にお試しください",
    errCreateInvalid: "入力内容を直してもう一度お試しください",
    errCreateFallback: "部屋を作成できませんでした。もう一度お試しください",
    errLoadRooms: "部屋の一覧を取得できませんでした。自動で再試行します",
    roomClosedTitle: "部屋は閉鎖されました",
    roomClosedBody: "この部屋は閉鎖時間に達しました。一覧から別の部屋をどうぞ。",
    roomClosedBanner: "部屋が閉鎖されたため、発言できません。",
    errRoomClosed: "部屋は閉鎖されました",
    inviteHint: "一人だけ？招待リンクをコピーして友達を呼びましょう。",
    loadingRoom: "部屋を開いています…",
    feedLoading: "読み込み中…",
    themeLabel: "部屋の背景",
    themeDefault: "デフォルト（なし）",
    bgChangeBtn: "背景",
    bgUploadLabel: "カスタム画像をアップロード",
    bgUploadNote:
      "適切な画像（風景・イラストなど）をアップロードしてください。わいせつ・暴力的・政治的に敏感な内容は禁止です。部屋が閉じると画像は自動的に削除されます。",
    bgClearBtn: "デフォルトの背景に戻す",
    bgUploading: "背景をアップロード中…",
    errCreateFiltered: "タイトルまたはトピックにスパムのような内容が含まれます。修正してお試しください",
    errBgTooLarge: "画像が大きすぎます。小さめの画像や切り抜いた画像でお試しください",
    errBgFormat: "画像を処理できませんでした。別の画像でお試しください",
    errBgForbidden: "背景を変更できるのは作成者だけです",
    errBgSave: "背景を保存できませんでした。しばらくしてからお試しください",
    settingsBtn: "マイページ",
    settingsTitle: "マイページ",
    avatarLabel: "アイコン",
    avatarUpload: "画像をアップロード",
    avatarHintUpload: "アイコン設定",
    avatarReset: "デフォルトに戻す",
    avatarHint: "アップロードした画像は 192px・約 100KB まで圧縮されます。選ばない場合は本人ごとに決まる色アイコンになります。",
    avatarTooLarge: "画像が大きすぎるか処理に失敗しました。別の画像でお試しください",
    nicknameLabel: "ニックネーム",
    nicknameHint: "空欄の場合は現在の言語のゲスト名になります：{name}",
    genderLabel: "性別",
    genderMale: "男性",
    genderFemale: "女性",
    genderOther: "その他",
    genderPrivate: "回答しない",
    unsetOption: "未設定",
    ageLabel: "年齢",
    regionLabel: "所在地",
    agePlaceholder: "13〜120、任意",
    errAgeInvalid: "年齢は 13〜120 の整数で入力してください",
    errAgeTooYoung: "13 歳未満の方はご利用いただけません",
    jobLabel: "仕事",
    hobbiesLabel: "趣味",
    bioLabel: "自己紹介",
    saveBtn: "保存",
    closeBtn: "閉じる",
    profileCardEmpty: "この人のプロフィールはまだ未記入です。",
    viewProfileHome: "プロフィールを見る",
    profileHomeLocked: "現在プロフィールページは表示できません。",
    backToChat: "チャットに戻る",
    editProfile: "プロフィールを編集",
    likeBtn: "気になる",
    likeDone: "済み",
    crushHint: "「気になる」を送ると、相手に通知が届き、あなたの名前が相手のリストに記録されます。相手も返せば自動でマッチし、二人だけの 24 時間のプライベートルームが開きます。",
    crushSentNote: "送信しました",
    crushDupNote: "すでに「気になる」済みです",
    matchTitle: "お互い様です！",
    matchBody: "{name}さんと相思相愛になりました。二人だけのプライベートルームを開きましょう。24 時間後に自動的に消えます。",
    enterMatchRoom: "プライベートチャットへ",
    matchRoomFailed: "マッチしましたが、プライベートルームの作成に失敗しました（部屋数上限）。後でもう一度お試しください",
    pendingMatchBanner: "{name}さんと相思相愛です。プライベートルームはまだ開いています（24 時間有効）。",
    visitToast: "{name} さんがあなたのプロフィールを見ました",
    likedYouToast: "誰かがあなたに気になりました",
    visitorsHeading: "最近あなたを見た人",
    visitorsEmpty: "まだ誰もあなたのプロフィールを見ていません。部屋で挨拶してみましょう。",
    countryLabel: "国/地域",
    countryAuto: "自動検出",
    tabHome: "ホーム",
    tabBuddies: "相棒",
    tabFeed: "投稿",
    tabRooms: "部屋",
    tabMe: "マイページ",
    hotRoomsHeading: "人気の部屋",
    roomOwner: "ホスト",
    roomAdmin: "管理人",
    homeEmptyHot: "人気の部屋を読み込めませんでした。部屋タブをご覧ください。",
    hotBadge: "火",
    starsName: "スター",
    meWalletHeading: "マイスターコイン",
    checkinTitle: "毎日チェックイン",
    checkinBtn: "チェックインして {count} ✦ を受け取る",
    checkinClaimed: "本日受取済み",
    checkinStreak: "{count} 日連続",
    checkinDay: "{count} 日目",
    checkinDay7: "7 日目",
    errCheckinClaimed: "今日のスターは受け取り済みです。",
    errCheckinFailed: "チェックインに失敗しました。後でもう一度お試しください。",
    errLoadWallet: "スター残高を読み込めませんでした。後でもう一度お試しください。",
    buddiesPlaceholderTitle: "相棒機能は準備中",
    buddiesPlaceholderBody: "気が合う相棒を見つけられる場所を作っています。それまでは部屋で挨拶してみましょう。",
    feedPlaceholderTitle: "フィードは準備中",
    feedPlaceholderBody: "みんなの近況を見られるフィードを作っています。それまでは部屋で一言どうぞ。",
    buddiesFollowingLabel: "フォロー中",
    buddiesFansLabel: "フォロワー",
    buddiesEmptyFollowing: "まだいません。気になる人を見つけたら、プロフィールで「フォロー」を。",
    buddiesEmptyFans: "まだフォロワーはいません。部屋で話したり投稿したりすると見つけてもらえます。",
    buddiesLoadFailed: "リストを読み込めませんでした。",
    unfollowBtn: "フォロー解除",
    retryBtn: "再試行",
    feedComposerPlaceholder: "何か書いてみましょう（280 字まで）…",
    feedSubmitBtn: "投稿",
    composeAddImage: "写真を追加",
    composeTopicPlaceholder: "トピックを追加（例：グルメ）",
    composeRoomAdd: "自分のルームを添付",
    composeRoomPickTitle: "添付するルームを選択",
    composeDraftPrompt: "まだ投稿していません。下書きに保存しますか？",
    composeDraftSave: "下書き保存",
    composeDraftLeave: "保存しない",
    composeImgFailed: "その写真は処理できませんでした。別の写真をお試しください",
    feedPosted: "投稿しました",
    feedPostReward: "投稿しました。+2 ✦ を獲得（毎日最初の 3 件）",
    feedEmpty: "まだ投稿がありません。最初の一言をどうぞ。",
    feedEmptyOther: "このユーザーはまだ投稿していません。",
    feedLoadFailed: "フィードを読み込めませんでした。",
    feedDeleteBtn: "削除",
    composeEditTitle: "投稿を編集",
    composeEditSave: "保存",
    actionFollow: "フォロー",
    actionFollowDone: "フォロー中",
    actionGreet: "あいさつ",
    actionInvite: "招待",
    inviteSent: "ルーム招待を送りました",
    actionGift: "ギフトを贈る",
    aiBadge: "AI 管理者",
    giftTitle: "ギフトを贈る",
    giftBalance: "残高：{count} ✦",
    giftConfirmAsk: "{item}（{count}✦）を {name} に贈りますか？",
    giftConfirmYes: "贈る",
    giftConfirmNo: "やめる",
    giftSent: "送信しました。ギフトは相手のアイテムに入ります",
    giftsHeading: "受け取ったギフト",
    giftsEmpty: "まだギフトはありません。",
    giftFrom: "{name} が {count} ✦ 送りました",
    giftItemFlower: "花",
    giftItemCandy: "キャンディ",
    giftItemTeddy: "テディベア",
    giftItemDiamond: "ダイヤモンド",
    giftItemCrown: "クラウン",
    giftItemChoco: "チョコレート",
    giftItemCar: "車",
    giftFromItem: "{name} が {item}（{count} ✦）を送りました",
    roomGiftTitle: "ギフトを贈る",
    roomGiftPickTarget: "受け取り相手を選ぶ",
    roomGiftSend: "{item}（{count} ✦）を送る",
    roomGiftBanner: "{from} が {to} に {item} を贈りました！",
    greetTitle: "あいさつする",
    greetPlaceholder: "ひとこと自己紹介を添えて（60 字まで）",
    greetHint: "送信に {count} ✦。返信は無料で、返ってくると二人だけの 24 時間限定チャットルームが開きます。",
    greetSendBtn: "送信（{count} ✦）",
    greetSent: "相手の受信箱に届きました。返信を待ちましょう",
    inboxGift: "{name} から {count} ✦ 届きました",
    inboxGiftItem: "{name} から {item} が届きました。アイテムで売ると {count}✦ になります",
    inboxGreet: "{name} からあいさつが届きました",
    inboxInvite: "{name} がルームに招待しました",
    inboxClosing: "あなたのルーム「{room}」は 5 分後に閉まります",
    inboxPostRemoved: "あなたのルーム「{room}」は期限切れのため、関連する投稿は削除されました",
    inboxFollowIn: "{name} があなたをフォローしました",
    inboxFollowOut: "{name} をフォローしました",
    inboxFollowPost: "フォロー中の {name} が新しい投稿をしました",
    inboxFollowRoom: "フォロー中の {name} が新しいルームを開きました、タップして参加",
    inboxFollowJoin: "フォロー中の {name} がルームに入りました、タップして見学",
    inboxMention: "{name} が「{room}」であなたを@しました",
    errFollowBlocked: "この人はフォローを受け付けていません",
    blockBtn: "フォロー拒否",
    unblockBtn: "フォロー許可",
    meGiftsCard: "マイギフト",
    meGiftsHint: "タップでアイテムを開き、定価で売却",
    propsOpenBtn: "アイテム",
    propsTitle: "アイテム",
    propsHint: "受け取ったギフトはここに。定価で売ってスターに換えられます",
    propsSellBtn: "売る +{total}✦",
    propsSoldNote: "{count} 点売却、{total}✦ 入金",
    giftSoldTag: "売却済み",
    walletGiftSell: "ギフト売却",
    errInsufficientBalance: "✦ が足りません。ホームタブのチェックインで受け取ってください",
    errDailyLimit: "今日の投稿枠（5 件）を使い切りました。また明日",
    greetDupToast: "今日はすでに挨拶済みです。また明日。",
    errAlreadyFollowing: "すでにフォローしています",
    discoverTitle: "相棒",
    filterAll: "すべて",
    filterUnknown: "不明",
    filterDone: "完了",
    filterReset: "リセット",
    filterTitle: "フィルター",
    filterGender: "性別",
    filterCountry: "国・地域",
    filterAge: "年齢",
    ageRange1317: "13-17 歳",
    ageRange1824: "18-24 歳",
    ageRange2534: "25-34 歳",
    ageRange3549: "35-49 歳",
    ageRange50p: "50 歳以上",
    searchPlaceholder: "ニックネームや ID で検索",
    discoverEmpty: "条件に合うユーザーがいません。",
    discoverLoadFailed: "リストを読み込めませんでした。",
    greetDefaultText: "はじめまして、友達になりましょう！",
    discoverGreetHint: "あいさつは 5 ✦。返信があればチャットルームが開きます",
    meFollowingCount: "{count} フォロー中",
    meFollowersCount: "{count} フォロワー",
    meStatStreak: "連続ログイン日数",
    meStreakMore: "あと{days}日で{reward}✦",
    meStatLikedYou: "気になった人",
    meLikedYouHint: "タップして誰か見る",
    likedYouTitle: "あなたを好きな人",
    likedYouIntro: "この人があなたに好意を寄せています。返せばマッチして話せます",
    likedYouEmpty: "まだ誰もあなたに好意を寄せていません。部屋で話してみましょう",
    likedYouLoadFailed: "リストを読み込めませんでした",
    meFeedRow: "タイムライン",
    feedNeedProfile: "プロフィールを整えてから投稿できます。閲覧はできます。",
    profileTabProfile: "プロフィール",
    profileTabFeed: "投稿",
    profileTabAchievements: "実績",
    achStreakLabel: "連続チェックイン",
    achDaysLabel: "累計チェックイン",
    achMilestonesHeading: "マイルストーン",
    achStarsLabel: "スター",
    achFansLabel: "ファン",
    achGreetsLabel: "あいさつ",
    achGiftsLabel: "ギフト",
    achRewardsHeading: "報酬",
    achRewardsEmpty: "まだ記録がありません。ホームでチェックインしてスターを獲得しましょう",
    achMsStreak7: "7日連続チェックイン",
    achMsStreak30: "30日連続チェックイン",
    achMsDays30: "累計30日",
    achMsDays100: "累計100日",
    achMsFans10: "ファン10人",
    achMsFans50: "ファン50人",
    achMsGifts1: "初めてのギフト",
    achMsGifts10: "ギフト10件",
    achMsGreets10: "あいさつ10回",
    walletCheckin: "毎日チェックイン",
    walletPostBonus: "投稿ボーナス",
    walletGiftSend: "ギフト送信",
    walletGiftRecv: "ギフト受取",
    walletGreetSend: "あいさつ送信",
    walletRoomCreate: "ルーム作成",
    meBtn: "マイページ",
    skillsLabel: "スキル",
    skillsPlaceholder: "得意なことを一行で",
    goalsLabel: "探している人",
    goalsPlaceholder: "どんな人と出会いたいか",
    photoWallLabel: "フォトウォール",
    photosTheir: "この人の写真",
    photosHers: "彼女の写真",
    photosHis: "彼の写真",
    photosMine: "私の写真",
    photoAdd: "写真を追加",
    photoRemove: "この写真を削除",
    photoCaptionPlaceholder: "キャプションを追加…",
    photoPrev: "前の写真",
    photoNext: "次の写真",
    photoSaveFailed: "写真を保存できませんでした。もう一度お試しください。",
    avatarModerationHint: "アップロードしたアイコンは AI が自動審査し、通過後に全体公開されます。",
    avatarRejected: "アイコンが審査を通過しませんでした。以前のアイコンを維持し、他の項目は保存済みです。",
    avatarModerationBusy: "審査サービスが一時的に利用できません。アイコンは後でもう一度お試しください。他の項目は保存済みです。",
    profileSyncFailed: "プロフィールの同期に失敗しました。ネットワークを確認してもう一度。",
    savingBtn: "保存中…",
    inboxTitle: "通知",
    inboxEmpty: "通知はまだありません。プロフィールへの訪問や気持ちがあったらここに表示されます。",
    inboxVisit: "{name} さんがあなたのプロフィールを見ました",
    inboxLikedYou: "誰かがあなたに好意を寄せています（匿名）",
    inboxLikedYouNamed: "{name} があなたに好意を寄せています",
    inboxMatch: "{name} さんと相互に気持ちが通じました！",
    inboxChats: "チャット",
    inboxChatWith: "{name} さんとのチャットルーム",
  },
  es: {
    tagline: "Encuentra en el mundo a alguien en tu misma frecuencia",
    pointTranslate: "Los mensajes se traducen al instante: cada quien lee en su idioma",
    pointFree: "Gratis y sin registro: deja que el destino haga el resto",
    pointInstall: "Añádelo a la pantalla de inicio y úsalo como una app",
    landingIntro:
      "Habla en tu idioma y tu mensaje llegará igual. La suerte no entiende de fronteras: a veces, entre conversaciones, aparece alguien que piensa como tú. Echa un vistazo a lo que siente el mundo ahora mismo: tu encuentro puede empezar aquí.",
    landingNote: "Es gratis y no hace falta registrarse. También puedes añadirla a la pantalla de inicio del móvil.",
    installBtn: "Instalar en pantalla de inicio",
    installHintText: "Añade WorldChat a la pantalla de inicio: se abre más rápido.",
    installIosHint: "En Safari, toca Compartir → «Añadir a pantalla de inicio» para usarla como una app.",
    installMenuHint: "Instálala desde el menú del navegador: «Añadir a pantalla de inicio».",
    howTitle: "Cómo funciona",
    how1: "Elige tu idioma y entra: recibirás un nombre de invitado y podrás poner tu apodo cuando quieras en Ajustes.",
    how2: "Entra en una sala por tema, o abre el enlace que te compartió alguien.",
    how3: "Escribe en tu idioma. Cada quien lee en el suyo, y con «Ver original» puedes ver el texto original de la otra persona.",
    nameLabel: "Nombre para mostrar",
    namePlaceholder: "Elige un nombre",
    langLabel: "Mi idioma",
    continueBtn: "Continuar",
    enterRoomNote: "Después de esto entrarás en «{room}».",
    helloRooms: "¡Hola, {name}! Elige una sala y empieza a chatear.",
    homeWelcome: "Te damos la bienvenida, {name}. Hoy es {date}.",
    roomsHeading: "Salas",
    createRoomFee: "Crear cuesta {count}✦ estrellas (gánalas gratis con check-ins y publicaciones)",
    changeIdentity: "Eliminar cuenta",
    resetConfirmText: "Al restablecer se borra esta identidad — perfil, página, bandeja de entrada y estrellas, sin poder recuperarse. ¿Continuar con una identidad nueva?",
    resetConfirmBtn: "Confirmar restablecimiento",
    copyLink: "Copiar enlace",
    copied: "Copiado",
    recentRoomsHeading: "Visitadas recientemente",
    notFoundTitle: "Sala no encontrada",
    notFoundBody: "La sala «{room}» no existe; puede que el enlace esté mal.",
    backToRooms: "Volver a las salas",
    privacyLink: "Privacidad",
    termsLink: "Términos",
    donateCnLink: "Apóyanos (WeChat/Alipay)",
    donateIntlLink: "Invítanos a un café (Ko-fi)",
    leave: "← Salir",
    connected: "Conectado",
    connecting: "Conectando…",
    reconnecting: "Reconectando…",
    offlineBanner: "Se perdió la conexión, reconectando… No puedes enviar mensajes por ahora.",
    joiningRoom: "Entrando en la sala…",
    emptyRoom: "Aún no hay mensajes. ¡Saluda!",
    inputPlaceholder: "Escribe un mensaje…",
    mentionEmpty: "Nadie en la sala coincide",
    membersEmpty: "Ahora mismo eres el único en la sala",
    sendBtn: "Enviar",
    showOriginal: "Ver original",
    hideOriginal: "Ocultar original",
    feedRoomExpired: "La sala que intentas entrar ya ha expirado",
    feedImagesMore: "Más",
    feedImagesTitle: "Fotos del post",
    feedEditBtn: "Editar",
    showTranslation: "Ver traducción",
    hideTranslation: "Ocultar traducción",
    translating: "Traduciendo…",
    translationFailed: "Traducción no disponible; toca para ver el original",
    inviteBtn: "Invitar",
    inviteCopied: "Enlace de invitación copiado",
    report: "Denunciar",
    reportPlaceholder: "Motivo (opcional)",
    submitting: "Enviando…",
    submitBtn: "Enviar",
    cancel: "Cancelar",
    reportDone: "Denuncia recibida, gracias",
    reportFailed: "No se pudo enviar, inténtalo de nuevo",
    retryReport: "Reintentar",
    errReportRateLimited: "Estás denunciando demasiado rápido, espera un momento",
    errBadJson: "Mensaje con formato incorrecto",
    errNotJoined: "Únete a la sala primero",
    errTooLong: "El mensaje es demasiado largo, acórtalo",
    errFiltered: "El mensaje fue bloqueado por el filtro; reformúlalo",
    errRateLimited: "Estás enviando demasiado rápido; espera un momento",
    errBadReport: "No se pudo enviar la denuncia, inténtalo de nuevo",
    errFallback: "Algo salió mal, inténtalo de nuevo",
    roomLobbyTitle: "Vestíbulo",
    roomLobbyTopic: "Charla libre: conoce gente de todo el mundo",
    roomTravelTitle: "Viajes",
    roomTravelTopic: "Destinos, consejos e historias del camino",
    roomFoodTitle: "Comida",
    roomFoodTopic: "Platos locales, comida callejera y cocina casera",
    roomLanguageTitle: "Intercambio de idiomas",
    roomLanguageTopic: "Enseña y aprende: practica hablar y escribir",
    roomEnglishTitle: "Práctica de inglés",
    roomEnglishTopic: "Practica inglés cotidiano con la IA Emma",
    roomRoleplayTitle: "Viajes: pedir indicaciones",
    roomRoleplayTopic: "Direcciones, restaurantes y hoteles con la IA Marco",
    roomSmalltalkTitle: "Charla ligera",
    roomSmalltalkTopic: "Charla cotidiana con la IA Luna",
    userRoomsHeading: "Salas de la comunidad",
    createRoom: "Crear una sala",
    roomTitleLabel: "Título de la sala",
    roomTitlePlaceholder: "Ponle nombre a tu sala (1–40 caracteres)",
    roomTopicLabel: "Tema (opcional)",
    roomTopicPlaceholder: "¿De qué va esta sala? (hasta 80 caracteres)",
    durationLabel: "Abierta durante",
    duration1h: "1 hora",
    duration3h: "3 horas",
    duration12h: "12 horas",
    duration24h: "24 horas",
    createSubmit: "Crear",
    creating: "Creando…",
    roomCreated: "¡Tu sala está lista! Comparte el enlace con tus amigos antes de que cierre:",
    occupants: "{count} en la sala",
    occupantsTotal: "{count} personas",
    closesInMinutes: "Cierra en {count} min",
    closesInHours: "Cierra en {count} h",
    errCreateRateLimited: "Estás creando demasiadas salas; espera una hora",
    errCreateFull: "Hay demasiadas salas abiertas; prueba cuando se cierren algunas",
    errCreateInvalid: "Ajusta los campos e inténtalo de nuevo",
    errCreateFallback: "No se pudo crear la sala, inténtalo de nuevo",
    errLoadRooms: "No se pudieron cargar las salas; se reintentará automáticamente",
    roomClosedTitle: "Sala cerrada",
    roomClosedBody: "Esta sala llegó a su hora de cierre. Mira la lista para encontrar otras.",
    roomClosedBanner: "La sala se ha cerrado: ya no puedes enviar mensajes.",
    errRoomClosed: "Sala cerrada",
    inviteHint: "¿Estás solo? Copia el enlace de invitación y trae a un amigo.",
    loadingRoom: "Abriendo la sala…",
    feedLoading: "Cargando publicaciones…",
    themeLabel: "Fondo de la sala",
    themeDefault: "Predeterminado (sin fondo)",
    bgChangeBtn: "Fondo",
    bgUploadLabel: "Subir imagen personalizada",
    bgUploadNote:
      "Sube imágenes apropiadas (paisajes, ilustraciones, etc.). No se permite contenido pornográfico, violento o políticamente sensible; la imagen se elimina automáticamente al cerrarse la sala.",
    bgClearBtn: "Restablecer fondo",
    bgUploading: "Subiendo fondo…",
    errCreateFiltered: "El título o el tema parece spam; modifícalos e inténtalo de nuevo",
    errBgTooLarge: "La imagen es demasiado grande; prueba una más pequeña o recortada",
    errBgFormat: "No se pudo procesar la imagen; prueba con otra",
    errBgForbidden: "Solo quien creó la sala puede cambiar el fondo",
    errBgSave: "No se pudo guardar el fondo; inténtalo más tarde",
    settingsBtn: "Yo",
    settingsTitle: "Mi perfil",
    avatarLabel: "Avatar",
    avatarUpload: "Subir imagen",
    avatarHintUpload: "Poner foto",
    avatarReset: "Usar el predeterminado",
    avatarHint: "Las imágenes se comprimen a 192px y unos 100KB; si no eliges ninguna, se genera un avatar de color para tu identidad.",
    avatarTooLarge: "Imagen demasiado grande o error al procesarla; prueba con otra",
    nicknameLabel: "Apodo",
    nicknameHint: "Déjalo vacío para usar el nombre de invitado en tu idioma: {name}",
    genderLabel: "Género",
    genderMale: "Masculino",
    genderFemale: "Femenino",
    genderOther: "Otro",
    genderPrivate: "Prefiero no decirlo",
    unsetOption: "Sin establecer",
    ageLabel: "Edad",
    regionLabel: "Ubicación",
    agePlaceholder: "13–120, opcional",
    errAgeInvalid: "La edad debe ser un entero entre 13 y 120",
    errAgeTooYoung: "Debes tener al menos 13 años para usar este servicio",
    jobLabel: "Trabajo",
    hobbiesLabel: "Aficiones",
    bioLabel: "Presentación",
    saveBtn: "Guardar",
    closeBtn: "Cerrar",
    profileCardEmpty: "Esta persona aún no ha completado su perfil.",
    viewProfileHome: "Ver perfil",
    profileHomeLocked: "La página de perfil no está disponible por ahora.",
    backToChat: "Volver al chat",
    editProfile: "Editar perfil",
    likeBtn: "Me gusta",
    likeDone: "Enviado",
    crushHint: "Un «me gusta» le dice que te interesa: recibirá un aviso y tu nombre entrará en su lista. Si también le gustas, hacéis match y se abre una sala privada solo para vosotros durante 24 horas.",
    crushSentNote: "«Me gusta» enviado",
    crushDupNote: "Ya le has enviado «me gusta»",
    matchTitle: "¡Es mutuo!",
    matchBody: "Tú y {name} os habéis enviado un «me gusta». Abrimos un sala privada solo para los dos, con chat durante 24 horas; se destruye automáticamente al caducar.",
    enterMatchRoom: "Abrir chat privado",
    matchRoomFailed: "Hay coincidencia, pero no se pudo crear la sala privada (límite de salas alcanzado). Inténtalo más tarde",
    pendingMatchBanner: "Hay «me gusta» mutuo con {name}; la sala privada sigue abierta (válida 24 horas).",
    visitToast: "{name} vio tu perfil",
    likedYouToast: "Alguien te ha enviado un «me gusta»",
    visitorsHeading: "Quién vio tu perfil últimamente",
    visitorsEmpty: "Nadie ha visto tu perfil todavía. Saluda en una sala.",
    countryLabel: "País/Región",
    countryAuto: "Detección automática",
    tabHome: "Inicio",
    tabBuddies: "Compañeros",
    tabFeed: "Novedades",
    tabRooms: "Salas",
    tabMe: "Yo",
    hotRoomsHeading: "Salas populares",
    roomOwner: "Anfitrión",
    roomAdmin: "Admin",
    homeEmptyHot: "No se pudieron cargar las salas populares. Mira la pestaña de salas.",
    hotBadge: "Hot",
    starsName: "Estrellas",
    meWalletHeading: "Mis estrellas",
    checkinTitle: "Registro diario",
    checkinBtn: "Registrar y recibir {count} ✦",
    checkinClaimed: "Ya reclamado hoy",
    checkinStreak: "{count} días seguidos",
    checkinDay: "Día {count}",
    checkinDay7: "Día 7",
    errCheckinClaimed: "Ya has reclamado las estrellas de hoy.",
    errCheckinFailed: "El registro falló. Inténtalo más tarde.",
    errLoadWallet: "No se pudo cargar tu monedero de estrellas. Inténtalo más tarde.",
    buddiesPlaceholderTitle: "Los compañeros están en camino",
    buddiesPlaceholderBody: "Aquí podrás encontrar compañeros de chat afines. Siguen en construcción; por ahora, saluda en las salas.",
    feedPlaceholderTitle: "Las novedades están en camino",
    feedPlaceholderBody: "Aquí verás qué comparte la gente. Sigue en construcción; por ahora, pasa por una sala.",
    buddiesFollowingLabel: "Siguiendo",
    buddiesFansLabel: "Seguidores",
    buddiesEmptyFollowing: "Todavía no sigues a nadie. Cuando conozcas a alguien afín, pulsa «Seguir» en su perfil.",
    buddiesEmptyFans: "Aún no tienes seguidores. Chatea en las salas y publica novedades: la gente te encontrará.",
    buddiesLoadFailed: "No se pudo cargar la lista.",
    unfollowBtn: "Dejar de seguir",
    retryBtn: "Reintentar",
    feedComposerPlaceholder: "Di algo (hasta 280 caracteres)…",
    composeAddImage: "Añadir foto",
    composeTopicPlaceholder: "Añadir tema (p. ej., comida)",
    composeRoomAdd: "Adjuntar una de mis salas",
    composeRoomPickTitle: "Elige una sala para adjuntar",
    composeDraftPrompt: "Aún no has publicado — ¿guardar en borradores?",
    composeDraftSave: "Guardar borrador",
    composeDraftLeave: "No guardar",
    composeImgFailed: "No se pudo procesar esa foto — prueba con otra",
    feedSubmitBtn: "Publicar",
    feedPosted: "Publicado",
    feedPostReward: "Publicado: +2 ✦ (las 3 primeras publicaciones de cada día)",
    feedEmpty: "Aún no hay publicaciones. Sé el primero en compartir algo.",
    feedEmptyOther: "Este usuario aún no tiene publicaciones.",
    feedLoadFailed: "No se pudo cargar el feed.",
    feedDeleteBtn: "Eliminar",
    composeEditTitle: "Editar post",
    composeEditSave: "Guardar",
    actionFollow: "Seguir",
    actionFollowDone: "Siguiendo",
    actionGreet: "Saludar",
    actionInvite: "Invitar",
    inviteSent: "Invitación enviada",
    actionGift: "Enviar regalo",
    aiBadge: "Admin IA",
    giftTitle: "Enviar regalo",
    giftBalance: "Mi saldo: {count} ✦",
    giftConfirmAsk: "¿Enviar {item} ({count}✦) a {name}?",
    giftConfirmYes: "Enviar",
    giftConfirmNo: "Mejor no",
    giftSent: "Enviado: el regalo ya está en sus artículos",
    giftsHeading: "Regalos recibidos",
    giftsEmpty: "Todavía no hay regalos.",
    giftFrom: "{name} envió {count} ✦",
    giftItemFlower: "Flor",
    giftItemCandy: "Caramelo",
    giftItemTeddy: "Osito",
    giftItemDiamond: "Diamante",
    giftItemCrown: "Corona",
    giftItemChoco: "Chocolate",
    giftItemCar: "Coche",
    giftFromItem: "{name} te envió un {item} ({count} ✦)",
    roomGiftTitle: "Enviar un regalo",
    roomGiftPickTarget: "Elige quién lo recibe",
    roomGiftSend: "Enviar {item} ({count} ✦)",
    roomGiftBanner: "¡{from} envió un {item} a {to}!",
    greetTitle: "Saludar",
    greetPlaceholder: "Añade una breve presentación (hasta 60 caracteres)",
    greetHint: "Enviar cuesta {count} ✦; responder es gratis. Si responde, se abre una sala privada solo para vosotros durante 24 horas.",
    greetSendBtn: "Enviar ({count} ✦)",
    greetSent: "Entregado en su bandeja: espera su respuesta",
    inboxGift: "{name} te envió {count} ✦",
    inboxGiftItem: "{name} te envió {item} — véndelo en Artículos por {count}✦",
    inboxGreet: "{name} te ha saludado",
    inboxInvite: "{name} te invitó a su sala",
    inboxClosing: "Tu sala \"{room}\" cierra en 5 minutos",
    inboxPostRemoved: "Tu sala \"{room}\" ha expirado; las publicaciones asociadas fueron eliminadas",
    inboxFollowIn: "{name} te ha seguido",
    inboxFollowOut: "Has seguido a {name}",
    inboxFollowPost: "{name} (a quien sigues) publicó una nueva entrada",
    inboxFollowRoom: "{name} (a quien sigues) abrió una sala nueva — toca para entrar",
    inboxFollowJoin: "{name} (a quien sigues) entró en una sala — toca para ver",
    inboxMention: "{name} te @mencionó en {room}",
    errFollowBlocked: "Esta persona no acepta nuevos seguidores",
    blockBtn: "Bloquear seguidor",
    unblockBtn: "Permitir seguidor",
    meGiftsCard: "Mis regalos",
    meGiftsHint: "Toca para abrir artículos y venderlos a precio completo",
    propsOpenBtn: "Artículos",
    propsTitle: "Artículos",
    propsHint: "Aquí están tus regalos — véndelos a precio completo por estrellas",
    propsSellBtn: "Vender +{total}✦",
    propsSoldNote: "Vendidos {count}, +{total}✦",
    giftSoldTag: "Vendido",
    walletGiftSell: "Regalo vendido",
    errInsufficientBalance: "No tienes suficientes ✦; reclama primero las estrellas de hoy en la pestaña de inicio",
    errDailyLimit: "Has agotado las publicaciones de hoy (5 al día); vuelve mañana",
    greetDupToast: "Ya lo saludaste hoy. Vuelve mañana.",
    errAlreadyFollowing: "Ya lo sigues",
    discoverTitle: "Compañeros",
    filterAll: "Todos",
    filterUnknown: "Desconocido",
    filterDone: "Listo",
    filterReset: "Restablecer",
    filterTitle: "Filtros",
    filterGender: "Género",
    filterCountry: "País",
    filterAge: "Edad",
    ageRange1317: "13-17 años",
    ageRange1824: "18-24 años",
    ageRange2534: "25-34 años",
    ageRange3549: "35-49 años",
    ageRange50p: "50+",
    searchPlaceholder: "Busca nombre o ID (coincidencia flexible)",
    discoverEmpty: "Ningún usuario coincide con los filtros.",
    discoverLoadFailed: "No se pudo cargar la lista.",
    greetDefaultText: "¡Hola, seamos amigos!",
    discoverGreetHint: "Saludar cuesta 5 ✦; si responde, se abre un chat privado",
    meFollowingCount: "{count} siguiendo",
    meFollowersCount: "{count} seguidores",
    meStatStreak: "Días seguidos conectado",
    meStreakMore: "{days} días más para {reward}✦",
    meStatLikedYou: "Les gustas",
    meLikedYouHint: "Toca para ver quién te quiere",
    likedYouTitle: "Personas interesadas en ti",
    likedYouIntro: "Se han fijado en ti; devuelve un «me gusta» para hacer match y hablar",
    likedYouEmpty: "Nadie se ha fijado en ti todavía; habla en alguna sala",
    likedYouLoadFailed: "No se pudo cargar la lista",
    meFeedRow: "Momentos",
    feedNeedProfile: "Completa tu perfil para publicar. Aún puedes leer.",
    profileTabProfile: "Perfil",
    profileTabFeed: "Novedades",
    profileTabAchievements: "Logros",
    achStreakLabel: "Racha de check-in",
    achDaysLabel: "Check-ins totales",
    achMilestonesHeading: "Hitos",
    achStarsLabel: "Estrellas",
    achFansLabel: "Seguidores",
    achGreetsLabel: "Saludos recibidos",
    achGiftsLabel: "Regalos recibidos",
    achRewardsHeading: "Recompensas",
    achRewardsEmpty: "Aún no hay nada; haz check-in en Inicio para ganar estrellas",
    achMsStreak7: "Racha de 7 días",
    achMsStreak30: "Racha de 30 días",
    achMsDays30: "30 check-ins",
    achMsDays100: "100 check-ins",
    achMsFans10: "10 seguidores",
    achMsFans50: "50 seguidores",
    achMsGifts1: "Primer regalo",
    achMsGifts10: "10 regalos",
    achMsGreets10: "10 saludos",
    walletCheckin: "Check-in diario",
    walletPostBonus: "Bono por publicar",
    walletGiftSend: "Regalo enviado",
    walletGiftRecv: "Regalo recibido",
    walletGreetSend: "Saludo enviado",
    walletRoomCreate: "Sala creada",
    meBtn: "Yo",
    skillsLabel: "Habilidades",
    skillsPlaceholder: "En una línea, en qué eres bueno",
    goalsLabel: "Busco conocer",
    goalsPlaceholder: "Qué tipo de personas quieres conocer",
    photoWallLabel: "Muro de fotos",
    photosTheir: "Sus fotos",
    photosHers: "Sus fotos",
    photosHis: "Sus fotos",
    photosMine: "Mis fotos",
    photoAdd: "Añadir foto",
    photoRemove: "Quitar esta foto",
    photoCaptionPlaceholder: "Añade una descripción…",
    photoPrev: "Foto anterior",
    photoNext: "Foto siguiente",
    photoSaveFailed: "No se pudo guardar la foto, inténtalo de nuevo.",
    avatarModerationHint: "Los avatares subidos pasan por una revisión automática de IA antes de mostrarse globalmente.",
    avatarRejected: "Tu avatar no pasó la revisión. Se mantuvo el anterior; los demás datos se guardaron.",
    avatarModerationBusy: "El servicio de revisión no está disponible temporalmente. Prueba el avatar más tarde; los demás datos se guardaron.",
    profileSyncFailed: "No se pudo sincronizar tu perfil. Revisa tu red e inténtalo de nuevo.",
    savingBtn: "Guardando…",
    inboxTitle: "Notificaciones",
    inboxEmpty: "Aún no hay notificaciones. Las visitas a tu perfil y tus admiradores secretos aparecerán aquí.",
    inboxVisit: "{name} vio tu perfil",
    inboxLikedYou: "Alguien se ha fijado en ti (anónimo)",
    inboxLikedYouNamed: "{name} se ha fijado en ti",
    inboxMatch: "¡Tú y {name} os gustasteis mutuamente!",
    inboxChats: "Chats privados",
    inboxChatWith: "Sala privada con {name}",
  },
  fr: {
    tagline: "Rencontrez, quelque part sur Terre, celle ou celui qui vibre comme vous",
    pointTranslate: "Les messages sont traduits en temps réel — chacun lit dans sa langue",
    pointFree: "Gratuit, sans inscription — laissez le destin faire le reste",
    pointInstall: "Ajoutez-le à l'écran d'accueil et servez-vous-en comme une app",
    landingIntro:
      "Parlez dans votre langue, votre message passera quand même. Le hasard ne connaît pas de frontières : parfois, au fil des conversations, on croise quelqu'un qui pense comme soi. Allez voir ce que le monde ressent en ce moment — votre belle rencontre peut commencer ici.",
    landingNote: "C’est gratuit, sans inscription. Vous pouvez aussi l’ajouter à l’écran d’accueil du téléphone.",
    installBtn: "Installer sur l’écran d’accueil",
    installHintText: "Ajoutez WorldChat à l’écran d’accueil : elle s’ouvre plus vite.",
    installIosHint: "Dans Safari, touchez Partager → « Sur l’écran d’accueil » pour l’utiliser comme une app.",
    installMenuHint: "Installez-la depuis le menu du navigateur : « Ajouter à l’écran d’accueil ».",
    howTitle: "Comment ça marche",
    how1: "Choisissez votre langue et entrez : un nom d'invité vous est attribué, et vous pouvez définir un pseudo à tout moment dans les Réglages.",
    how2: "Entrez dans un salon par thème, ou ouvrez le lien qu'on vous a partagé.",
    how3: "Écrivez dans votre langue. Chacun lit dans la sienne, et « Voir l'original » montre le texte original de l'autre personne.",
    nameLabel: "Nom d'affichage",
    namePlaceholder: "Choisissez un nom",
    langLabel: "Ma langue",
    continueBtn: "Continuer",
    enterRoomNote: "Vous rejoindrez « {room} » après cette étape.",
    helloRooms: "Bonjour, {name} ! Choisissez un salon et discutez.",
    homeWelcome: "Bienvenue, {name} ! Nous sommes le {date}.",
    roomsHeading: "Salons",
    createRoomFee: "La création coûte {count}✦ étoiles (gagnez-en gratuitement via les pointages et publications)",
    changeIdentity: "Supprimer le compte",
    resetConfirmText: "La réinitialisation efface cette identité — profil, page, boîte de réception et étoiles — de façon définitive. Continuer avec une nouvelle identité ?",
    resetConfirmBtn: "Confirmer la réinitialisation",
    copyLink: "Copier le lien",
    copied: "Copié",
    recentRoomsHeading: "Salons récents",
    notFoundTitle: "Salon introuvable",
    notFoundBody: "Le salon « {room} » n'existe pas — le lien est peut-être erroné.",
    backToRooms: "Retour aux salons",
    privacyLink: "Confidentialité",
    termsLink: "Conditions",
    donateCnLink: "Soutenez-nous (WeChat/Alipay)",
    donateIntlLink: "Offrez-nous un café (Ko-fi)",
    leave: "← Quitter",
    connected: "Connecté",
    connecting: "Connexion…",
    reconnecting: "Reconnexion…",
    offlineBanner: "Connexion perdue, reconnexion en cours… Impossible d'envoyer des messages pour le moment.",
    joiningRoom: "Entrée dans le salon…",
    emptyRoom: "Pas encore de messages — dites bonjour !",
    inputPlaceholder: "Écrivez un message…",
    mentionEmpty: "Personne ne correspond dans le salon",
    membersEmpty: "Tu es la seule personne dans le salon pour l'instant",
    sendBtn: "Envoyer",
    showOriginal: "Voir l'original",
    hideOriginal: "Masquer l'original",
    feedRoomExpired: "Le salon que vous voulez rejoindre a expiré",
    feedImagesMore: "Plus",
    feedImagesTitle: "Photos du post",
    feedEditBtn: "Modifier",
    showTranslation: "Voir la traduction",
    hideTranslation: "Masquer la traduction",
    translating: "Traduction…",
    translationFailed: "Traduction indisponible — touchez pour voir l'original",
    inviteBtn: "Inviter",
    inviteCopied: "Lien d'invitation copié",
    report: "Signaler",
    reportPlaceholder: "Motif (facultatif)",
    submitting: "Envoi…",
    submitBtn: "Envoyer",
    cancel: "Annuler",
    reportDone: "Signalement reçu, merci",
    reportFailed: "Échec de l'envoi, réessayez plus tard",
    retryReport: "Réessayer",
    errReportRateLimited: "Vous signalez trop souvent, patientez un instant",
    errBadJson: "Message mal formé",
    errNotJoined: "Rejoignez d'abord le salon",
    errTooLong: "Message trop long, veuillez le raccourcir",
    errFiltered: "Message bloqué par le filtre, reformulez-le",
    errRateLimited: "Vous envoyez trop vite — faites une pause",
    errBadReport: "Impossible d'envoyer le signalement, réessayez",
    errFallback: "Une erreur est survenue, réessayez",
    roomLobbyTitle: "Accueil",
    roomLobbyTopic: "Discussion libre — rencontrez des gens du monde entier",
    roomTravelTitle: "Voyages",
    roomTravelTopic: "Destinations, conseils et histoires de route",
    roomFoodTitle: "Cuisine",
    roomFoodTopic: "Plats locaux, street food et cuisine maison",
    roomLanguageTitle: "Échange linguistique",
    roomLanguageTopic: "Enseignez-vous mutuellement — pratiquez l'oral et l'écrit",
    roomEnglishTitle: "Conversation anglaise",
    roomEnglishTopic: "Entraînez-vous à l'anglais courant avec Emma, l'IA",
    roomRoleplayTitle: "Voyage : demander son chemin",
    roomRoleplayTopic: "Itinéraires, restaurants et hôtels avec Marco, l'IA",
    roomSmalltalkTitle: "Papotage",
    roomSmalltalkTopic: "Discussions légères du quotidien avec Luna, l'IA",
    userRoomsHeading: "Salons de la communauté",
    createRoom: "Créer un salon",
    roomTitleLabel: "Titre du salon",
    roomTitlePlaceholder: "Nommez votre salon (1–40 caractères)",
    roomTopicLabel: "Thème (facultatif)",
    roomTopicPlaceholder: "De quoi parle ce salon ? (80 caractères max)",
    durationLabel: "Ouvert pendant",
    duration1h: "1 heure",
    duration3h: "3 heures",
    duration12h: "12 heures",
    duration24h: "24 heures",
    createSubmit: "Créer",
    creating: "Création…",
    roomCreated: "Votre salon est prêt ! Partagez le lien avec vos amis avant la fermeture :",
    occupants: "{count} dans le salon",
    occupantsTotal: "{count} personnes",
    closesInMinutes: "Ferme dans {count} min",
    closesInHours: "Ferme dans {count} h",
    errCreateRateLimited: "Trop de créations — réessayez dans une heure",
    errCreateFull: "Trop de salons ouverts ; réessayez quand certains se seront fermés",
    errCreateInvalid: "Ajustez les champs puis réessayez",
    errCreateFallback: "Impossible de créer le salon, réessayez",
    errLoadRooms: "Impossible de charger les salons ; nouvelle tentative automatique",
    roomClosedTitle: "Salon fermé",
    roomClosedBody: "Ce salon a atteint son heure de fermeture. Consultez la liste pour en trouver d'autres.",
    roomClosedBanner: "Le salon est fermé : vous ne pouvez plus envoyer de messages.",
    errRoomClosed: "Salon fermé",
    inviteHint: "Tout seul ici ? Copiez le lien d'invitation et amenez un ami.",
    loadingRoom: "Ouverture du salon…",
    feedLoading: "Chargement des publications…",
    themeLabel: "Fond du salon",
    themeDefault: "Par défaut (aucun)",
    bgChangeBtn: "Fond",
    bgUploadLabel: "Téléverser une image",
    bgUploadNote:
      "Merci de téléverser des images appropriées (paysages, illustrations, etc.). Les contenus pornographiques, violents ou politiquement sensibles sont interdits ; l'image est supprimée automatiquement à la fermeture du salon.",
    bgClearBtn: "Rétablir le fond par défaut",
    bgUploading: "Téléversement du fond…",
    errCreateFiltered: "Le titre ou le sujet ressemble à du spam — modifiez puis réessayez",
    errBgTooLarge: "Image trop grande — essayez une image plus petite ou recadrée",
    errBgFormat: "Impossible de traiter cette image — essayez-en une autre",
    errBgForbidden: "Seul le créateur du salon peut modifier le fond",
    errBgSave: "Impossible d'enregistrer le fond, réessayez plus tard",
    settingsBtn: "Moi",
    settingsTitle: "Mon profil",
    avatarLabel: "Avatar",
    avatarUpload: "Téléverser une image",
    avatarHintUpload: "Ajouter une photo",
    avatarReset: "Par défaut",
    avatarHint: "Les images sont comprimées à 192px et environ 100 Ko ; sinon un avatar en aplat de couleur est généré pour votre identité.",
    avatarTooLarge: "Image trop grande ou échec du traitement — essayez une autre",
    nicknameLabel: "Pseudo",
    nicknameHint: "Laissez vide pour utiliser le nom d'invité dans votre langue : {name}",
    genderLabel: "Genre",
    genderMale: "Homme",
    genderFemale: "Femme",
    genderOther: "Autre",
    genderPrivate: "Je préfère ne pas dire",
    unsetOption: "Non défini",
    ageLabel: "Âge",
    regionLabel: "Pays",
    agePlaceholder: "13–120, facultatif",
    errAgeInvalid: "L'âge doit être un entier entre 13 et 120",
    errAgeTooYoung: "Il faut avoir au moins 13 ans pour utiliser ce service",
    jobLabel: "Métier",
    hobbiesLabel: "Passions",
    bioLabel: "Présentation",
    saveBtn: "Enregistrer",
    closeBtn: "Fermer",
    profileCardEmpty: "Cette personne n'a pas encore rempli son profil.",
    viewProfileHome: "Voir le profil",
    profileHomeLocked: "La page de profil n'est pas disponible pour le moment.",
    backToChat: "Retour au chat",
    editProfile: "Modifier le profil",
    likeBtn: "Coup de cœur",
    likeDone: "Envoyé",
    crushHint: "Un coup de cœur lui dit que tu l'apprécies : il reçoit une alerte et ton nom rejoint sa liste. S'il envoie un coup de cœur à son tour, vous matchez et un salon privé s'ouvre pour vous deux pendant 24 heures.",
    crushSentNote: "Coup de cœur envoyé",
    crushDupNote: "Tu as déjà un coup de cœur pour cette personne",
    matchTitle: "C'est réciproque !",
    matchBody: "{name} et vous vous avez un coup de cœur mutuel. Un salon privé rien que pour vous deux s'ouvre, disponible 24 heures, puis détruit automatiquement.",
    enterMatchRoom: "Ouvrir la discussion privée",
    matchRoomFailed: "Vous avez un match, mais la création du salon privé a échoué (limite de salons atteinte). Réessayez plus tard",
    pendingMatchBanner: "Coup de cœur mutuel avec {name} : le salon privé est encore ouvert (valable 24 heures).",
    visitToast: "{name} a vu votre profil",
    likedYouToast: "Quelqu'un a un coup de cœur pour vous",
    visitorsHeading: "Qui a vu votre profil récemment",
    visitorsEmpty: "Personne n'a encore vu votre profil. Allez dire bonjour dans un salon.",
    countryLabel: "Pays/Région",
    countryAuto: "Détection automatique",
    tabHome: "Accueil",
    tabBuddies: "Copains",
    tabFeed: "Fil",
    tabRooms: "Salons",
    tabMe: "Moi",
    hotRoomsHeading: "Salons populaires",
    roomOwner: "Hôte",
    roomAdmin: "Admin",
    homeEmptyHot: "Impossible de charger les salons populaires. Voyez l'onglet Salons.",
    hotBadge: "Hot",
    starsName: "Étoiles",
    meWalletHeading: "Mes étoiles",
    checkinTitle: "Pointage quotidien",
    checkinBtn: "Pointer et recevoir {count} ✦",
    checkinClaimed: "Déjà récupéré aujourd'hui",
    checkinStreak: "{count} jours d'affilée",
    checkinDay: "Jour {count}",
    checkinDay7: "Jour 7",
    errCheckinClaimed: "Vous avez déjà récupéré les Étoiles du jour.",
    errCheckinFailed: "Échec du pointage. Réessayez plus tard.",
    errLoadWallet: "Impossible de charger votre portefeuille d'Étoiles. Réessayez plus tard.",
    buddiesPlaceholderTitle: "Les copains arrivent bientôt",
    buddiesPlaceholderBody: "C'est ici que vous trouverez des copains de chat qui vous ressemblent. C'est en chantier ; en attendant, dites bonjour dans les salons.",
    feedPlaceholderTitle: "Le fil arrive bientôt",
    feedPlaceholderBody: "C'est ici que vous verrez ce que tout le monde raconte. C'est en chantier ; en attendant, passez dans un salon.",
    buddiesFollowingLabel: "Abonnements",
    buddiesFansLabel: "Abonnés",
    buddiesEmptyFollowing: "Personne pour l'instant. Quand vous rencontrez quelqu'un de sympathique, touchez « S'abonner » sur son profil.",
    buddiesEmptyFans: "Pas encore d'abonnés. Discutez dans les salons et publiez des nouveautés — on vous trouvera.",
    buddiesLoadFailed: "Impossible de charger la liste.",
    unfollowBtn: "Se désabonner",
    retryBtn: "Réessayer",
    feedComposerPlaceholder: "Dites quelque chose (280 caractères max)…",
    composeAddImage: "Ajouter une photo",
    composeTopicPlaceholder: "Ajouter un sujet (ex : cuisine)",
    composeRoomAdd: "Joindre une de mes salles",
    composeRoomPickTitle: "Choisissez une salle à joindre",
    composeDraftPrompt: "Pas encore publié — enregistrer dans les brouillons ?",
    composeDraftSave: "Enregistrer le brouillon",
    composeDraftLeave: "Ne pas enregistrer",
    composeImgFailed: "Impossible de traiter cette photo — essayez-en une autre",
    feedSubmitBtn: "Publier",
    feedPosted: "Publié",
    feedPostReward: "Publié : +2 ✦ (les 3 premières publications de la journée)",
    feedEmpty: "Aucune publication pour l'instant. Soyez le premier à partager.",
    feedEmptyOther: "Cet utilisateur n'a pas encore de publication.",
    feedLoadFailed: "Impossible de charger le fil.",
    feedDeleteBtn: "Supprimer",
    composeEditTitle: "Modifier le post",
    composeEditSave: "Enregistrer",
    actionFollow: "S'abonner",
    actionFollowDone: "Abonné",
    actionGreet: "Dire bonjour",
    actionInvite: "Inviter",
    inviteSent: "Invitation envoyée",
    actionGift: "Offrir un cadeau",
    aiBadge: "Admin IA",
    giftTitle: "Offrir un cadeau",
    giftBalance: "Mon solde : {count} ✦",
    giftConfirmAsk: "Envoyer {item} ({count}✦) à {name} ?",
    giftConfirmYes: "Envoyer",
    giftConfirmNo: "Annuler",
    giftSent: "Envoyé — le cadeau est dans son inventaire",
    giftsHeading: "Cadeaux reçus",
    giftsEmpty: "Pas encore de cadeaux.",
    giftFrom: "{name} a offert {count} ✦",
    giftItemFlower: "Fleur",
    giftItemCandy: "Bonbon",
    giftItemTeddy: "Ours en peluche",
    giftItemDiamond: "Diamant",
    giftItemCrown: "Couronne",
    giftItemChoco: "Chocolat",
    giftItemCar: "Voiture",
    giftFromItem: "{name} vous a offert un {item} ({count} ✦)",
    roomGiftTitle: "Offrir un cadeau",
    roomGiftPickTarget: "Choisissez qui le reçoit",
    roomGiftSend: "Offrir {item} ({count} ✦)",
    roomGiftBanner: "{from} a offert un {item} à {to} !",
    greetTitle: "Dire bonjour",
    greetPlaceholder: "Ajoutez une courte présentation (60 caractères max)",
    greetHint: "L'envoi coûte {count} ✦ ; la réponse est gratuite. Si la personne répond, un salon privé rien que pour vous deux s'ouvre pour 24 heures.",
    greetSendBtn: "Envoyer ({count} ✦)",
    greetSent: "Livré dans sa boîte de réception — attendez sa réponse",
    inboxGift: "{name} vous a offert {count} ✦",
    inboxGiftItem: "{name} vous a offert {item} — vendez-le dans l’inventaire pour {count}✦",
    inboxGreet: "{name} vous dit bonjour",
    inboxInvite: "{name} vous a invité dans son salon",
    inboxClosing: "Votre salon « {room} » ferme dans 5 minutes",
    inboxPostRemoved: "Votre salon « {room} » a expiré — les publications liées ont été supprimées",
    inboxFollowIn: "{name} vous suit",
    inboxFollowOut: "Vous suivez {name}",
    inboxFollowPost: "{name} (que vous suivez) a publié une nouvelle publication",
    inboxFollowRoom: "{name} (que vous suivez) a ouvert un nouveau salon — touchez pour entrer",
    inboxFollowJoin: "{name} (que vous suivez) a rejoint un salon — touchez pour voir",
    inboxMention: "{name} vous a @mentionné dans {room}",
    errFollowBlocked: "Cette personne n'accepte pas de nouveaux abonnés",
    blockBtn: "Interdire le suivi",
    unblockBtn: "Autoriser le suivi",
    meGiftsCard: "Mes cadeaux",
    meGiftsHint: "Touchez pour ouvrir l'inventaire et vendre au prix plein",
    propsOpenBtn: "Inventaire",
    propsTitle: "Inventaire",
    propsHint: "Vos cadeaux sont ici — vendez-les au prix plein contre des étoiles",
    propsSellBtn: "Vendre +{total}✦",
    propsSoldNote: "{count} vendu(s), +{total}✦",
    giftSoldTag: "Vendu",
    walletGiftSell: "Cadeau vendu",
    errInsufficientBalance: "Pas assez de ✦ — réclamez d'abord les étoiles du jour dans l'onglet Accueil",
    errDailyLimit: "Vous avez épuisé vos publications du jour (5 par jour) — à demain",
    greetDupToast: "Vous avez déjà salué aujourd'hui. Revenez demain.",
    errAlreadyFollowing: "Vous vous êtes déjà abonné à cette personne",
    discoverTitle: "Copains",
    filterAll: "Tous",
    filterUnknown: "Inconnu",
    filterDone: "OK",
    filterReset: "Réinitialiser",
    filterTitle: "Filtres",
    filterGender: "Genre",
    filterCountry: "Pays",
    filterAge: "Âge",
    ageRange1317: "13-17 ans",
    ageRange1824: "18-24 ans",
    ageRange2534: "25-34 ans",
    ageRange3549: "35-49 ans",
    ageRange50p: "50+",
    searchPlaceholder: "Rechercher un nom ou un ID (flou)",
    discoverEmpty: "Aucun utilisateur ne correspond aux filtres.",
    discoverLoadFailed: "Impossible de charger la liste.",
    greetDefaultText: "Salut, devenons amis !",
    discoverGreetHint: "Dire bonjour coûte 5 ✦ ; s'il répond, un salon privé s'ouvre",
    meFollowingCount: "{count} abonnements",
    meFollowersCount: "{count} abonnés",
    meStatStreak: "Jours de connexion",
    meStreakMore: "encore {days} jours pour {reward}✦",
    meStatLikedYou: "Ont un coup de cœur",
    meLikedYouHint: "Touchez pour voir qui",
    likedYouTitle: "Personnes qui vous likent",
    likedYouIntro: "Elles ont un coup de cœur pour vous — rendez-le pour matcher et discuter",
    likedYouEmpty: "Personne n'a de coup de cœur pour vous — discutez dans des salons",
    likedYouLoadFailed: "Impossible de charger la liste",
    meFeedRow: "Moments",
    feedNeedProfile: "Complétez votre profil pour publier. Vous pouvez déjà lire.",
    profileTabProfile: "Profil",
    profileTabFeed: "Publications",
    profileTabAchievements: "Réussites",
    achStreakLabel: "Série de connexions",
    achDaysLabel: "Connexions totales",
    achMilestonesHeading: "Jalons",
    achStarsLabel: "Étoiles",
    achFansLabel: "Abonnés",
    achGreetsLabel: "Coucous reçus",
    achGiftsLabel: "Cadeaux reçus",
    achRewardsHeading: "Récompenses",
    achRewardsEmpty: "Rien pour l'instant — connecte-toi depuis l'accueil pour gagner des étoiles",
    achMsStreak7: "Série de 7 jours",
    achMsStreak30: "Série de 30 jours",
    achMsDays30: "30 connexions",
    achMsDays100: "100 connexions",
    achMsFans10: "10 abonnés",
    achMsFans50: "50 abonnés",
    achMsGifts1: "Premier cadeau",
    achMsGifts10: "10 cadeaux",
    achMsGreets10: "10 coucous",
    walletCheckin: "Connexion quotidienne",
    walletPostBonus: "Bonus de publication",
    walletGiftSend: "Cadeau envoyé",
    walletGiftRecv: "Cadeau reçu",
    walletGreetSend: "Coucou envoyé",
    walletRoomCreate: "Salon créé",
    meBtn: "Moi",
    skillsLabel: "Compétences",
    skillsPlaceholder: "En une ligne, ce que vous savez faire",
    goalsLabel: "Je cherche",
    goalsPlaceholder: "Quel genre de personnes vous voulez rencontrer",
    photoWallLabel: "Mur de photos",
    photosTheir: "Ses photos",
    photosHers: "Ses photos",
    photosHis: "Ses photos",
    photosMine: "Mes photos",
    photoAdd: "Ajouter une photo",
    photoRemove: "Supprimer cette photo",
    photoCaptionPlaceholder: "Ajouter une légende…",
    photoPrev: "Photo précédente",
    photoNext: "Photo suivante",
    photoSaveFailed: "Impossible d'enregistrer la photo, veuillez réessayer.",
    avatarModerationHint: "Les avatars envoyés passent par une vérification IA automatique avant d'être visibles globalement.",
    avatarRejected: "Votre avatar n'a pas passé la vérification. L'ancien a été conservé ; les autres champs sont enregistrés.",
    avatarModerationBusy: "Le service de vérification est momentanément indisponible. Réessayez l'avatar plus tard ; les autres champs sont enregistrés.",
    profileSyncFailed: "Impossible de synchroniser votre profil. Vérifiez votre réseau et réessayez.",
    savingBtn: "Enregistrement…",
    inboxTitle: "Notifications",
    inboxEmpty: "Pas encore de notifications. Les visites de profil et vos admirateurs secrets apparaîtront ici.",
    inboxVisit: "{name} a vu votre profil",
    inboxLikedYou: "Quelqu'un a un faible pour vous (anonyme)",
    inboxLikedYouNamed: "{name} a un coup de cœur pour vous",
    inboxMatch: "Vous et {name} vous êtes plus mutuellement !",
    inboxChats: "Discussions privées",
    inboxChatWith: "Salon privé avec {name}",
  },
}

export function t(lang: LanguageCode, key: keyof Strings, params?: Record<string, string>): string {
  const zh = STRINGS.zh
  if (!zh) return key
  const dict = STRINGS[lang] ?? zh
  let text = dict[key] ?? zh[key] ?? key
  if (params) {
    for (const [name, value] of Object.entries(params)) {
      text = text.replaceAll(`{${name}}`, value)
    }
  }
  return text
}

/** 服务端 error code → 本地化提示；未知 code 用通用文案，不透出服务端原文。 */
export function serverErrorMessage(lang: LanguageCode, code: string): string {
  const keyMap: Record<string, keyof Strings> = {
    bad_json: "errBadJson",
    not_joined: "errNotJoined",
    too_long: "errTooLong",
    filtered: "errFiltered",
    rate_limited: "errRateLimited",
    bad_report: "errBadReport",
    report_rate_limited: "errReportRateLimited",
    room_closed: "errRoomClosed",
  }
  return t(lang, keyMap[code] ?? "errFallback")
}

/** 内置房间的本地化标题与话题。 */
export function roomMeta(
  lang: LanguageCode,
  slug: string,
  fallback: { title: string; topic: string },
): { title: string; topic: string } {
  const keyMap: Record<string, [keyof Strings, keyof Strings]> = {
    lobby: ["roomLobbyTitle", "roomLobbyTopic"],
    travel: ["roomTravelTitle", "roomTravelTopic"],
    food: ["roomFoodTitle", "roomFoodTopic"],
    language: ["roomLanguageTitle", "roomLanguageTopic"],
    english: ["roomEnglishTitle", "roomEnglishTopic"],
    roleplay: ["roomRoleplayTitle", "roomRoleplayTopic"],
    smalltalk: ["roomSmalltalkTitle", "roomSmalltalkTopic"],
  }
  const keys = keyMap[slug]
  if (!keys) return fallback
  return { title: t(lang, keys[0]), topic: t(lang, keys[1]) }
}

/** 隐私说明（草稿）：只描述产品真实做的事，不虚构主体和承诺。 */
export function privacyDoc(lang: LanguageCode): DocSection[] {
  return {
    zh: [
      { h: "我们处理哪些信息", p: [
        "WorldChat 不设账号，不收集邮箱、手机号或支付信息。进入聊天时只需要一个显示名称和你的界面语言，它们保存在你浏览器的本地存储里，清除浏览器数据即删除。",
        "你发送的消息（含发送者显示名称、语言、时间）会保存在房间所在的服务器存储中。每个房间只保留最近约 100 条消息和它们的译文，供后来进入的人查看；用户自建的房间到期关闭时，房内消息与相关记录会被删除。",
        "房主上传的房间背景图片保存在房间存储中，房间关闭时会一并删除。",
        "国家/地区与可选资料：我们根据 Cloudflare 边缘网络在你连接时推断的国家/地区显示国旗，不保存你的原始 IP 地址。你在设置里填写的可选资料（头像、昵称、性别、年龄等）会展示给你所在房间的其他人；保存时会同步一份全局档案到服务器（见下方「全局资料、照片与通知」）。",
      ] },
      { h: "消息会交给翻译服务", p: [
        "为了让不同语言的人聊天，你发送的消息文本会交给机器翻译服务（当前包括 Cloudflare Workers AI、Google 与 MyMemory 的免费接口）生成译文，译文会缓存并展示给房间里其他人。",
        "在 AI 场景房中，近期消息也会发给 Workers AI 用来生成 AI 伙伴的回复。",
        "请勿在聊天中发送密码、证件号等敏感个人信息——消息内容会经过上述第三方服务。",
      ] },
      { h: "举报记录", p: [
        "当你举报一条消息时，消息编号、举报理由和你的显示名称会保存在房间存储中，用于处理滥用行为。每个房间最多保留最近 500 条举报记录。",
      ] },
      { h: "主页访客与心动", p: [
        "成员打开你的资料卡时会留下一条真实的访客记录（同一人在 10 分钟内只记一次，每个房间最多保留最近 50 条）。名单免费完整展示，我们不会编造或夸大访客。",
        "你点「心动」后，对方会收到一条「有人对你心动了」的实时提示，你的名字与国旗会实名进入对方的「心动你的人」列表（仅对方可见）；只有当对方也心动你（相互心动）时，双方身份才互相公开，并自动开一个只有你们两个人的私密房间。该房间不公开列出，24 小时到期后消息等全部内容自动销毁。心动与访客记录随房间关闭一并删除。",
      ] },
      { h: "全局资料、照片与通知", p: [
        "你在「设置」里保存资料时，会同步一份全局档案（昵称、国家/地区、头像、简介、技能、照片墙等）到服务器存储，用于在任何设备上展示同样的个人主页。上传的头像与照片会先经 AI 自动审核（当前为 Cloudflare Workers AI 的免费模型），被判定违规的图片不会保存、只保留审核结论；你手动选择的国家/地区会优先于自动探测结果。",
        "跨房间的通知记录（谁看过你的主页、谁心动了你、配对成功）保存在服务器，最多保留最近 50 条；每条只含名字与国旗快照，不存任何头像图片。他人可以在你的主页查看你的公开数字（星币余额、粉丝数、收到的招呼与礼物数量）。",
        "使用「换个身份」时，你的全局档案、照片墙、通知记录与私聊房间索引会立即从服务器删除。",
      ] },
      { h: "我们不做的事", p: [
        "本服务不投放广告、不出售用户数据、不做跨站追踪。",
      ] },
      { h: "说明的更新", p: [
        "功能变化时我们会更新本页。继续使用即视为接受更新后的说明。",
      ] },
    ],
    en: [
      { h: "What we process", p: [
        "WorldChat has no accounts. We don't collect email addresses, phone numbers, or payment information. Chatting only requires a display name and your interface language, both stored in your browser's local storage — clearing your browser data removes them.",
        "Messages you send (with display name, language, and time) are kept in server storage for the room. Each room keeps only the most recent ~100 messages and their translations so later visitors can catch up; when a user-created room closes at its time limit, its messages and related records are deleted.",
        "Room background images uploaded by the room's creator are stored with the room and deleted when it closes.",
        "Country/region and optional profile: your flag is inferred from the country Cloudflare's edge network sees when you connect; your raw IP address is never stored. Optional details you fill in Settings (avatar, nickname, gender, age, etc.) are shown to others in rooms you join; saving them also syncs a global profile to the server (see “Global profile, photos and notifications” below).",
      ] },
      { h: "Messages go to translation services", p: [
        "To let people chat across languages, the text of your messages is sent to machine-translation services (currently free tiers of Cloudflare Workers AI, Google, and MyMemory) to produce translations, which are cached and shown to others in the room.",
        "In AI-scenario rooms, recent messages are also sent to Workers AI to generate the AI companion's replies.",
        "Please don't send sensitive personal information such as passwords or ID numbers in chat — message text passes through the services above.",
      ] },
      { h: "Reports", p: [
        "When you report a message, the message ID, your reason, and your display name are stored with the room to handle abuse. Each room keeps at most the latest 500 reports.",
      ] },
      { h: "Profile visits and crushes", p: [
        "When a member opens your profile card, a genuine visit record is kept (the same person is counted once per 10 minutes, and each room keeps at most the latest 50 entries). The list is shown in full and for free — visits are never fabricated or inflated.",
        "When you press \"Crush\", the other person receives a \"someone has a crush on you\" nudge, and your name and flag are recorded (only for them) in their liked-by list. Only if they crush you back (a mutual match) are both identities revealed, and a private room just for the two of you opens automatically. It is not publicly listed, and after 24 hours all of its content — messages included — is automatically destroyed. Crush and visit records are deleted along with the room when it closes.",
      ] },
      { h: "Global profile, photos and notifications", p: [
        "When you save Settings, a global profile (nickname, country/region, avatar, bio, skills, photo wall, etc.) is synced to server storage so your profile page looks the same everywhere. Uploaded avatars and photos go through automatic AI review first (currently Cloudflare Workers AI free models); images judged inappropriate are never stored — only the review verdict is kept. A country/region you pick manually overrides automatic detection.",
        "Cross-room notification records (profile visits, crushes, matches) are kept in server storage, at most the latest 50; each entry holds only a name and flag snapshot — never any avatar image. Others can see your public numbers on your profile (stars balance, fans, and counts of greets and gifts received).",
        "Using \"Change identity\" immediately deletes your global profile, photo wall, notifications and private-chat room index from the server.",
      ] },
      { h: "What we don't do", p: [
        "This service runs no ads, sells no user data, and does no cross-site tracking.",
      ] },
      { h: "Changes to this notice", p: [
        "We'll update this page as the product changes. Continued use means you accept the updated notice.",
      ] },
    ],
    ja: [
      { h: "扱う情報", p: [
        "WorldChat にはアカウントがなく、メールアドレス・電話番号・支払い情報は収集しません。チャットに必要なのは表示名とインターフェース言語だけで、どちらもブラウザのローカルストレージに保存されます。ブラウザのデータを削除すれば消えます。",
        "送信したメッセージ（表示名・言語・時刻を含む）は、その部屋のサーバー保存領域に保存されます。各部屋には直近の約 100 件のメッセージとその翻訳だけが残り、後から入った人が会話を追えます。ユーザー作成の部屋は期限で閉じるとき、メッセージと関連記録が削除されます。",
        "作成者がアップロードした部屋の背景画像は部屋の保存領域に保存され、部屋が閉じるときに削除されます。",
        "国/地域と任意のプロフィール：国旗は、接続時に Cloudflare のエッジネットワークが推断した国/地域に基づいて表示され、元の IP アドレスは保存しません。設定で入力した任意のプロフィール（アイコン・ニックネーム・性別・年齢など）は端末内にのみ保存され、参加した部屋の他の人に表示されます。",
      ] },
      { h: "メッセージは翻訳サービスに渡されます", p: [
        "異なる言語どうしの会話を可能にするため、メッセージ本文は機械翻訳サービス（現在は Cloudflare Workers AI・Google・MyMemory の無料枠）に送られて翻訳され、その訳文はキャッシュされて部屋の他の人に表示されます。",
        "AI シナリオの部屋では、直近のメッセージは AI パートナーの返信生成のため Workers AI にも送られます。",
        "パスワードや身分証番号などの機密個人情報はチャットで送らないでください。本文は上記のサービスを経由します。",
      ] },
      { h: "通報記録", p: [
        "メッセージを通報すると、メッセージ ID・理由・あなたの表示名が、不正利用への対応のため部屋の保存領域に記録されます。各部屋には直近 500 件までの通報が残ります。",
      ] },
      { h: "プロフィール訪問と「気になる」", p: [
        "メンバーがあなたのプロフィールカードを開くと、実際の訪問記録が残ります（同一人物は 10 分間に 1 回のみ記録、各部屋で直近 50 件まで）。一覧は無料で全文表示され、訪問数を捏造したり水増ししたりすることはありません。",
        "「気になる」を送ると、相手には「誰かがあなたに気になりました」という通知が届き、あなたの名前と国旗が相手だけに見えるリストに記録されます。相手もあなたに「気になる」を送り返した（相思相愛の）場合のみ、お互いの身元が公開され、二人だけのプライベートルームが自動で開かれます。この部屋は公開リストには載らず、24 時間後にメッセージを含む全内容が自動的に消去されます。「気になる」と訪問記録は部屋の閉鎖と一緒に削除されます。",
      ] },
      { h: "グローバルプロフィール・写真・通知", p: [
        "設定を保存すると、グローバルプロフィール（ニックネーム・国/地域・アイコン・自己紹介・スキル・フォトウォールなど）がサーバー保存領域に同期され、どの端末でも同じプロフィールページが表示されます。アップロードしたアイコンと写真は先に AI の自動審査（現在は Cloudflare Workers AI の無料モデル）を受け、違反と判定された画像は保存されず審査結果だけが残ります。手動で選んだ国/地域は自動検出より優先されます。",
        "部屋をまたぐ通知記録（プロフィール訪問・「気になる」・マッチ）はサーバーに保存され、直近 50 件まで。各記録には名前と国旗のスナップショットのみが含まれ、アイコン画像は保存されません。他の人は、あなたのページで公開数値（スター残高・ファン数・受け取ったあいさつとギフトの件数）を見ることができます。",
        "「身元を変更」を使うと、グローバルプロフィール・フォトウォール・通知・チャットルームの索引がサーバーから即座に削除されます。",
      ] },
      { h: "行わないこと", p: [
        "本サービスは広告を掲載せず、ユーザーデータを販売せず、サイト横断トラッキングも行いません。",
      ] },
      { h: "本説明の更新", p: [
        "機能の変化に応じて本ページを更新します。更新後も利用を続けると、更新後の説明に同意したものとみなされます。",
      ] },
    ],
    es: [
      { h: "Qué tratamos", p: [
        "WorldChat no tiene cuentas: no recopilamos correos, números de teléfono ni datos de pago. Para chatear solo hacen falta un nombre para mostrar y tu idioma, guardados en el almacenamiento local de tu navegador; borrar los datos del navegador los elimina.",
        "Los mensajes que envías (con nombre, idioma y hora) se guardan en el almacenamiento del servidor de la sala. Cada sala conserva solo los últimos ~100 mensajes y sus traducciones, para que quien entre después pueda ponerse al día; cuando una sala creada por usuarios se cierra al vencer su plazo, sus mensajes y registros relacionados se eliminan.",
        "Las imágenes de fondo subidas por quien creó la sala se guardan con la sala y se eliminan cuando esta se cierra.",
        "País/región y perfil opcional: tu bandera se deduce del país que la red periférica de Cloudflare ve al conectarte; tu IP original nunca se guarda. Los datos opcionales que completes en Ajustes (avatar, apodo, género, edad, etc.) se guardan solo en tu dispositivo y se muestran a los demás en las salas en las que entres.",
      ] },
      { h: "Los mensajes pasan por servicios de traducción", p: [
        "Para que personas de distintos idiomas conversen, el texto de tus mensajes se envía a servicios de traducción automática (actualmente los niveles gratuitos de Cloudflare Workers AI, Google y MyMemory); las traducciones se guardan en caché y se muestran al resto de la sala.",
        "En las salas con escenarios de IA, los mensajes recientes también se envían a Workers AI para generar las respuestas del compañero IA.",
        "No envíes en el chat información personal sensible como contraseñas o números de identidad: el texto pasa por los servicios anteriores.",
      ] },
      { h: "Denuncias", p: [
        "Al denunciar un mensaje, el identificador del mensaje, tu motivo y tu nombre se guardan con la sala para tratar abusos. Cada sala conserva como máximo las últimas 500 denuncias.",
      ] },
      { h: "Visitas al perfil y «me gusta»", p: [
        "Cuando un miembro abre tu tarjeta de perfil, se guarda un registro real de visita (la misma persona solo se cuenta una vez cada 10 minutos, y cada sala conserva como máximo las últimas 50 entradas). La lista se muestra completa y gratis: nunca se inventan ni se inflan visitas.",
        "Al pulsar «Me gusta», la otra persona recibe un aviso de «alguien te ha enviado un me gusta», y tu nombre y bandera quedan registrados en su lista (visible solo para ella). Solo si esa persona también te envía uno (interés mutuo) se revelan ambas identidades y se abre automáticamente una sala privada solo para los dos. No aparece en la lista pública y, tras 24 horas, todo su contenido —incluidos los mensajes— se destruye automáticamente. Los registros de «me gusta» y de visitas se eliminan junto con la sala al cerrarse.",
      ] },
      { h: "Perfil global, fotos y notificaciones", p: [
        "Al guardar los ajustes, se sincroniza un perfil global (apodo, país/región, avatar, bio, habilidades, muro de fotos, etc.) al almacenamiento del servidor para que tu página de perfil sea igual en todos los dispositivos. Los avatares y fotos subidos pasan antes por una revisión automática de IA (actualmente los modelos gratuitos de Cloudflare Workers AI); las imágenes consideradas inadecuadas nunca se guardan — solo se conserva el veredicto. El país/región que elijas manualmente tiene prioridad sobre la detección automática.",
        "Los registros de notificaciones entre salas (visitas al perfil, «me gusta», coincidencias) se guardan en el servidor, como máximo las últimas 50; cada entrada solo contiene nombre y bandera, nunca imágenes de avatar. Otras personas pueden ver tus cifras públicas en tu perfil (saldo de estrellas, seguidores y cantidad de saludos y regalos recibidos).",
        "Al usar «Cambiar de identidad», tu perfil global, muro de fotos, notificaciones e índice de salas privadas se eliminan de inmediato del servidor.",
      ] },
      { h: "Lo que no hacemos", p: [
        "Este servicio no muestra publicidad, no vende datos de usuarios y no hace rastreo entre sitios.",
      ] },
      { h: "Cambios en este aviso", p: [
        "Actualizaremos esta página cuando cambie el producto. Seguir usándola implica aceptar la versión actualizada.",
      ] },
    ],
    fr: [
      { h: "Ce que nous traitons", p: [
        "WorldChat n'a pas de comptes : nous ne collectons ni e-mail, ni numéro de téléphone, ni informations de paiement. Discuter ne demande qu'un nom d'affichage et votre langue d'interface, conservés dans le stockage local de votre navigateur — effacer les données du navigateur les supprime.",
        "Les messages que vous envoyez (avec nom, langue et horodatage) sont conservés dans le stockage du salon. Chaque salon ne garde que les ~100 derniers messages et leurs traductions, afin que les nouveaux arrivants puissent suivre ; quand un salon créé par un utilisateur se ferme à l'échéance, ses messages et données associées sont supprimés.",
        "Les images de fond téléversées par le créateur du salon sont conservées avec le salon et supprimées à sa fermeture.",
        "Pays/région et profil facultatif : votre drapeau est déduit du pays que le réseau Edge de Cloudflare voit lors de la connexion ; votre adresse IP d'origine n'est jamais conservée. Les renseignements facultatifs saisis dans les Réglages (avatar, pseudo, genre, âge, etc.) restent sur votre appareil et sont montrés aux autres membres des salons que vous rejoignez.",
      ] },
      { h: "Les messages passent par des services de traduction", p: [
        "Pour permettre des conversations multilingues, le texte de vos messages est envoyé à des services de traduction automatique (actuellement les offres gratuites de Cloudflare Workers AI, Google et MyMemory) ; les traductions sont mises en cache et affichées aux autres membres du salon.",
        "Dans les salons à scénarios IA, les messages récents sont également envoyés à Workers AI pour générer les réponses du compagnon IA.",
        "N'envoyez pas en chat d'informations personnelles sensibles (mots de passe, numéros de pièce d'identité) : le texte transite par ces services.",
      ] },
      { h: "Signalements", p: [
        "Lorsque vous signalez un message, l'identifiant du message, votre motif et votre nom sont conservés avec le salon pour traiter les abus. Chaque salon garde au plus les 500 derniers signalements.",
      ] },
      { h: "Visites de profil et coups de cœur", p: [
        "Quand un membre ouvre votre carte de profil, une visite réelle est enregistrée (une même personne n'est comptée qu'une fois par 10 minutes, et chaque salon garde au plus les 50 dernières entrées). La liste est affichée en entier et gratuitement — les visites ne sont jamais inventées ni gonflées.",
        "Lorsque vous appuyez sur « Coup de cœur », l'autre personne reçoit une alerte « quelqu'un a un coup de cœur pour vous », et votre nom et votre drapeau sont enregistrés dans sa liste (visible par elle seule). Ce n'est que si elle a aussi un coup de cœur pour vous (réciprocité) que les deux identités sont dévoilées et qu'un salon privé rien que pour vous deux s'ouvre automatiquement. Il n'apparaît pas dans la liste publique et, après 24 heures, tout son contenu — messages compris — est automatiquement détruit. Les enregistrements de coups de cœur et de visites sont supprimés avec le salon à sa fermeture.",
      ] },
      { h: "Profil global, photos et notifications", p: [
        "Lorsque vous enregistrez vos réglages, un profil global (pseudo, pays/région, avatar, bio, compétences, mur de photos, etc.) est synchronisé vers le stockage du serveur afin que votre page de profil soit identique partout. Les avatars et photos envoyés passent d'abord par une vérification IA automatique (actuellement les modèles gratuits de Cloudflare Workers AI) ; les images jugées inappropriées ne sont jamais stockées — seul le verdict est conservé. Le pays/région que vous choisissez manuellement prime sur la détection automatique.",
        "Les notifications entre salons (visites de profil, coups de cœur, correspondances) sont conservées côté serveur, 50 au plus ; chaque entrée ne contient qu'un nom et un drapeau, jamais d'image d'avatar. Les autres membres peuvent voir vos chiffres publics sur votre profil (solde d'étoiles, abonnés, nombres de coucous et de cadeaux reçus).",
        "En utilisant « Changer d'identité », votre profil global, mur de photos, notifications et index de salons privés sont immédiatement supprimés du serveur.",
      ] },
      { h: "Ce que nous ne faisons pas", p: [
        "Ce service n'affiche aucune publicité, ne vend aucune donnée et n'effectue aucun suivi intersites.",
      ] },
      { h: "Mises à jour de cette notice", p: [
        "Nous mettrons cette page à jour avec le produit. Continuer à l'utiliser vaut acceptation de la version à jour.",
      ] },
    ],
  }[lang] ?? []
}

/** 服务条款（草稿）。 */
export function termsDoc(lang: LanguageCode): DocSection[] {
  return {
    zh: [
      { h: "服务性质", p: [
        "WorldChat 是免费的跨语言聊天服务，按「现状」提供，不承诺持续可用。我们可能调整功能，也可能停止服务。",
      ] },
      { h: "行为规范", p: [
        "禁止发布违法内容、骚扰他人、发布垃圾广告或恶意刷屏。违规消息会被过滤，举报会被记录并可能据此限制使用。",
        "上传的头像与照片会经 AI 自动审核；违规图片（色情、政治敏感等）会被拒绝且不会展示。请勿上传他人肖像或无权使用的图片。",
      ] },
      { h: "你发的内容由你负责", p: [
        "消息会展示给房间内的其他人，并由机器翻译成他们的语言。机器翻译可能出错，每条译文都可「查看原文」，请自行判断；对你发送的内容，责任由你本人承担。",
      ] },
      { h: "免责与责任限制", p: [
        "本服务不保证翻译正确或服务不中断。在法律允许的范围内，对因使用本服务产生的损失不承担责任。",
      ] },
      { h: "条款更新", p: [
        "条款如有更新会发布在本页。继续使用即视为接受更新后的条款。",
      ] },
    ],
    en: [
      { h: "Nature of the service", p: [
        "WorldChat is a free multilingual chat service provided \"as is\", with no promise of continuous availability. Features may change and the service may be discontinued.",
      ] },
      { h: "Conduct", p: [
        "Don't post illegal content, harass others, spam, or flood the room. Rule-breaking messages are filtered, and reports are recorded and may lead to restrictions.",
        "Uploaded avatars and photos go through automatic AI review; inappropriate images (sexual, politically sensitive, etc.) are rejected and never shown. Don't upload pictures of other people or images you have no right to use.",
      ] },
      { h: "You're responsible for what you send", p: [
        "Messages are shown to others in the room and machine-translated into their languages. Machine translation can be wrong — every translation has “Show original”, so judge for yourself. You remain responsible for the content you send.",
      ] },
      { h: "Disclaimers", p: [
        "We don't guarantee translation accuracy or uninterrupted service. To the extent permitted by law, we're not liable for losses arising from use of the service.",
      ] },
      { h: "Changes to these terms", p: [
        "Updates are published on this page. Continued use means you accept the updated terms.",
      ] },
    ],
    ja: [
      { h: "サービスの性質", p: [
        "WorldChat は無料の多言語チャットサービスで、「現状有姿」で提供され、継続的な可用性は保証されません。機能は変更されたり、サービスは終了する場合があります。",
      ] },
      { h: "行動規範", p: [
        "違法なコンテンツの投稿、他者への嫌がらせ、スパム広告、意図的な連投は禁止です。違反メッセージはフィルタリングされ、通報は記録され、利用制限の対象になることがあります。",
        "アップロードしたアイコンと写真は AI の自動審査を受けます。不適切な画像（性的・政治的に敏感なものなど）は拒否され、表示されません。他人の写真や利用権のない画像はアップロードしないでください。",
      ] },
      { h: "送信内容の責任", p: [
        "メッセージは部屋の他の人に表示され、機械翻訳されて伝わります。機械翻訳は誤ることがあり、すべての訳文に「原文を見る」が付きますのでご自身でご判断ください。送信内容に対する責任は送信者本人にあります。",
      ] },
      { h: "免責", p: [
        "翻訳の正確性やサービスの中断がないことは保証しません。法律で認められる範囲内で、本サービスの利用により生じた損失について責任を負いません。",
      ] },
      { h: "規約の更新", p: [
        "更新は本ページで公開します。更新後も利用を続けると、更新後の規約に同意したものとみなされます。",
      ] },
    ],
    es: [
      { h: "Naturaleza del servicio", p: [
        "WorldChat es un servicio de chat multilingüe gratuito ofrecido «tal cual», sin garantía de disponibilidad continua. Las funciones pueden cambiar y el servicio puede terminar.",
      ] },
      { h: "Comportamiento", p: [
        "No publiques contenido ilegal, acoses, hagas spam ni inundes la sala. Los mensajes que incumplan las normas se filtran, y las denuncias se registran y pueden derivar en restricciones.",
        "Los avatares y fotos subidos pasan por una revisión automática de IA; las imágenes inadecuadas (contenido sexual o políticamente sensible, por ejemplo) se rechazan y nunca se muestran. No subas fotos de otras personas ni imágenes sin derecho de uso.",
      ] },
      { h: "Responsabilidad por lo que envías", p: [
        "Los mensajes se muestran al resto de la sala y se traducen automáticamente a sus idiomas. La traducción automática puede fallar; toda traducción incluye «Ver original» para que juzgues por ti mismo. La responsabilidad del contenido enviado es tuya.",
      ] },
      { h: "Avisos", p: [
        "No garantizamos la exactitud de las traducciones ni la continuidad del servicio. En la medida permitida por la ley, no respondemos por pérdidas derivadas del uso del servicio.",
      ] },
      { h: "Cambios en los términos", p: [
        "Las actualizaciones se publican en esta página. Seguir usándolo implica aceptar los términos actualizados.",
      ] },
    ],
    fr: [
      { h: "Nature du service", p: [
        "WorldChat est un service de chat multilingue gratuit fourni « en l'état », sans garantie de disponibilité continue. Les fonctionnalités peuvent évoluer et le service peut être arrêté.",
      ] },
      { h: "Conduite", p: [
        "Ne publiez pas de contenus illégaux, ne harcelez personne, pas de spam ni de flood. Les messages non conformes sont filtrés, et les signalements sont enregistrés et peuvent entraîner des restrictions.",
        "Les avatars et photos envoyés passent par une vérification IA automatique ; les images inappropriées (contenu sexuel ou politiquement sensible, par exemple) sont refusées et jamais affichées. N'envoyez pas de photos d'autres personnes ni d'images que vous n'avez pas le droit d'utiliser.",
      ] },
      { h: "Responsabilité de vos envois", p: [
        "Les messages sont montrés aux autres membres du salon et traduits automatiquement dans leurs langues. La traduction automatique peut se tromper ; chaque traduction propose « Voir l'original » pour juger par vous-même. Vous restez responsable du contenu que vous envoyez.",
      ] },
      { h: "Avertissements", p: [
        "Nous ne garantissons ni l'exactitude des traductions ni la continuité du service. Dans la mesure permise par la loi, nous ne sommes pas responsables des pertes liées à l'utilisation du service.",
      ] },
      { h: "Mises à jour des conditions", p: [
        "Les mises à jour sont publiées sur cette page. Continuer à utiliser le service vaut acceptation des conditions à jour.",
      ] },
    ],
  }[lang] ?? []
}
