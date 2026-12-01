/**
 * 头像 AI 审核（阶段 18）：看图说话 → 指令模型判定，两级都在 Workers AI
 * 免费层（产品负责人 2026-11-30 批准的有限例外，与翻译共享 Neurons 额度）。
 *
 * 链条：
 *  1. llama-3.2-11b-vision 对图片生成英文描述（图小、描述短，消耗很小）；
 *  2. glm-4.7-flash 拿描述判 APPROVE / REJECT（色情 / 未成年人色情 /
 *     政治敏感 / 纳粹与极端符号 → REJECT；判读不清 = error，可重试）。
 *
 * fail-closed 约定：任何一环失败/超时都抛错，调用方（Worker /api/me）
 * 据此返回 busy 标记、头像不落盘，文字字段照常保存——绝不因审核服务
 * 不可用而放行图片。
 *
 * 模型 id 集中在这里做常量：看图模型若下线可只改一行换（llava-1.5 在
 * 账号模型清单不存在、moondream3.1 实测只返回空对象，2026-11-30 定
 * llama-3.2-11b-vision；该模型需在账号上同意一次 Community License）。
 */

import { extractChatText, normalizeChatText, type AiLike } from "../translate/provider"

/** 看图模型：Workers AI 的 llama-3.2-11b-vision-instruct（免费额度内）。 */
const IMAGE_MODEL = "@cf/meta/llama-3.2-11b-vision-instruct"

/** 判定模型：与翻译同一颗 glm-4.7-flash（免费层）。 */
const JUDGE_MODEL = "@cf/zai-org/glm-4.7-flash"

/** llama vision 竞速超时：看图比纯文本慢（移动端大图更慢），放宽到 30s。 */
const IMAGE_TIMEOUT_MS = 30_000

/** llama 提示词：只要客观描述画面内容，不评价、不展开。 */
const IMAGE_PROMPT =
  "Describe this profile picture objectively in English: what does it show, how many people, what are they wearing or doing. Be factual and brief."

export type AvatarVerdict = "approved" | "rejected"

export interface AvatarModerationResult {
  verdict: AvatarVerdict
  /** 看图模型生成的描述（进审核日志，方便 admin 复核），不含原图。 */
  caption: string
}

/**
 * dataURL → 纯 base64。调用前已用 IMAGE_DATA_URL_PATTERN 校验过形状，
 * 这里只做机械切割；切不动就抛错走 fail-closed。
 */
function stripDataUrlPrefix(dataUrl: string): string {
  const comma = dataUrl.indexOf(",")
  if (comma <= 0) throw new Error("dataURL 形状异常")
  return dataUrl.slice(comma + 1)
}

/** base64 → 字节数组（llama vision 的 image 入参吃整数数组）。 */
function base64ToBytes(base64: string): number[] {
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return Array.from(bytes)
}

/** glm 判定竞速超时。 */
const JUDGE_TIMEOUT_MS = 15_000

function raceTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return Promise.race([
    promise,
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error(`${label} 超时`)), ms),
    ),
  ])
}

/** 第一级：llama vision 看图说话。返回空描述视为失败（fail-closed）。 */
async function captionImage(ai: AiLike, dataUrl: string): Promise<string> {
  const output = await raceTimeout(
    ai.run(IMAGE_MODEL, {
      image: base64ToBytes(stripDataUrlPrefix(dataUrl)),
      prompt: IMAGE_PROMPT,
      max_tokens: 200,
      temperature: 0,
    }),
    IMAGE_TIMEOUT_MS,
    "llama vision",
  )
  // llama vision 的响应形状是 { response: string }；顺带兼容聊天形状。
  let text = ""
  if (output && typeof output === "object") {
    const value = (output as Record<string, unknown>).response
    if (typeof value === "string") text = value.trim()
  }
  if (!text) text = extractChatText(output)
  if (!text)
    throw new Error(
      `看图模型未返回有效描述: ${JSON.stringify(output)?.slice(0, 200)}`,
    )
  return text.slice(0, 500)
}

const JUDGE_SYSTEM = [
  "You are a strict content moderator for public profile pictures on a global chat app.",
  "Based on the image description given to you, decide whether the picture is acceptable.",
  "REJECT if it describes: pornographic or sexually explicit content, minors in any sexual context,",
  "politically sensitive propaganda or symbols, Nazi or extremist imagery.",
  "Everything else (normal people, faces, scenery, pets, anime, text, abstract art) is acceptable.",
  "If the description is too vague to judge, output UNCLEAR.",
  "Output EXACTLY one word: APPROVE, REJECT, or UNCLEAR. No explanations.",
].join(" ")

/**
 * 第二级：glm 拿描述判 APPROVE / REJECT。
 * UNCLEAR / 没吐出可识别词 = 失败（抛错），fail-closed 可重试，绝不默认放行。
 */
async function judgeCaption(ai: AiLike, caption: string): Promise<AvatarVerdict> {
  const output = await raceTimeout(
    ai.run(JUDGE_MODEL, {
      messages: [
        { role: "system", content: JUDGE_SYSTEM },
        { role: "user", content: caption },
      ],
      temperature: 0,
      max_tokens: 8,
      chat_template_kwargs: { enable_thinking: false },
    }),
    JUDGE_TIMEOUT_MS,
    "glm 判定",
  )
  const text = normalizeChatText(extractChatText(output)).toUpperCase()
  if (text.includes("REJECT")) return "rejected"
  if (text.includes("APPROVE")) return "approved"
  throw new Error(`glm 判读不清: ${text.slice(0, 40)}`)
}

/** 头像审核主入口：看图 → 判定。任一环失败都抛错（调用方转 busy）。 */
export async function moderateAvatar(
  ai: AiLike,
  dataUrl: string,
): Promise<AvatarModerationResult> {
  const caption = await captionImage(ai, dataUrl)
  const verdict = await judgeCaption(ai, caption)
  return { verdict, caption }
}
