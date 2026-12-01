/**
 * 「心动你的人」实名列表（2026-12-01）：我的页心动卡片点开的面板。
 * 数据 = 收件箱 liked_you 条目按发起者去重（GET /api/liked-you）。
 * 结构按产品口径：顶栏（左返回 + 居中标题）+ 一句简介 + 统一用户列表
 * （搭子页同款行样式：头像色块 + 名字 + 国旗 + 时间），点行开对方主页。
 */
import { useCallback, useEffect, useState } from "react"
import type { LanguageCode, LikedYouEntry } from "../shared/types"
import { fetchLikedYou, getVisitorId } from "./api"
import Avatar from "./Avatar"
import { flagEmoji } from "./profile"
import { t } from "./i18n"

function timeLabel(language: LanguageCode, at: number): string {
  return new Date(at).toLocaleString(language, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  })
}

export default function LikedYouPanel({
  language,
  onBack,
  onOpenProfile,
}: {
  language: LanguageCode
  onBack: () => void
  onOpenProfile: (member: { userId: string; displayName: string; countryCode?: string }) => void
}) {
  /** null = 还没拉到（含失败），拉到后一定是数组（可能为空）。 */
  const [likers, setLikers] = useState<LikedYouEntry[] | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)

  const load = useCallback(async () => {
    setLoadFailed(false)
    const result = await fetchLikedYou(getVisitorId())
    if (result) setLikers(result)
    else setLoadFailed(true)
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  return (
    <div
      className="overlay"
      onClick={(e) => {
        if (e.target === e.currentTarget) onBack()
      }}
    >
      <div className="me-list-panel" role="dialog" aria-label={t(language, "likedYouTitle")}>
        <div className="me-list-top">
          <button
            type="button"
            className="me-list-back"
            onClick={onBack}
            aria-label={t(language, "closeBtn")}
          >
            ←
          </button>
          <h2>{t(language, "likedYouTitle")}</h2>
          <span className="me-list-spacer" aria-hidden="true" />
        </div>
        <p className="me-list-intro">{t(language, "likedYouIntro")}</p>

        {loadFailed && (
          <p className="load-error">
            {t(language, "likedYouLoadFailed")}{" "}
            <button type="button" className="link" onClick={() => void load()}>
              {t(language, "retryBtn")}
            </button>
          </p>
        )}

        <div className="me-list-body">
          {likers === null ? null : likers.length === 0 ? (
            <p className="buddies-empty">{t(language, "likedYouEmpty")}</p>
          ) : (
            likers.map((entry) => (
              <div className="buddies-row" key={entry.userId}>
                <button
                  type="button"
                  className="buddies-main"
                  onClick={() =>
                    onOpenProfile({
                      userId: entry.userId,
                      displayName: entry.name,
                      ...(entry.countryCode ? { countryCode: entry.countryCode } : {}),
                    })
                  }
                >
                  <Avatar seed={entry.userId} label={entry.name} size={32} />
                  <span className="buddies-name">{entry.name}</span>
                  {entry.countryCode && flagEmoji(entry.countryCode) ? (
                    <span className="flag">{flagEmoji(entry.countryCode)}</span>
                  ) : null}
                  <span className="buddies-time">{timeLabel(language, entry.at)}</span>
                </button>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  )
}
