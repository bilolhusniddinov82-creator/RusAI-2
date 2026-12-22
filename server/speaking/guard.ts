// Request guards for the speaking API routes: same-origin check, per-IP
// rate limits and the cost limits of a lesson. Server-side only.
//
// The rate limiter keeps its counters in memory. On Vercel each serverless
// instance has its own memory, so this is a best-effort brake against abuse
// and runaway costs, not a hard global quota — for that, set a spending
// limit in the OpenAI dashboard as well.

function envInt(name: string, fallback: number) {
  const n = Number(process.env[name]);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}

export const SPEAKING_LIMITS = {
  /** Longest lesson, in seconds; the client ends the session at this point. */
  maxLessonSeconds: envInt("SPEAKING_MAX_LESSON_SECONDS", 10 * 60),
  /** Lesson ends by itself after this long without the student speaking. */
  idleSeconds: envInt("SPEAKING_IDLE_SECONDS", 120),
  /** Max tokens of one spoken AI reply (audio + text, incl. tool calls). */
  maxOutputTokens: envInt("SPEAKING_MAX_OUTPUT_TOKENS", 900),
  /** Realtime voice sessions one IP may start per hour. */
  sessionsPerHour: envInt("SPEAKING_SESSIONS_PER_HOUR", 6),
  /** Realtime voice sessions one IP may start per day. */
  sessionsPerDay: envInt("SPEAKING_SESSIONS_PER_DAY", 20),
  /** Text-fallback teacher turns one IP may send per 10 minutes. */
  textTurnsPer10Min: envInt("SPEAKING_TEXT_TURNS_PER_10MIN", 60),
  /** End-of-lesson evaluations one IP may request per hour. */
  evaluationsPerHour: envInt("SPEAKING_EVALUATIONS_PER_HOUR", 12),
};

const buckets = new Map<string, number[]>();

/** Sliding-window limiter. Returns how long to wait when the limit is hit. */
export function rateLimit(key: string, limit: number, windowMs: number): { ok: boolean; retryAfterSec: number } {
  const now = Date.now();
  const hits = (buckets.get(key) ?? []).filter((t) => now - t < windowMs);
  if (hits.length >= limit) {
    buckets.set(key, hits);
    return { ok: false, retryAfterSec: Math.ceil((windowMs - (now - hits[0])) / 1000) };
  }
  hits.push(now);
  buckets.set(key, hits);
  // Keep the map from growing forever on a long-lived instance.
  if (buckets.size > 5000) {
    for (const [k, v] of buckets) if (!v.some((t) => now - t < 24 * 3600_000)) buckets.delete(k);
  }
  return { ok: true, retryAfterSec: 0 };
}

export function clientIp(req: Request) {
  const fwd = req.headers.get("x-forwarded-for");
  return (fwd?.split(",")[0] || req.headers.get("x-real-ip") || "local").trim();
}

/**
 * Browsers always send Origin on cross-site POSTs, so requiring it to match
 * the Host stops other sites from spending this app's OpenAI credit.
 */
export function isSameOrigin(req: Request) {
  const origin = req.headers.get("origin");
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  if (!origin || !host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

export function minutesText(sec: number) {
  return sec < 60 ? `${sec} soniya` : `${Math.ceil(sec / 60)} daqiqa`;
}
