/**
 * 顶部语言切换器：与落地页「我的语言」是同一个 language，不另设「界面语言」。
 * 切换后整个界面文案、html lang、内置房间标题立即跟随；有身份时由上层写回
 * profile 持久化。左侧外挂当前语言国旗（下拉框外面的那面，2026-12-01）。
 */
import type { LanguageCode } from "../shared/types"
import { LANGUAGES, t } from "./i18n"

export default function LanguageSwitcher({
  language,
  onChange,
}: {
  language: LanguageCode
  onChange: (language: LanguageCode) => void
}) {
  const flag = LANGUAGES.find((l) => l.code === language)?.flag
  return (
    <span className="lang-picker">
      {flag && (
        <span className="lang-flag" aria-hidden="true">
          {flag}
        </span>
      )}
      <select
        className="lang-switcher"
        value={language}
        aria-label={t(language, "langLabel")}
        onChange={(e) => onChange(e.target.value as LanguageCode)}
      >
        {LANGUAGES.map(({ code, label }) => (
          <option key={code} value={code}>
            {label}
          </option>
        ))}
      </select>
    </span>
  )
}
