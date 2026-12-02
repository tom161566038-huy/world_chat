/**
 * 全局档案 / 照片墙 / 收件箱（阶段 18）前后端共用的常量与校验。
 * 数值与 Room DO 现有常量对齐：照片上限同房间背景（300k），头像上限
 * 同成员档案（14 万字符，≈100KB）；限长按 Unicode 码点在服务端裁切。
 */

/** 技能 / 目标一句话的字数上限（按 Unicode 码点）。 */
export const MAX_SKILLS_CHARS = 80
export const MAX_GOALS_CHARS = 80

/** 照片墙格子数：6 槽覆盖写，不支持排序。 */
export const MAX_PHOTOS = 6

/** 单张照片 dataURL 长度上限（≈220KB 二进制 base64 后），与 MAX_BG_CHARS 对齐。 */
export const MAX_PHOTO_CHARS = 300_000

/** 单张照片文字描述上限（阶段 24，全屏查看器底部一行）。 */
export const MAX_PHOTO_CAPTION_CHARS = 60

/** 上传头像 dataURL 长度上限（≈100KB），与 Room DO 的 MAX_AVATAR_CHARS 对齐。 */
export const MAX_AVATAR_DATAURL_CHARS = 140_000

/**
 * 背景墙原图（heroImage，2026-12-02）dataURL 长度上限：与照片墙/房间背景
 * 同档（客户端 1280px 档压到 ≤300k，服务端预检线 320k）。
 */
export const MAX_HERO_IMAGE_CHARS = 320_000

/** dataURL 严格形状：只收 webp/jpeg/png 的纯 base64（与房间背景同一规则）。 */
export const IMAGE_DATA_URL_PATTERN = /^data:image\/(?:webp|jpeg|png);base64,[A-Za-z0-9+/=]+$/

/** 稳定访客 id 的合法格式：标准 UUID（crypto.randomUUID 生成）。 */
const VISITOR_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function isValidVisitorId(id: string): boolean {
  return VISITOR_ID_PATTERN.test(id)
}

/** 预设头像色（不走 AI 审核）：#rrggbb。 */
export function isPresetAvatarColor(value: string): boolean {
  return /^#[0-9a-f]{6}$/i.test(value)
}

/** 照片墙槽位号合法范围 0..5。 */
export function isValidPhotoIndex(index: number): boolean {
  return Number.isInteger(index) && index >= 0 && index < MAX_PHOTOS
}

/** 字符数按 Unicode 码点算（与目录 DO 的 charLength 一致）。 */
export function charLength(text: string): number {
  return [...text].length
}
