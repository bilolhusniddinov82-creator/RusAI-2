import { NextResponse } from "next/server";
import { z } from "zod";
import { db, dbEnabled } from "@/server/db";
import { createSession, isAdminEmail, normalizeEmail, verifyPassword } from "@/server/auth";
import { clientIp, isSameOrigin, rateLimit } from "@/server/speaking/guard";

const Body = z.object({
  email: z.string().trim().max(200),
  password: z.string().max(200),
});

const WRONG = "Email yoki parol noto'g'ri.";

export async function POST(req: Request) {
  if (!dbEnabled()) return NextResponse.json({ message: "Kirish hali yoqilmagan (baza ulanmagan)." }, { status: 503 });
  if (!isSameOrigin(req)) return NextResponse.json({ message: "Ruxsat yo'q." }, { status: 403 });

  const limit = rateLimit(`login:${clientIp(req)}`, 20, 15 * 60_000);
  if (!limit.ok) return NextResponse.json({ message: "Juda ko'p urinish. 15 daqiqadan keyin qayta urinib ko'ring." }, { status: 429 });

  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ message: WRONG }, { status: 400 });

  const email = normalizeEmail(parsed.data.email);
  const user = await db().user.findUnique({
    where: { email },
    select: { id: true, name: true, email: true, role: true, passwordHash: true },
  });
  // Same answer (and similar timing) whether the email exists or not.
  const ok = await verifyPassword(parsed.data.password, user?.passwordHash ?? "00:00");
  if (!user || !ok) return NextResponse.json({ message: WRONG }, { status: 401 });

  if (isAdminEmail(email) && user.role !== "admin") {
    await db().user.update({ where: { id: user.id }, data: { role: "admin" } });
    user.role = "admin";
  }
  await createSession(user.id);
  return NextResponse.json({
    user: { id: user.id, name: user.name, email: user.email, role: user.role, isAdmin: user.role === "admin" },
  });
}
