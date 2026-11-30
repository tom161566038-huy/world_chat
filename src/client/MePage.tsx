/**
 * 我的 tab（阶段 19A）：打卡卡 + 内联个人主页 + 设置/换身份入口。
 * ProfileHome 以 embedded 模式内联（不再是 overlay 弹层），
 * 主页访客名单维持 visits=null（真实名单依赖房间 WS，19B 再议 HTTP 化）。
 */
import type { LanguageCode, Profile } from "../shared/types"
import { getVisitorId } from "./api"
import CheckinCard from "./CheckinCard"
import ProfileHome from "./ProfileHome"
import { t } from "./i18n"
import { memberOf } from "./profile"

interface MePageProps {
  profile: Profile
  onOpenSettings: () => void
  onResetProfile: () => void
}

export default function MePage({ profile, onOpenSettings, onResetProfile }: MePageProps) {
  const lang: LanguageCode = profile.language
  return (
    <main className="setup">
      <h1>{t(lang, "tabMe")}</h1>
      <CheckinCard language={lang} />
      {/* 内联「我的」展示页（阶段 18 炫化版）：本地档案兜底 + /api/user 权威值合并 */}
      <ProfileHome
        embedded
        member={memberOf(profile, getVisitorId())}
        language={lang}
        isSelf
        visits={null}
        onBack={() => {}}
        onEditProfile={onOpenSettings}
      />
      {/* 设置 / 换身份：块级换行，沿用大厅的间距类 */}
      <button className="link settings-link" onClick={onOpenSettings}>
        {t(lang, "settingsBtn")}
      </button>
      <button className="link identity-link" onClick={onResetProfile}>
        {t(lang, "changeIdentity")}
      </button>
    </main>
  )
}
