// WorldChat 基础离线壳（阶段 5）：
// - 页面导航：网络优先，断网时回退到缓存的应用壳，再不行给离线页
// - 静态资源（/assets/、图标等带哈希/不变的文件）：缓存优先 + 后台更新
// - 不缓存 WebSocket 和跨域请求；离线发消息/翻译不在本阶段范围
// v5：阶段 20 房间卡片改版；v6：阶段 21 氛围摘要；v7：阶段 22 我的页改版；
// v8：统一浅色主题（去深浅色切换）；v9：我的页改版 + 心动实名列表；
// v10：建房收费 10✦ + 换身份移入设置二次确认 + 弹层统一 400px/顶栏；
// v11：官方房默认背景 + 蓝紫粉渐变洗层 + 房间底部房主卡/活跃成员条；
// v12：官方房暂不预置背景（功能保留）；房间列表封面改 banner 实图；
// v14：照片墙描述 + 全屏查看器 + 注销账户全局收敛（仅我的→设置，弹窗确认）；
// v15：房间列表底行（房主卡/共 N 人/在房成员头像条）；
// v16：搭子页改全站用户列表（筛选/搜索/一键打招呼）+ 顶部走马灯推送；
// v17：房间卡去右侧邀请按钮拉通全宽 + banner url() 修复 + 官方房共 N 人靠左；
// v18：关闭倒计时移到房间名右侧 + 每分钟自动刷新；
// v19：banner 房卡左侧粉纱 + 全卡白字 + 标题粗体；
// v20：他人主页顶部返回圆钮 + 底部操作条（送礼按钮挂 ✦ 图标）+ 去底部关闭；
// v21：房间 tab 问候语后不再拼国旗；
// v22：搭子页筛选下拉统一语言切换器样式 + 三筛选项加「未知」+ 提示行间距；
// v23：收件箱铃铛移到搭子页提示行右端 + 未读 (xx) + 新增 +xx 红色提示；
// v24：主页全屏背景墙（顶+左右到边、向下渐隐）+ 内容收白卡 + 动态空态分自己/他人 + 操作条固定底部；
// v25：打招呼只是通知（去回应/开房流程）+ 同一天同一人只能打一次 + 结果顶部 toast（行内提示移除）；
// v26：无背景房卡统一品牌冷渐变（浅蓝→紫→红）+ 整卡白字，房间 tab 与首页热门同款；
// v27：搭子页用户行统一同款渐变底 + 白字（有头像行叠加虚化背景），列表规格与房卡一致；
// v28：铃铛定档首页问候行右端 + 我的页顶栏星币同行右侧（搭子页撤铃铛）；
// v29：背景墙 fixed 不随内容滚 + contain 完整不裁切 + 虚化减轻；性别改蓝♂/粉♀符号（主页头部+档案行）；
// v30：礼物改具体物品标价（🌹小花5✦/🍫巧克力20✦/🚗小汽车100✦），送礼弹层与收礼列表同款；
// v31：铃铛改纯入口（点击进 /inbox 全屏消息页，二级页顶栏、消息按类型点击跳转，去底栏）；
// v32：房间内送礼物（输入框旁🎁入口 + 选人选礼物弹层 + 全房大字横幅 + 100✦ 档烟花粒子）；
// v33：官方 AI 管理员标记（主页头像旁 AI 徽章，管理员路由打标）；
// v34：搭子页筛选重构（性别独占+筛选弹层+模糊搜索高亮）+ 我的页布局（背景墙
// fixed/全宽下容器）+ 注销弹框统一 + 照片墙标题按身份性别；
// v35：他人主页返回钮 sticky 吸顶 + 性别裸符号放大 + 国旗与名字居中 + 背景墙铺满全宽；
// v36：我的页 tab 双线框去除 + 星币金色/数字在前 + 下拉箭头让位 + 筛选圆钮贴右 +
//      房卡「共N人」对齐与描述垂直居中 + 照片查看器 portal 二级页面化；
// v37：主页 hero 取头像中间放大虚化 + 我的页档案区去分层 + 档案性别行对齐 +
//      切 tab 回顶 + 底栏实心 SVG 大图标（搭子双人/房间三房/我的半身）+ 消息角标；
// v38：性别符号 SVG 化（档案行/主页徽章几何居中）+ 房间 tab 单房子图标 +
//      筛选弹层重置/完成中线对齐 + 动态发布页 /compose（笔形入口、配图、话题、
//      草稿）+ 帖子配图网格 + 房间列表撤自建房间标题与装桌面提示（迁入设置）；
// v39：动态帖子头部改头像行（圆形头像 + 左下角国旗角标 + 名字 + 国旗居中）；
// v40：铃铛未读只留红色 (xx)（看过消息页清零），删叠加的 +xx 闪烁提示；
// v41：动态头像行名字垂直居中（.link margin-top 压低问题）；
// v42：全站顶栏吸顶（左返回/中标题/右按钮统一规格）+ 消息行用户头像 +
//      主页背景墙去虚化改很淡原图 + 返回钮钉视口顶 + 用户面板吸顶铺白；
// v43：主页通栏改版——吸顶条贴屏幕最顶、白卡圆角占满屏宽、底部操作条
//      通栏固定、返回箭头改 SVG 居中；
// v44：返回钮左距=顶距(12px)；内容 panel 从头像一半高度处开始（头像半悬
//      在背景墙上）；
// v45：禁横向橡皮筋（html/body overscroll-behavior-x:none，首页整页拖动）
//      + 我的页星币/铃铛行去白底（透明吸顶）；
// v46：滚动跟手修复——overflow-x hidden→clip（不劫持根滚动层）+
//      他人主页 fixed 滚动层 overscroll-behavior:contain 防锁死 + 原生惯性；
// v47：动态正文按观察者语言翻译（查看原文切换）+ 帖头名字右侧改性别符号
//      （国旗留在头像角标）+ 搭子列表性别改 SVG 符号对齐；
// v48：搭子页简介按观察者语言翻译（名字保持原名 + 简介下方查看原文开关）；
// v49：发帖可附带自己的房间（发布页选房 + 帖子房间条点击直接进房）；
// v50：动态头像修好（上传头像懒加载显示真头像，不再只有首字母色块）；
// v51：帖子房间条过期点击弹 toast（「您要进入的房间已经过期了」）不再进房；
// v52：我的页对齐他人主页——背景墙半透明原图不虚化（顶部一段）、内容
//      收进上圆角直通屏底的白面板；
// v53：背景墙原图（heroImage 头像上传双压 1280px 高清版，修复小头像放大
//      锯齿）+ 我的页嵌入主页撤外层边框/内缩与上方卡片对齐；
// v55：聊天输入行单行化（发送 nowrap/礼物裸图标放大）；
// v56：API 网络优先（修发帖/删帖后列表不立刻刷新）+ 动态页笔钮按压
//      不再下沉 + 正文敲 @ 调房间列表 + 帖头时间与删除对齐
// v59：管理员四连修（欢迎新人/房卡露脸/点头像主页长按@/送管理员）+ 人数含管理员；
// v60：房间去语言切换器与国旗（语言统一首页右上角切换）+ @管理员必答 + 送礼致谢；
// v61：关注/粉丝列表接入我的页（计数可点）+ 主页操作条「心动」按钮（房间语境）
//      + 条款心动段落改实名口径；
// v62：主页弹层点空白处关闭；
// v63：邀请按钮只在房间语境显示（大厅主页移除，目标=当前房间显式传入）；
// v64：聊天输入框敲 @ 弹出在房成员选人列表（点选插入 @名字，@ 后打字过滤）；
// v65：@ 选人补上官方管理员（伪成员）；顶栏「共 N 人」可点开在房成员弹层（点人进主页）；
// v67：动态加载态（首次进动态页/主页动态 tab 不再空白）+ 主页动态按作者直查
//      （不再受全站最新 50 条窗口限制）+ 主页头部国籍展示 + 创建房间改通栏主按钮；
// v68：PC 响应式 v1（浅色小侧栏，已被 v69 替代）；
// v69：PC 布局参考 kayoujia（232px 全高侧栏+左对齐内容），误用了深色配色；
// v70：侧栏配色改回 WorldChat 浅色+玫瑰粉紫（只参考布局不参考配色）；
// v71：侧栏补 bottom:0 顶到底撑满全高（此前只缩在左上角）；
// v72：PC 放大一轮——侧栏 248px/品牌24px/导航项16px字+22px图标，内容区
//      880px 宽留白加大 h1 36px 正文 16px；
// v73：PC 再放大——侧栏 380px（导航项 32px 字 + 44px 图标 + 品牌 36px），
//      内容区整体 zoom 1.3（欢迎句等小字连排版一起放大）；
// v74：tab 文字 32→48px（用户要求三倍）；
// v75：真凶修复——.tabbar-label 手机样式写死 11px 盖掉按钮字号，桌面显式
//      48px；图标 44→32px 收一收；
// v76：tab 文字 48→24px（48 过巨，回调到舒适档）；
// v77：PC 尺寸完全对齐 kayoujia 原规格（232px 栏/14.5px 字/18px 图标/
//      内容 760px），撤 zoom——「老人机」评价回收放大路线；
// v78：桌面隐藏首页 h1（与侧栏品牌重复）+ 国籍从头 chips 挪到档案字段
//      「所在地」行（性别/年龄之后）；
const CACHE = "worldchat-shell-v78"
// Workers 静态资源会把 /offline.html 307 到 /offline（pretty URL），
// 这里直接用 /offline，避免预缓存到重定向响应
const SHELL = ["/", "/offline"]

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting()),
  )
})

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener("fetch", (event) => {
  const { request } = event
  if (request.method !== "GET") return

  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return

  if (request.mode === "navigate") {
    // 网络优先：在线时永远拿最新版本，同时刷新缓存。
    // 只缓存 2xx 响应——错误状态码（如限流页、5xx）进缓存会在离线时被当应用壳回放。
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) cachePut(request, response)
          return response
        })
        .catch(() =>
          caches
            .match(request)
            .then((hit) => hit ?? caches.match("/"))
            .then((hit) => hit ?? caches.match("/offline")),
        ),
    )
    return
  }

  // API（2026-12-02 修复）：网络优先——之前 /api/* 的 GET 落进下面的静态
  // 缓存优先分支，动态列表/删除后的重拉一直吃旧缓存（发帖、删帖要再刷
  // 一轮才看得到）。断网时回退缓存，在线永远拿最新的。
  if (url.pathname.startsWith("/api/")) {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) cachePut(request, response)
          return response
        })
        .catch(() => caches.match(request)),
    )
    return
  }

  // 静态资源：缓存优先，命中后后台刷新
  event.respondWith(
    caches.match(request).then((hit) => {
      const fetching = fetch(request)
        .then((response) => {
          if (response.ok) cachePut(request, response)
          return response
        })
        .catch(() => hit)
      return hit ?? fetching
    }),
  )
})

function cachePut(request, response) {
  const copy = response.clone()
  void caches.open(CACHE).then((cache) => cache.put(request, copy))
}
