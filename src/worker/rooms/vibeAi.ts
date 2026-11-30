/**
 * 房间氛围摘要（阶段 21）：用 Workers AI 免费层 glm-4.7-flash，
 * 把热门房最近几条原文压成一句短摘要，挂在房间列表封面上。
 *
 * 与头像审核共享 Neurons 池，但计数器隔离（目录 DO `vibeq:` vs `modg:`）。
 * fail-soft：本模块抛错由调用方吞掉，绝不阻塞房间列表。
 */

import {
  extractChatText,
  normalizeChatText,
  type AiLike,
} from "../translate/provider"

/** 与翻译 / AI 场景房同一颗免费层指令模型。 */
const VIBE_MODEL = "@cf/zai-org/glm-4.7-flash"

/** 竞速超时：摘要很短，10s 足够；超时当失败，保留旧文案。 */
const VIBE_TIMEOUT_MS = 10_000

/** 摘要字数上限（码点），列表封面只留一行。 */
export const VIBE_MAX_CHARS = 60

/** 抽样消息入参：只拿原文，不带译文（省 IO，也避免二次翻译噪声）。 */
export interface VibeSampleMessage {
  senderName: string
  text: string
}

const SYSTEM = [
  "You write one short teaser line for a live chat room cover card.",
  "Based on the recent messages, say what people are talking about right now,",
  "in a warm inviting tone (like: people are chatting about local food — come join).",
  "Match the dominant language of the messages.",
  "Output ONLY that one sentence. No quotes, no labels, no hashtags, no emoji.",
  `Keep it under ${VIBE_MAX_CHARS} characters.`,
].join(" ")

function raceTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return Promise.race([
    promise,
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error(`${label} 超时`)), ms),
    ),
  ])
}

/** 把抽样消息压成 user 提示（名字 + 原文，单条截断防 prompt 爆）。 */
function buildUserPrompt(messages: VibeSampleMessage[]): string {
  const lines = messages.map((m) => {
    const name = m.senderName.trim().slice(0, 20) || "?"
    const text = m.text.trim().slice(0, 120)
    return `${name}: ${text}`
  })
  return `Recent chat:\n${lines.join("\n")}`
}

/**
 * 生成一句话氛围摘要。空结果 / 拒答套话抛错，由调用方 fail-soft。
 */
export async function summarizeRoomVibe(
  ai: AiLike,
  messages: VibeSampleMessage[],
): Promise<string> {
  if (messages.length === 0) throw new Error("无消息可摘要")
  const output = await raceTimeout(
    ai.run(VIBE_MODEL, {
      messages: [
        { role: "system", content: SYSTEM },
        { role: "user", content: buildUserPrompt(messages) },
      ],
      temperature: 0.4,
      max_tokens: 80,
      chat_template_kwargs: { enable_thinking: false },
    }),
    VIBE_TIMEOUT_MS,
    "vibe glm",
  )
  const text = normalizeChatText(extractChatText(output))
  if (!text) throw new Error("vibe 模型未返回有效摘要")
  // 按码点截断，避免 emoji 顶配额
  const chars = [...text]
  return chars.length > VIBE_MAX_CHARS ? chars.slice(0, VIBE_MAX_CHARS).join("") : text
}
