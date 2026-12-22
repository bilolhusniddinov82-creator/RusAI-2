import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { db } from "@/server/db";
import { fmtDate, fmtDuration, requireAdmin } from "@/server/admin/access";
import { isAdminEmail } from "@/server/auth";
import { getSpeakingMode } from "@/shared/speaking/modes";
import { Badge, PageTitle, Score, Stat } from "@/client/components/admin/ui";
import { deleteUser, setUserRole } from "@/server/admin/actions";

type Line = { role: string; text: string };
type Fix = { original: string; corrected: string; explanation_uz: string };

export default async function AdminUser({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const admin = await requireAdmin(`/admin/users/${id}`);
  const user = await db().user.findUnique({
    where: { id },
    include: {
      profile: true,
      speakingSessions: { orderBy: { createdAt: "desc" }, take: 30 },
      _count: { select: { sessions: true } },
    },
  });
  if (!user) notFound();

  const data = (user.profile?.data ?? {}) as {
    learning?: {
      vocabStatus?: Record<string, string>;
      lessonProgress?: Record<string, number>;
      achievements?: string[];
      levelTests?: Record<string, { score: number; passed: boolean }>;
    };
  };
  const vocab = Object.values(data.learning?.vocabStatus ?? {});
  const lessons = Object.entries(data.learning?.lessonProgress ?? {});
  const isAdmin = user.role === "admin" || isAdminEmail(user.email);
  const self = user.id === admin.id;

  return (
    <div className="max-w-5xl space-y-5">
      <Link href="/admin/users" className="inline-flex items-center gap-1.5 text-sm text-slate-400 hover:text-slate-200">
        <ArrowLeft className="w-4 h-4" /> Foydalanuvchilar
      </Link>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <PageTitle title={user.name} sub={user.email} />
        <div className="flex items-center gap-2">
          {isAdmin && <Badge tone="admin">admin</Badge>}
          {!self && (
            <>
              <form action={setUserRole}>
                <input type="hidden" name="id" value={user.id} />
                <input type="hidden" name="role" value={user.role === "admin" ? "user" : "admin"} />
                <button className="px-3 py-2 rounded-xl btn-ghost text-xs" disabled={isAdminEmail(user.email)}>
                  {user.role === "admin" ? "Adminlikni olish" : "Admin qilish"}
                </button>
              </form>
              <form action={deleteUser}>
                <input type="hidden" name="id" value={user.id} />
                <button className="px-3 py-2 rounded-xl text-xs font-bold border border-rose-500/50 text-rose-300 bg-rose-500/10 hover:bg-rose-500/20">
                  O‘chirish
                </button>
              </form>
            </>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Stat label="Daraja" value={user.profile?.level ?? "—"} hint={user.profile?.goal ? `Maqsad: ${user.profile.goal}` : undefined} />
        <Stat label="XP" value={user.profile?.xp ?? 0} hint={`Streak: ${user.profile?.streak ?? 0} kun`} />
        <Stat label="So‘zlar (bilaman)" value={vocab.filter((v) => v === "known").length} hint={`${vocab.length} ta ko‘rilgan`} />
        <Stat label="Speaking darslar" value={user.speakingSessions.length} hint={`Kirishlar: ${user._count.sessions}`} />
      </div>

      <div className="card p-4 text-sm grid sm:grid-cols-3 gap-3">
        <p>
          <span className="text-slate-500">Ro‘yxatdan o‘tgan:</span> {fmtDate(user.createdAt)}
        </p>
        <p>
          <span className="text-slate-500">Oxirgi faollik:</span> {fmtDate(user.lastSeenAt)}
        </p>
        <p>
          <span className="text-slate-500">Progress yangilangan:</span> {fmtDate(user.profile?.updatedAt)}
        </p>
        {lessons.length > 0 && (
          <p className="sm:col-span-3">
            <span className="text-slate-500">Darslar progressi:</span>{" "}
            {lessons.map(([k, v]) => `${k} ${v}%`).join(" · ")}
          </p>
        )}
        {!!data.learning?.achievements?.length && (
          <p className="sm:col-span-3">
            <span className="text-slate-500">Yutuqlar:</span> {data.learning.achievements.join(", ")}
          </p>
        )}
      </div>

      <div>
        <p className="text-sm font-bold mb-2">Speaking darslar</p>
        <div className="space-y-2">
          {user.speakingSessions.map((s) => {
            const transcript = (Array.isArray(s.transcript) ? s.transcript : []) as Line[];
            const fixes = (Array.isArray(s.corrections) ? s.corrections : []) as Fix[];
            return (
              <details key={s.id} className="card p-3 group">
                <summary className="cursor-pointer list-none flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                  <span className="font-semibold">{getSpeakingMode(s.mode).titleUz}</span>
                  <span className="text-xs text-slate-500">
                    {fmtDate(s.createdAt)} · {fmtDuration(s.durationSec)} · {s.engine === "realtime" ? "real-time" : "oddiy"}
                  </span>
                  <span className="ml-auto flex gap-3 text-xs">
                    <span>
                      Umumiy <Score v={s.overall} />
                    </span>
                    <span>
                      G <Score v={s.grammar} />
                    </span>
                    <span>
                      L <Score v={s.vocabulary} />
                    </span>
                    <span>
                      R <Score v={s.fluency} />
                    </span>
                    <span>
                      T <Score v={s.pronunciation} />
                    </span>
                  </span>
                </summary>
                <div className="mt-3 pt-3 border-t border-slate-800 space-y-1 max-h-80 overflow-y-auto">
                  {transcript.map((t, i) => (
                    <p key={i} className={t.role === "user" ? "text-xs text-indigo-300" : "text-xs text-slate-400"}>
                      <b>{t.role === "user" ? "O‘quvchi: " : "Anna: "}</b>
                      {t.text}
                    </p>
                  ))}
                  {fixes.map((f, i) => (
                    <p key={`f${i}`} className="text-xs">
                      <span className="line-through text-rose-300/80">{f.original}</span>{" "}
                      <span className="text-emerald-300">→ {f.corrected}</span>{" "}
                      <span className="text-slate-500">— {f.explanation_uz}</span>
                    </p>
                  ))}
                </div>
              </details>
            );
          })}
          {!user.speakingSessions.length && <p className="text-sm text-slate-500">Hali speaking darslar yo‘q.</p>}
        </div>
      </div>
    </div>
  );
}
