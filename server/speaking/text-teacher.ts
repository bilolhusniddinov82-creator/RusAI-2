import { z } from "zod";
import { completeWithLLM, parseJSONObject } from "@/server/ai/provider";
import { getSpeakingMode } from "@/shared/speaking/modes";
import { buildTeacherInstructions } from "@/server/speaking/teacher-prompt";
import { CorrectionSchema, LevelSchema, ModeSchema, type Correction } from "@/shared/speaking/types";
import { demoTeacherTurn } from "@/server/speaking/demo-teacher";

// One turn of the speaking teacher over plain text — the fallback engine
// used when the OpenAI Realtime voice session is unavailable. Runs on the
// configured LLM (same teacher rules as the voice session) and, with no key
// at all, on the rule-based demo teacher.

export const TextTurnRequestSchema = z.object({
  speakingMode: ModeSchema,
  level: LevelSchema.catch("A1"),
  messages: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().trim().min(1).max(1000),
      })
    )
    .min(1)
    .max(80),
});

export interface TextTurnResult {
  reply: string;
  correction: Correction | null;
  source: "ai" | "demo";
}

// Only the recent part of the dialogue is sent — keeps every turn cheap.
const CONTEXT_MESSAGES = 16;

export async function textTeacherTurn(input: z.infer<typeof TextTurnRequestSchema>): Promise<TextTurnResult> {
  const mode = getSpeakingMode(input.speakingMode);
  let messages = input.messages.slice(-CONTEXT_MESSAGES);
  // Anthropic requires the dialogue to start with a user message.
  while (messages.length && messages[0].role !== "user") messages = messages.slice(1);

  const raw = messages.length
    ? await completeWithLLM({
        system: buildTeacherInstructions({ mode, level: input.level, channel: "text" }),
        messages: [
          // Keep the opening line in context even though it was trimmed above.
          { role: "user", content: `(Начало урока. Ты уже сказала: «${input.messages[0]?.content ?? mode.openingRu}»)` },
          { role: "assistant", content: JSON.stringify({ reply: input.messages[0]?.content ?? mode.openingRu, correction: null }) },
          ...messages,
        ],
        maxTokens: 500,
        json: true,
      })
    : null;

  if (raw) {
    const parsed = parseJSONObject(raw);
    const reply = typeof parsed?.reply === "string" ? parsed.reply.trim() : "";
    if (reply) {
      const c = parsed?.correction ? CorrectionSchema.safeParse(parsed.correction) : null;
      return { reply, correction: c?.success ? c.data : null, source: "ai" };
    }
    // The model ignored the format: still usable as a spoken reply.
    if (!raw.trim().startsWith("{")) return { reply: raw.trim().slice(0, 600), correction: null, source: "ai" };
  }

  const demo = await demoTeacherTurn(input.messages, input.level, input.speakingMode);
  return { ...demo, source: "demo" };
}
