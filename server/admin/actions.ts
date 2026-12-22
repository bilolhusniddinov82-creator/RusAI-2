"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/server/db";
import { requireAdmin } from "@/server/admin/access";
import { escapeHtml, sendMessage, tg, telegramEnabled } from "@/bot/api";

// Admin server actions. Each one re-checks admin rights itself: server
// actions are public HTTP endpoints, the layout does not protect them.

export async function setUserRole(formData: FormData) {
  const admin = await requireAdmin();
  const id = String(formData.get("id") ?? "");
  const role = formData.get("role") === "admin" ? "admin" : "user";
  if (!id || id === admin.id) return; // never demote yourself
  await db().user.update({ where: { id }, data: { role } });
  revalidatePath(`/admin/users/${id}`);
  revalidatePath("/admin/users");
}

export async function deleteUser(formData: FormData) {
  const admin = await requireAdmin();
  const id = String(formData.get("id") ?? "");
  if (!id || id === admin.id) return; // never delete yourself
  const prisma = db();
  const conversations = await prisma.conversation.findMany({ where: { userId: id }, select: { id: true } });
  await prisma.$transaction([
    prisma.conversationMessage.deleteMany({ where: { conversationId: { in: conversations.map((c) => c.id) } } }),
    prisma.conversation.deleteMany({ where: { userId: id } }),
    prisma.lessonProgress.deleteMany({ where: { userId: id } }),
    prisma.vocabularyProgress.deleteMany({ where: { userId: id } }),
    prisma.userAchievement.deleteMany({ where: { userId: id } }),
    prisma.streak.deleteMany({ where: { userId: id } }),
    prisma.subscription.deleteMany({ where: { userId: id } }),
    prisma.profile.deleteMany({ where: { userId: id } }),
    prisma.speakingSession.deleteMany({ where: { userId: id } }),
    prisma.session.deleteMany({ where: { userId: id } }),
    prisma.user.delete({ where: { id } }),
  ]);
  revalidatePath("/admin/users");
  redirect("/admin/users");
}

/** Points the bot's webhook at this deployment (with the secret token). */
export async function setupTelegramWebhook(formData: FormData) {
  await requireAdmin();
  const base = String(formData.get("base") ?? "").replace(/\/+$/, "");
  if (!telegramEnabled() || !/^https:\/\//.test(base)) {
    redirect("/admin/telegram?msg=" + encodeURIComponent("Webhook uchun https:// manzil va TELEGRAM_BOT_TOKEN kerak."));
  }
  const ok = await tg("setWebhook", {
    url: `${base}/api/telegram/webhook`,
    secret_token: process.env.TELEGRAM_WEBHOOK_SECRET?.trim() || undefined,
    allowed_updates: ["message", "callback_query", "my_chat_member"],
    drop_pending_updates: true,
  });
  await tg("setMyCommands", {
    commands: [
      { command: "start", description: "Boshlash" },
      { command: "mavzu", description: "Suhbat mavzusini tanlash" },
      { command: "daraja", description: "Darajani tanlash (A1–B2)" },
      { command: "soz", description: "Kunning so‘zi" },
      { command: "kunlik", description: "Kunlik so‘zni yoqish/o‘chirish" },
      { command: "yangi", description: "Suhbatni boshidan boshlash" },
      { command: "yordam", description: "Yordam" },
    ],
  });
  redirect("/admin/telegram?msg=" + encodeURIComponent(ok ? "Webhook o‘rnatildi ✓" : "Webhook o‘rnatilmadi — token yoki manzilni tekshiring."));
}

/** Sends a message to every bot user who has not blocked the bot. */
export async function broadcastTelegram(formData: FormData) {
  await requireAdmin();
  const text = String(formData.get("text") ?? "").trim().slice(0, 3500);
  if (!text || !telegramEnabled()) redirect("/admin/telegram?msg=" + encodeURIComponent("Matn bo‘sh yoki bot sozlanmagan."));
  const chats = await db().telegramChat.findMany({ where: { blocked: false }, select: { id: true } });
  let sent = 0;
  for (const c of chats) {
    if (await sendMessage(c.id, escapeHtml(text))) sent++;
    else await db().telegramChat.update({ where: { id: c.id }, data: { blocked: true } }).catch(() => {});
    await new Promise((r) => setTimeout(r, 40)); // stay under Telegram's ~30 msg/s limit
  }
  redirect("/admin/telegram?msg=" + encodeURIComponent(`Xabar ${sent} / ${chats.length} ta foydalanuvchiga yuborildi.`));
}
