import { NextResponse } from "next/server";
import { timingSafeEqual } from "crypto";
import { dbEnabled } from "@/server/db";
import { handleUpdate, type TgUpdate } from "@/bot/bot";
import { notifyAdmin, telegramEnabled } from "@/bot/api";

// Telegram → this endpoint (set it from Admin → Telegram bot).
// Telegram sends our TELEGRAM_WEBHOOK_SECRET in a header with every update,
// so requests from anyone else are rejected.

let lastErrorNotice = 0;

function secretOk(req: Request) {
  const expected = process.env.TELEGRAM_WEBHOOK_SECRET?.trim();
  const got = req.headers.get("x-telegram-bot-api-secret-token") ?? "";
  if (!expected) return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(got);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function POST(req: Request) {
  if (!telegramEnabled() || !dbEnabled()) return NextResponse.json({ ok: false }, { status: 503 });
  if (!secretOk(req)) return NextResponse.json({ ok: false }, { status: 401 });

  const update = (await req.json().catch(() => null)) as TgUpdate | null;
  if (!update) return NextResponse.json({ ok: true });

  try {
    await handleUpdate(update);
  } catch (err) {
    console.error("[telegram] update failed", err);
    // Tell the admin, at most once per 10 minutes.
    if (Date.now() - lastErrorNotice > 10 * 60_000) {
      lastErrorNotice = Date.now();
      notifyAdmin(`⚠️ Bot xatosi: ${String((err as Error)?.message ?? err).slice(0, 300)}`).catch(() => {});
    }
  }
  // Always 200: otherwise Telegram re-sends the same update again and again.
  return NextResponse.json({ ok: true });
}
