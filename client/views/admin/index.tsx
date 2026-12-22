import Link from "next/link";
import { db } from "@/server/db";
import { daysAgo, fmtDate, fmtDuration, requireAdmin } from "@/server/admin/access";
import { getSpeakingMode } from "@/shared/speaking/modes";
import { Bars, PageTitle, Score, Stat } from "@/client/components/admin/ui";

function tashkentDay(d: Date) {
  return d.toLocaleDateString("en-CA", { timeZone: "Asia/Tashkent" });
}

export default async function AdminHome() {
  await requireAdmin("/admin");
  const prisma = db();

  const [
    users,
    new1,
    new7,
    active1,
    active7,
    sessions,
    sessions7,
    avg,
    tgChats,
    tgActive7,
    recentSignups,
    byMode,
    latestUsers,
    latestSessions,
  ] = await Promise.all([
    prisma.user.count(),
    prisma.user.count({ where: { createdAt: { gte: daysAgo(1) } } }),
    prisma.user.count({ where: { createdAt: { gte: daysAgo(7) } } }),
    prisma.user.count({ where: { lastSeenAt: { gte: daysAgo(1) } } }),
    prisma.user.count({ where: { lastSeenAt: { gte: daysAgo(7) } } }),
    prisma.speakingSession.count(),
    prisma.speakingSession.count({ where: { createdAt: { gte: daysAgo(7) } } }),
    prisma.speakingSession.aggregate({
      _avg: { overall: true, grammar: true, vocabulary: true, fluency: true, pronunciation: true, durationSec: true },
    }),
    prisma.telegramChat.count(),
    prisma.telegramChat.count({ where: { lastMessageAt: { gte: daysAgo(7) } } }),
    prisma.user.findMany({ where: { createdAt: { gte: daysAgo(14) } }, select: { createdAt: true } }),
    prisma.speakingSession.groupBy({ by: ["mode"], _count: { _all: true } }),
    prisma.user.findMany({ orderBy: { createdAt: "desc" }, take: 6, select: { id: true, name: true, email: true, createdAt: true } }),
    prisma.speakingSession.findMany({
      orderBy: { createdAt: "desc" },
      take: 6,
      select: { id: true, mode: true, overall: true, durationSec: true, createdAt: true, user: { select: { id: true, name: true } } },
    }),
  ]);

  const days: { label: string; value: number }[] = [];
  for (let i = 13; i >= 0; i--) {
    const key = tashkentDay(daysAgo(i));
    days.push({ label: key.slice(5), value: recentSignups.filter((u) => tashkentDay(u.createdAt) === key).length });
  }
  const r = (n: number | null | undefined) => (n === null || n === undefined ? null : Math.round(n));

  return (
    <div className="space-y-6 max-w-6xl">
      <PageTitle title="Umumiy ko‘rinish" sub="Foydalanuvchilar, speaking darslar va Telegram bot statistikasi." />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Stat label="Foydalanuvchilar" value={users} hint={`+${new1} bugun · +${new7} hafta`} />
        <Stat label="Faol (24 soat)" value={active1} hint={`${active7} ta oxirgi 7 kunda`} tone="ok" />
        <Stat label="Speaking darslar" value={sessions} hint={`${sessions7} ta oxirgi 7 kunda`} />
        <Stat label="Telegram foydalanuvchilar" value={tgChats} hint={`${tgActive7} ta faol (7 kun)`} />
      </div>

      <div className="grid lg:grid-cols-3 gap-4">
        <div className="card p-4 lg:col-span-2">
          <p className="text-sm font-bold mb-3">Ro‘yxatdan o‘tishlar (14 kun)</p>
          <Bars data={days} />
        </div>
        <div className="card p-4">
          <p className="text-sm font-bold mb-3">O‘rtacha speaking natijalari</p>
          <dl className="space-y-2 text-sm">
            {[
              ["Umumiy", r(avg._avg.overall)],
              ["Grammatika", r(avg._avg.grammar)],
              ["Lug‘at", r(avg._avg.vocabulary)],
              ["Ravonlik", r(avg._avg.fluency)],
              ["Talaffuz", r(avg._avg.pronunciation)],
            ].map(([label, v]) => (
              <div key={label as string} className="flex justify-between">
                <dt className="text-slate-400">{label}</dt>
                <dd>
                  <Score v={v as number | null} />
                </dd>
              </div>
            ))}
            <div className="flex justify-between pt-2 border-t border-slate-800">
              <dt className="text-slate-400">O‘rtacha davomiylik</dt>
              <dd className="font-mono">{fmtDuration(r(avg._avg.durationSec) ?? 0)}</dd>
            </div>
          </dl>
        </div>
      </div>

      <div className="grid lg:grid-cols-3 gap-4">
        <div className="card p-4">
          <p className="text-sm font-bold mb-3">Mavzular bo‘yicha darslar</p>
          {byMode.length ? (
            <ul className="space-y-1.5 text-sm">
              {byMode
                .sort((a, b) => b._count._all - a._count._all)
                .map((m) => (
                  <li key={m.mode} className="flex justify-between">
                    <span className="text-slate-300">{getSpeakingMode(m.mode).titleUz}</span>
                    <span className="font-mono text-slate-400">{m._count._all}</span>
                  </li>
                ))}
            </ul>
          ) : (
            <p className="text-sm text-slate-500">Hali darslar yo‘q.</p>
          )}
        </div>
        <div className="card p-4">
          <p className="text-sm font-bold mb-3">Yangi foydalanuvchilar</p>
          <ul className="space-y-2 text-sm">
            {latestUsers.map((u) => (
              <li key={u.id}>
                <Link href={`/admin/users/${u.id}`} className="font-semibold hover:text-indigo-300">
                  {u.name}
                </Link>
                <p className="text-[11px] text-slate-500">
                  {u.email} · {fmtDate(u.createdAt)}
                </p>
              </li>
            ))}
            {!latestUsers.length && <li className="text-slate-500">Hali yo‘q.</li>}
          </ul>
        </div>
        <div className="card p-4">
          <p className="text-sm font-bold mb-3">Oxirgi darslar</p>
          <ul className="space-y-2 text-sm">
            {latestSessions.map((s) => (
              <li key={s.id} className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <Link href={`/admin/users/${s.user.id}`} className="font-semibold hover:text-indigo-300 truncate block">
                    {s.user.name}
                  </Link>
                  <p className="text-[11px] text-slate-500">
                    {getSpeakingMode(s.mode).titleUz} · {fmtDuration(s.durationSec)} · {fmtDate(s.createdAt)}
                  </p>
                </div>
                <Score v={s.overall} />
              </li>
            ))}
            {!latestSessions.length && <li className="text-slate-500">Hali yo‘q.</li>}
          </ul>
        </div>
      </div>
    </div>
  );
}
