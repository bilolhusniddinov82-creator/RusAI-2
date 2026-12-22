import Link from "next/link";
import { db } from "@/server/db";
import { fmtDate, fmtDuration, requireAdmin } from "@/server/admin/access";
import { SPEAKING_MODES, getSpeakingMode } from "@/shared/speaking/modes";
import { PageTitle, Score } from "@/client/components/admin/ui";

const PAGE = 40;

type Line = { role: string; text: string };

export default async function AdminSessions({ searchParams }: { searchParams: Promise<{ mode?: string; page?: string }> }) {
  await requireAdmin("/admin/sessions");
  const { mode = "", page = "1" } = await searchParams;
  const pageNo = Math.max(1, Number(page) || 1);
  const where = SPEAKING_MODES.some((m) => m.id === mode) ? { mode } : {};

  const [total, sessions] = await Promise.all([
    db().speakingSession.count({ where }),
    db().speakingSession.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (pageNo - 1) * PAGE,
      take: PAGE,
      include: { user: { select: { id: true, name: true } } },
    }),
  ]);
  const pages = Math.max(1, Math.ceil(total / PAGE));
  const link = (p: number) => `/admin/sessions?mode=${mode}&page=${p}`;

  return (
    <div className="max-w-6xl">
      <PageTitle title="Speaking darslar" sub={`Jami: ${total}`} />
      <div className="flex flex-wrap gap-1.5 mb-4">
        <Link href="/admin/sessions" className={`px-3 py-1.5 rounded-full text-xs border ${!mode ? "border-indigo-500 text-indigo-300" : "border-slate-700 text-slate-400"}`}>
          Hammasi
        </Link>
        {SPEAKING_MODES.map((m) => (
          <Link
            key={m.id}
            href={`/admin/sessions?mode=${m.id}`}
            className={`px-3 py-1.5 rounded-full text-xs border ${mode === m.id ? "border-indigo-500 text-indigo-300" : "border-slate-700 text-slate-400"}`}
          >
            {m.titleUz}
          </Link>
        ))}
      </div>

      <div className="space-y-2">
        {sessions.map((s) => {
          const transcript = (Array.isArray(s.transcript) ? s.transcript : []) as Line[];
          return (
            <details key={s.id} className="card p-3">
              <summary className="cursor-pointer list-none flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                <Link href={`/admin/users/${s.user.id}`} className="font-semibold hover:text-indigo-300">
                  {s.user.name}
                </Link>
                <span className="text-xs text-slate-400">{getSpeakingMode(s.mode).titleUz}</span>
                <span className="text-xs text-slate-500">
                  {fmtDate(s.createdAt)} · {fmtDuration(s.durationSec)} · {s.studentTurns} javob · {s.engine === "realtime" ? "real-time" : "oddiy"}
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
                {!transcript.length && <p className="text-xs text-slate-500">Transkript yo‘q.</p>}
              </div>
            </details>
          );
        })}
        {!sessions.length && <p className="text-sm text-slate-500">Hali darslar yo‘q.</p>}
      </div>

      {pages > 1 && (
        <div className="flex items-center gap-2 mt-4 text-sm">
          {pageNo > 1 && (
            <Link className="px-3 py-1.5 rounded-lg btn-ghost" href={link(pageNo - 1)}>
              ← Oldingi
            </Link>
          )}
          <span className="text-slate-400">
            {pageNo} / {pages}
          </span>
          {pageNo < pages && (
            <Link className="px-3 py-1.5 rounded-lg btn-ghost" href={link(pageNo + 1)}>
              Keyingi →
            </Link>
          )}
        </div>
      )}
    </div>
  );
}
