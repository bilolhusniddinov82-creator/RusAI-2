import { NextResponse } from "next/server";
import { z } from "zod";
import { db, dbEnabled } from "@/server/db";
import { createSession, hashPassword, isAdminEmail, normalizeEmail } from "@/server/auth";
import { clientIp, isSameOrigin, rateLimit } from "@/server/speaking/guard";
import { escapeHtml, notifyAdmin } from "@/bot/api";

const Body = z.object({
  name: z.string().trim().min(1).max(60),
  email: z.string().trim().email().max(200),
  password: z.string().min(8).max(200),
});

export async function POST(req: Request) {
  if (!dbEnabled()) return NextResponse.json({ message: "Ro'yxatdan o'tish hali yoqilmagan (baza ulanmagan)." }, { status: 503 });
  if (!isSameOrigin(req)) return NextResponse.json({ message: "Ruxsat yo'q." }, { status: 403 });

  const limit = rateLimit(`register:${clientIp(req)}`, 10, 3600_000);
  if (!limit.ok) return NextResponse.json({ message: "Juda ko'p urinish. Keyinroq qayta urinib ko'ring." }, { status: 429 });

  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    const field = parsed.error.issues[0]?.path[0];
    const message =
      field === "password"
        ? "Parol kamida 8 ta belgidan iborat bo'lsin."
        : field === "email"
        ? "Email manzil noto'g'ri."
        : "Ismingizni kiriting.";
    return NextResponse.json({ message }, { status: 400 });
  }

  const email = normalizeEmail(parsed.data.email);
  const existing = await db().user.findUnique({ where: { email }, select: { id: true } });
  if (existing) return NextResponse.json({ message: "Bu email bilan hisob allaqachon bor. Kirish sahifasidan kiring." }, { status: 409 });

  const user = await db().user.create({
    data: {
      email,
      name: parsed.data.name,
      passwordHash: await hashPassword(parsed.data.password),
      role: isAdminEmail(email) ? "admin" : "user",
      lastSeenAt: new Date(),
      profile: { create: {} },
    },
    select: { id: true, name: true, email: true, role: true },
  });
  await createSession(user.id);

  const total = await db().user.count();
  notifyAdmin(`🆕 Yangi foydalanuvchi: <b>${escapeHtml(user.name)}</b> (${escapeHtml(user.email)})\nJami: ${total}`).catch(() => {});

  return NextResponse.json({ user: { ...user, isAdmin: user.role === "admin" } });
}
