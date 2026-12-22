import { NextResponse } from "next/server";
import { db, dbEnabled } from "@/server/db";
import { notifyAdmin, sendMessage, telegramEnabled, tgUpload } from "@/bot/api";
import { formatWord, wordOfDay } from "@/bot/daily-word";
import { openAIAudioEnabled, synthesize } from "@/bot/openai-audio";

// Daily job (Vercel Cron, see vercel.json): word of the day to subscribers
// and a daily statistics report to the admins. Vercel calls it with
// "Authorization: Bearer <CRON_SECRET>"; anything else is rejected.

export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }
  if (!dbEnabled() || !telegramEnabled()) return NextResponse.json({ ok: false, reason: "not configured" });

  const prisma = db();
  const word = wordOfDay();
  const voice = openAIAudioEnabled() ? await synthesize(`${word.word}. ${word.example}`) : null;

  const chats = await prisma.telegramChat.findMany({ where: { dailyWord: true, blocked: false }, select: { id: true } });
  let sent = 0;
  for (const c of chats) {
    const ok = await sendMessage(c.id, formatWord(word));
    if (ok) {
      sent++;
      if (voice) await tgUpload("sendVoice", { chat_id: c.id }, { field: "voice", name: "word.ogg", type: "audio/ogg", data: voice });
    } else {
      await prisma.telegramChat.update({ where: { id: c.id }, data: { blocked: true } }).catch(() => {});
    }
    await new Promise((r) => setTimeout(r, 40));
  }

  const since = new Date(Date.now() - 24 * 3600_000);
  const [users, newUsers, active, lessons, tgActive] = await Promise.all([
    prisma.user.count(),
    prisma.user.count({ where: { createdAt: { gte: since } } }),
    prisma.user.count({ where: { lastSeenAt: { gte: since } } }),
    prisma.speakingSession.count({ where: { createdAt: { gte: since } } }),
    prisma.telegramChat.count({ where: { lastMessageAt: { gte: since } } }),
  ]);
  await notifyAdmin(
    `📊 <b>RusAI — kunlik hisobot</b>\n` +
      `Foydalanuvchilar: ${users} (+${newUsers})\n` +
      `Faol (24 soat): ${active}\n` +
      `Speaking darslar: ${lessons}\n` +
      `Bot faol: ${tgActive}\n` +
      `Kunlik so‘z: ${sent}/${chats.length}`
  );

  return NextResponse.json({ ok: true, sent, subscribers: chats.length });
}
