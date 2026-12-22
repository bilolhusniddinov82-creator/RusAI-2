import { NextResponse } from "next/server";
import { getAIProvider } from "@/server/ai/provider";
import type { ChatMessage } from "@/shared/ai-types";
import { TextTurnRequestSchema, textTeacherTurn } from "@/server/speaking/text-teacher";
import { SPEAKING_LIMITS, clientIp, rateLimit } from "@/server/speaking/guard";

export async function POST(req: Request) {
  try {
    const body = await req.json();

    // Speaking lesson (browser-voice fallback): validated, rate-limited, and
    // taught with the Speaking Teacher rules. Other callers (AI Tutor panel)
    // never send `speakingMode` and keep the behaviour below.
    if (body?.speakingMode !== undefined) {
      const parsed = TextTurnRequestSchema.safeParse(body);
      if (!parsed.success) {
        return NextResponse.json({ error: "invalid_request", message: "Noto'g'ri so'rov." }, { status: 400 });
      }
      const limit = rateLimit(`text:${clientIp(req)}`, SPEAKING_LIMITS.textTurnsPer10Min, 10 * 60_000);
      if (!limit.ok) {
        return NextResponse.json(
          { error: "rate_limited", message: `Juda ko'p so'rov. ${limit.retryAfterSec} soniyadan keyin urinib ko'ring.` },
          { status: 429 }
        );
      }
      return NextResponse.json(await textTeacherTurn(parsed.data));
    }

    const messages: ChatMessage[] = body.messages ?? [];
    const provider = getAIProvider();
    const result = await provider.chat(messages, {
      level: body.level ?? "A2",
      topic: body.topic,
    });
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { reply: "Что-то пошло не так. Попробуй ещё раз." },
      { status: 200 }
    );
  }
}
