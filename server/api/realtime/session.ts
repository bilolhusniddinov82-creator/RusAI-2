import { NextResponse } from "next/server";
import { z } from "zod";
import { getSpeakingMode } from "@/shared/speaking/modes";
import { LevelSchema, ModeSchema } from "@/shared/speaking/types";
import { REPORT_CORRECTION_TOOL, buildTeacherInstructions } from "@/server/speaking/teacher-prompt";
import { SPEAKING_LIMITS, clientIp, isSameOrigin, rateLimit } from "@/server/speaking/guard";

// Mints a short-lived OpenAI Realtime credential for one voice lesson.
// The real OPENAI_API_KEY never leaves the server: the browser only gets an
// ephemeral key that is valid for a minute (enough to open the WebRTC call)
// and is bound to the teacher instructions, voice and token limits set here.
//
// GET  → diagnostics: is the key configured, does OpenAI accept it (no secrets returned).
// POST → { mode, level } → { clientSecret, ... } for one lesson.

const BodySchema = z.object({
  mode: ModeSchema,
  level: LevelSchema.catch("A1"),
});

const MODEL = process.env.OPENAI_REALTIME_MODEL?.trim() || "gpt-realtime";
const VOICE = process.env.OPENAI_REALTIME_VOICE?.trim() || "marin";
const TRANSCRIBE_MODEL = process.env.OPENAI_TRANSCRIBE_MODEL?.trim() || "gpt-4o-transcribe";

/** The key as pasted into .env / Vercel, minus stray spaces or quotes. */
function openAIKey(): string | null {
  const raw = process.env.OPENAI_API_KEY;
  if (!raw) return null;
  const key = raw.trim().replace(/^["']|["']$/g, "").trim();
  return key || null;
}

function fail(status: number, code: string, message: string, extra?: Record<string, unknown>) {
  return NextResponse.json({ code, message, ...extra }, { status, headers: { "cache-control": "no-store" } });
}

const NOT_CONFIGURED =
  "Real-time ovozli o'qituvchi hali sozlanmagan: serverda OPENAI_API_KEY topilmadi. " +
  "Lokalda .env.local fayliga, Vercel'da Settings → Environment Variables bo'limiga qo'shing va serverni qayta ishga tushiring.";

/** OpenAI's own error text (never contains the key) for clear diagnostics. */
async function openAIError(res: Response) {
  const text = await res.text().catch(() => "");
  try {
    return (JSON.parse(text)?.error?.message as string) || text.slice(0, 300);
  } catch {
    return text.slice(0, 300);
  }
}

function mapOpenAIStatus(status: number, detail: string) {
  if (status === 401)
    return fail(502, "openai_auth", "OpenAI kaliti noto'g'ri yoki bekor qilingan (401). Kalitni tekshirib, qayta kiriting.", { detail });
  if (status === 403)
    return fail(502, "openai_forbidden", "Bu OpenAI kaliti/loyihasiga real-time modelidan foydalanish ruxsati yo'q (403).", { detail });
  if (status === 429)
    return fail(502, "openai_quota", "OpenAI hisobida limit yoki mablag' tugagan (429). Billing bo'limini tekshiring.", { detail });
  if (status === 400 || status === 404)
    return fail(502, "openai_config", `OpenAI real-time sozlamasi qabul qilinmadi: ${detail}`, { detail });
  return fail(502, "openai_unavailable", `OpenAI xizmati javob bermadi (${status}).`, { detail });
}

export async function GET(req: Request) {
  const key = openAIKey();
  if (!key) return NextResponse.json({ configured: false, ok: false, code: "not_configured", message: NOT_CONFIGURED });

  const limit = rateLimit(`rt-diag:${clientIp(req)}`, 20, 3600_000);
  if (!limit.ok) return fail(429, "rate_limited", "Juda ko'p tekshiruv. Keyinroq urinib ko'ring.");

  try {
    // Checks the key and access to the realtime model in one cheap call.
    const res = await fetch(`https://api.openai.com/v1/models/${encodeURIComponent(MODEL)}`, {
      headers: { authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      const detail = await openAIError(res);
      const mapped = await mapOpenAIStatus(res.status, detail).json();
      return NextResponse.json({ configured: true, ok: false, model: MODEL, ...mapped });
    }
    return NextResponse.json({ configured: true, ok: true, model: MODEL, message: "OpenAI kaliti ishlayapti." });
  } catch {
    return NextResponse.json({
      configured: true,
      ok: false,
      code: "openai_unavailable",
      message: "Serverdan OpenAI'ga ulanib bo'lmadi (tarmoq).",
    });
  }
}

export async function POST(req: Request) {
  if (!isSameOrigin(req)) return fail(403, "forbidden", "Ruxsat yo'q.");

  const body = BodySchema.safeParse(await req.json().catch(() => null));
  if (!body.success) return fail(400, "invalid_request", "Noto'g'ri so'rov.");

  const key = openAIKey();
  if (!key) return fail(503, "not_configured", NOT_CONFIGURED);

  const ip = clientIp(req);
  const hourly = rateLimit(`rt-h:${ip}`, SPEAKING_LIMITS.sessionsPerHour, 3600_000);
  const daily = hourly.ok ? rateLimit(`rt-d:${ip}`, SPEAKING_LIMITS.sessionsPerDay, 24 * 3600_000) : hourly;
  if (!hourly.ok || !daily.ok) {
    const wait = Math.max(hourly.retryAfterSec, daily.retryAfterSec);
    return fail(
      429,
      "rate_limited",
      `Ovozli darslar limiti tugadi. Taxminan ${Math.ceil(wait / 60)} daqiqadan keyin qayta urinib ko'ring.`,
      { retryAfterSec: wait }
    );
  }

  const mode = getSpeakingMode(body.data.mode);
  const instructions = buildTeacherInstructions({ mode, level: body.data.level, channel: "voice" });

  const fullSession = {
    type: "realtime",
    model: MODEL,
    instructions,
    output_modalities: ["audio"],
    max_output_tokens: SPEAKING_LIMITS.maxOutputTokens,
    audio: {
      input: {
        noise_reduction: { type: "near_field" },
        transcription: {
          model: TRANSCRIBE_MODEL,
          prompt: "Ученик из Узбекистана учит русский язык. Говорит по-русски, иногда по-узбекски.",
        },
        // Semantic VAD with low eagerness: beginners pause mid-sentence while
        // searching for a word, and must not be cut off.
        turn_detection: { type: "semantic_vad", eagerness: "low", create_response: true, interrupt_response: true },
      },
      output: { voice: VOICE, speed: 0.9 },
    },
    tools: [REPORT_CORRECTION_TOOL],
    tool_choice: "auto",
    // Token log-probabilities of the speech recognizer — the audio-based
    // signal behind the pronunciation score.
    include: ["item.input_audio_transcription.logprobs"],
  };

  // Minimal, widely supported configuration — used if OpenAI rejects one of
  // the optional settings above, so the voice lesson still works.
  const basicSession = {
    type: "realtime",
    model: MODEL,
    instructions,
    max_output_tokens: SPEAKING_LIMITS.maxOutputTokens,
    audio: {
      input: {
        transcription: { model: "gpt-4o-mini-transcribe" },
        turn_detection: { type: "server_vad", silence_duration_ms: 1000 },
      },
      output: { voice: VOICE },
    },
    tools: [REPORT_CORRECTION_TOOL],
    tool_choice: "auto",
  };

  const mint = (session: object) =>
    fetch("https://api.openai.com/v1/realtime/client_secrets", {
      method: "POST",
      signal: AbortSignal.timeout(12_000),
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: JSON.stringify({ expires_after: { anchor: "created_at", seconds: 60 }, session }),
    });

  try {
    let res = await mint(fullSession);
    let degraded = false;
    if (res.status === 400) {
      console.error("[realtime/session] full config rejected:", await openAIError(res));
      res = await mint(basicSession);
      degraded = true;
    }
    if (!res.ok) {
      const detail = await openAIError(res);
      console.error("[realtime/session] OpenAI error", res.status, detail);
      return mapOpenAIStatus(res.status, detail);
    }

    const data = await res.json();
    const clientSecret: string | undefined = data?.value ?? data?.client_secret?.value;
    if (!clientSecret) return fail(502, "openai_unavailable", "OpenAI vaqtinchalik kalit qaytarmadi.");

    return NextResponse.json(
      {
        clientSecret,
        expiresAt: data?.expires_at ?? null,
        model: MODEL,
        degraded,
        maxLessonSeconds: SPEAKING_LIMITS.maxLessonSeconds,
        idleSeconds: SPEAKING_LIMITS.idleSeconds,
      },
      { headers: { "cache-control": "no-store" } }
    );
  } catch (err) {
    console.error("[realtime/session] network error", err);
    return fail(502, "openai_unavailable", "Serverdan OpenAI'ga ulanib bo'lmadi. Internet yoki OpenAI holatini tekshiring.");
  }
}
