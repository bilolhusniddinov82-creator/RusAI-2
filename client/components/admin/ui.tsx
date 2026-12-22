import { cn } from "@/shared/utils";

// Small presentational pieces shared by the admin pages (server components).

export function PageTitle({ title, sub }: { title: string; sub?: string }) {
  return (
    <div className="mb-6">
      <h1 className="text-2xl font-extrabold font-display">{title}</h1>
      {sub && <p className="text-sm text-slate-400 mt-1">{sub}</p>}
    </div>
  );
}

export function Stat({ label, value, hint, tone }: { label: string; value: string | number; hint?: string; tone?: "ok" | "warn" }) {
  return (
    <div className="card p-4">
      <p className="text-xs text-slate-500 font-semibold">{label}</p>
      <p
        className={cn(
          "text-2xl font-extrabold font-mono mt-1",
          tone === "ok" && "text-emerald-400",
          tone === "warn" && "text-amber-400"
        )}
      >
        {value}
      </p>
      {hint && <p className="text-[11px] text-slate-500 mt-0.5">{hint}</p>}
    </div>
  );
}

export function Score({ v }: { v: number | null | undefined }) {
  if (v === null || v === undefined) return <span className="text-slate-600">—</span>;
  return (
    <span className={cn("font-mono font-bold", v >= 75 ? "text-emerald-400" : v >= 50 ? "text-amber-400" : "text-rose-400")}>
      {v}
    </span>
  );
}

export function Bars({ data }: { data: { label: string; value: number }[] }) {
  const max = Math.max(1, ...data.map((d) => d.value));
  return (
    <div className="flex items-end gap-1 h-32">
      {data.map((d) => (
        <div key={d.label} className="flex-1 flex flex-col items-center gap-1 min-w-0" title={`${d.label}: ${d.value}`}>
          <span className="text-[10px] font-mono text-slate-400">{d.value || ""}</span>
          <div
            className="w-full rounded-t-md bg-gradient-to-t from-indigo-500 to-violet-500"
            style={{ height: `${Math.max(2, (d.value / max) * 96)}px`, opacity: d.value ? 1 : 0.25 }}
          />
          <span className="text-[9px] text-slate-500 truncate w-full text-center">{d.label}</span>
        </div>
      ))}
    </div>
  );
}

export function Badge({ children, tone = "neutral" }: { children: React.ReactNode; tone?: "neutral" | "ok" | "warn" | "bad" | "admin" }) {
  return (
    <span
      className={cn(
        "inline-flex items-center text-[11px] font-bold px-2 py-0.5 rounded-full border",
        tone === "neutral" && "border-slate-700 text-slate-400",
        tone === "ok" && "border-emerald-500/40 text-emerald-300 bg-emerald-500/10",
        tone === "warn" && "border-amber-500/40 text-amber-300 bg-amber-500/10",
        tone === "bad" && "border-rose-500/40 text-rose-300 bg-rose-500/10",
        tone === "admin" && "border-amber-400/60 text-amber-300 bg-amber-500/10"
      )}
    >
      {children}
    </span>
  );
}
