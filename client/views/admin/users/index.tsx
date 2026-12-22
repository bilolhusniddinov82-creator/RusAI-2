import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { Search } from "lucide-react";
import { db } from "@/server/db";
import { fmtDate, requireAdmin } from "@/server/admin/access";
import { isAdminEmail } from "@/server/auth";
import { Badge, PageTitle } from "@/client/components/admin/ui";

const PAGE = 30;

export default async function AdminUsers({ searchParams }: { searchParams: Promise<{ q?: string; page?: string }> }) {
  await requireAdmin("/admin/users");
  const { q = "", page = "1" } = await searchParams;
  const pageNo = Math.max(1, Number(page) || 1);
  const where: Prisma.UserWhereInput = q.trim()
    ? {
        OR: [
          { name: { contains: q.trim(), mode: "insensitive" } },
          { email: { contains: q.trim(), mode: "insensitive" } },
        ],
      }
    : {};

  const [total, users] = await Promise.all([
    db().user.count({ where }),
    db().user.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (pageNo - 1) * PAGE,
      take: PAGE,
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        createdAt: true,
        lastSeenAt: true,
        profile: { select: { level: true, xp: true, streak: true } },
        _count: { select: { speakingSessions: true } },
      },
    }),
  ]);
  const pages = Math.max(1, Math.ceil(total / PAGE));

  return (
    <div className="max-w-6xl">
      <PageTitle title="Foydalanuvchilar" sub={`Jami: ${total}`} />
      <form className="flex gap-2 mb-4 max-w-md">
        <div className="flex-1 flex items-center gap-2 rounded-xl bg-slate-800 px-3 focus-within:ring-2 focus-within:ring-indigo-500">
          <Search className="w-4 h-4 text-slate-500" />
          <input name="q" defaultValue={q} placeholder="Ism yoki email" className="flex-1 bg-transparent py-2.5 text-sm outline-none" />
        </div>
        <button className="px-4 rounded-xl btn-primary text-sm">Qidirish</button>
      </form>

      <div className="card overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-slate-500 border-b border-slate-800">
              <th className="p-3 font-semibold">Foydalanuvchi</th>
              <th className="p-3 font-semibold">Daraja</th>
              <th className="p-3 font-semibold">XP</th>
              <th className="p-3 font-semibold">Streak</th>
              <th className="p-3 font-semibold">Darslar</th>
              <th className="p-3 font-semibold">Ro‘yxatdan</th>
              <th className="p-3 font-semibold">Oxirgi faollik</th>
            </tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id} className="border-b border-slate-800/60 hover:bg-slate-800/40">
                <td className="p-3">
                  <Link href={`/admin/users/${u.id}`} className="font-semibold hover:text-indigo-300">
                    {u.name}
                  </Link>{" "}
                  {(u.role === "admin" || isAdminEmail(u.email)) && <Badge tone="admin">admin</Badge>}
                  <p className="text-[11px] text-slate-500">{u.email}</p>
                </td>
                <td className="p-3">{u.profile?.level ?? "—"}</td>
                <td className="p-3 font-mono">{u.profile?.xp ?? 0}</td>
                <td className="p-3 font-mono">{u.profile?.streak ?? 0}</td>
                <td className="p-3 font-mono">{u._count.speakingSessions}</td>
                <td className="p-3 text-xs text-slate-400 whitespace-nowrap">{fmtDate(u.createdAt)}</td>
                <td className="p-3 text-xs text-slate-400 whitespace-nowrap">{fmtDate(u.lastSeenAt)}</td>
              </tr>
            ))}
            {!users.length && (
              <tr>
                <td colSpan={7} className="p-6 text-center text-slate-500">
                  Foydalanuvchi topilmadi.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {pages > 1 && (
        <div className="flex items-center gap-2 mt-4 text-sm">
          {pageNo > 1 && (
            <Link className="px-3 py-1.5 rounded-lg btn-ghost" href={`/admin/users?q=${encodeURIComponent(q)}&page=${pageNo - 1}`}>
              ← Oldingi
            </Link>
          )}
          <span className="text-slate-400">
            {pageNo} / {pages}
          </span>
          {pageNo < pages && (
            <Link className="px-3 py-1.5 rounded-lg btn-ghost" href={`/admin/users?q=${encodeURIComponent(q)}&page=${pageNo + 1}`}>
              Keyingi →
            </Link>
          )}
        </div>
      )}
    </div>
  );
}
