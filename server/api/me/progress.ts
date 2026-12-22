import { NextResponse } from "next/server";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { db } from "@/server/db";
import { getSessionUser } from "@/server/auth";

// The learner's progress snapshot (the app's user + learning stores).
// The browser keeps working from its local stores; this endpoint mirrors
// them to the account so progress survives a new device and is visible in
// the admin panel.

const MAX_BYTES = 600_000;

const Snapshot = z.object({
  user: z
    .object({
      name: z.string().max(60).optional(),
      level: z.enum(["A1", "A2", "B1", "B2", "C1", "C2"]).optional(),
      goal: z.string().max(60).optional(),
      dailyMinutes: z.number().int().min(0).max(600).optional(),
      xp: z.number().int().min(0).max(10_000_000).optional(),
      streak: z.number().int().min(0).max(100_000).optional(),
      onboarded: z.boolean().optional(),
      interfaceLang: z.enum(["ru", "uz", "en"]).optional(),
    })
    .passthrough(),
  learning: z.record(z.unknown()),
});

export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ message: "Kirish kerak." }, { status: 401 });
  const profile = await db().profile.findUnique({ where: { userId: user.id }, select: { data: true, updatedAt: true } });
  return NextResponse.json({ data: profile?.data ?? null, updatedAt: profile?.updatedAt ?? null });
}

export async function PUT(req: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ message: "Kirish kerak." }, { status: 401 });

  const raw = await req.text();
  if (raw.length > MAX_BYTES) return NextResponse.json({ message: "Juda katta." }, { status: 413 });
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return NextResponse.json({ message: "Noto'g'ri so'rov." }, { status: 400 });
  }
  const parsed = Snapshot.safeParse(json);
  if (!parsed.success) return NextResponse.json({ message: "Noto'g'ri so'rov." }, { status: 400 });

  const u = parsed.data.user;
  const columns = {
    level: u.level,
    goal: u.goal,
    dailyMinutes: u.dailyMinutes,
    xp: u.xp,
    streak: u.streak,
    onboarded: u.onboarded,
    interfaceLang: u.interfaceLang,
  };
  const data = parsed.data as unknown as Prisma.InputJsonValue;
  await db().profile.upsert({
    where: { userId: user.id },
    create: { userId: user.id, ...columns, data },
    update: { ...columns, data },
  });
  if (u.name && u.name !== user.name) {
    await db().user.update({ where: { id: user.id }, data: { name: u.name } });
  }
  return NextResponse.json({ ok: true });
}

// navigator.sendBeacon (page closing) can only POST.
export const POST = PUT;
