import { NextResponse } from "next/server";
import { z } from "zod";
import { EvaluationRequestSchema, LevelSchema } from "@/shared/speaking/types";
import { evaluateSpeakingSession } from "@/server/speaking/evaluate";
import { SPEAKING_LIMITS, clientIp, rateLimit } from "@/server/speaking/guard";
import type { EvaluationRequest, SpeakingEvaluation } from "@/shared/speaking/types";
import { getSessionUser } from "@/server/auth";
import { db } from "@/server/db";

/** Keeps the lesson in the learner's account (admin panel, history) when logged in. */
async function saveSpeakingSession(req: EvaluationRequest, ev: SpeakingEvaluation) {
  const user = await getSessionUser();
  if (!user) return;
  try {
    await db().speakingSession.create({
      data: {
        userId: user.id,
        mode: req.mode,
        engine: req.engine,
        level: req.level,
        durationSec: Math.round(req.durationSec),
        studentTurns: ev.stats.studentTurns,
        overall: ev.overall,
        grammar: ev.scores.grammar,
        vocabulary: ev.scores.vocabulary,
        fluency: ev.scores.fluency,
        pronunciation: ev.scores.pronunciation,
        transcript: req.turns.slice(-80).map((t) => ({ role: t.role, text: t.text.slice(0, 1000) })),
        corrections: ev.corrections.slice(0, 20).map((c) => ({
          original: c.original,
          corrected: c.corrected,
          explanation_uz: c.explanation_uz,
        })),
      },
    });
  } catch (err) {
    console.error("[feedback] could not save speaking session", err);
  }
}

// Speaking/writing feedback endpoint.
//  - { kind: "speaking-session", ... } — the AI Speaking Teacher's end-of-
//    lesson evaluation: real scores from the transcript and audio metrics
//    (see lib/speaking/evaluate.ts).
//  - { text, confidence?, speechMs?, level? } — the lesson page's short
//    speaking step: one answer, scored by the same evaluator (no random
//    numbers; a score the data cannot support comes back as null).
export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));

  if (body?.kind === "speaking-session") {
    const parsed = EvaluationRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ code: "invalid_request", message: "Noto'g'ri so'rov." }, { status: 400 });
    }
    const limit = rateLimit(`eval:${clientIp(req)}`, SPEAKING_LIMITS.evaluationsPerHour, 3600_000);
    if (!limit.ok) {
      return NextResponse.json(
        { code: "rate_limited", message: `Baholash limiti tugadi. ${Math.ceil(limit.retryAfterSec / 60)} daqiqadan keyin urinib ko'ring.` },
        { status: 429 }
      );
    }
    const evaluation = await evaluateSpeakingSession(parsed.data);
    await saveSpeakingSession(parsed.data, evaluation);
    return NextResponse.json(evaluation);
  }

  const parsed = LessonAnswerSchema.safeParse(body);
  if (!parsed.success || !parsed.data.text.trim()) {
    return NextResponse.json(
      { code: "empty", message: "Javobingiz eshitilmadi. Mikrofonni tekshirib, ruscha gapirib ko'ring." },
      { status: 400 }
    );
  }
  const limit = rateLimit(`eval:${clientIp(req)}`, SPEAKING_LIMITS.evaluationsPerHour * 3, 3600_000);
  if (!limit.ok) {
    return NextResponse.json(
      { code: "rate_limited", message: `Baholash limiti tugadi. ${Math.ceil(limit.retryAfterSec / 60)} daqiqadan keyin urinib ko'ring.` },
      { status: 429 }
    );
  }
  const { text, confidence, speechMs, level } = parsed.data;
  const ev = await evaluateSpeakingSession({
    kind: "speaking-session",
    mode: "grammar",
    level: level ?? "A2",
    engine: "browser",
    durationSec: speechMs ? speechMs / 1000 : 0,
    turns: [{ role: "user", text: text.trim(), confidence: confidence ?? null, speechMs: speechMs ?? null }],
    corrections: [],
  });
  return NextResponse.json({
    pronunciation: ev.scores.pronunciation,
    grammar: ev.scores.grammar,
    vocabulary: ev.scores.vocabulary,
    fluency: ev.scores.fluency,
    feedback: ev.summaryUz,
    pronunciationNote: ev.pronunciationNote,
    corrections: ev.corrections.slice(0, 3),
    insufficient: !!ev.insufficient,
    text,
  });
}

const LessonAnswerSchema = z.object({
  text: z.string().max(2000),
  confidence: z.number().min(0).max(1).nullable().optional(),
  speechMs: z.number().min(0).max(5 * 60 * 1000).nullable().optional(),
  level: LevelSchema.optional(),
});
