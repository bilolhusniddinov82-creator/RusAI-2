"use client";

import { useState } from "react";
import { ChevronDown, History } from "lucide-react";
import { MODE_ICONS } from "@/client/components/speaking/mode-picker";
import { getSpeakingMode } from "@/shared/speaking/modes";
import type { SpeakingRecord } from "@/client/store/learning-store";
import { cn } from "@/shared/utils";

export function SpeakingHistory({ records }: { records: SpeakingRecord[] }) {
  const [open, setOpen] = useState<string | null>(null);
  if (!records.length) return null;

  return (
    <div className="w-full">
      <p className="flex items-center gap-2 text-xs uppercase tracking-wide text-slate-500 font-bold mb-2">
        <History className="w-3.5 h-3.5" /> Suhbatlar tarixi
      </p>
      <div className="space-y-2">
        {records.map((r) => {
          const mode = getSpeakingMode(r.mode);
          const Icon = MODE_ICONS[mode.id];
          const expanded = open === r.id;
          return (
            <div key={r.id} className="card overflow-hidden">
              <button
                onClick={() => setOpen(expanded ? null : r.id)}
                className="w-full flex items-center gap-3 p-3 text-left"
                aria-expanded={expanded}
              >
                <Icon className="w-4 h-4 text-slate-400 shrink-0" />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold truncate">{mode.titleUz}</p>
                  <p className="text-[11px] text-slate-500">
                    {new Date(r.at).toLocaleString("uz-UZ", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
                    {" · "}
                    {Math.max(1, Math.round(r.durationSec / 60))} daq
                    {r.engine === "browser" && " · oddiy rejim"}
                  </p>
                </div>
                <span className="font-mono text-sm text-slate-300">{r.overall === null ? "—" : `${r.overall}%`}</span>
                <ChevronDown className={cn("w-4 h-4 text-slate-500 transition-transform", expanded && "rotate-180")} />
              </button>
              {expanded && (
                <div className="border-t border-slate-800 p-3 space-y-1.5 max-h-72 overflow-y-auto">
                  {r.transcript.map((t, i) => (
                    <p key={i} className={cn("text-xs leading-relaxed", t.role === "user" ? "text-indigo-300" : "text-slate-400")}>
                      <span className="font-semibold">{t.role === "user" ? "Siz: " : "Anna: "}</span>
                      {t.text}
                    </p>
                  ))}
                  {r.corrections.length > 0 && (
                    <div className="pt-2 mt-2 border-t border-slate-800 space-y-1">
                      {r.corrections.map((c, i) => (
                        <p key={i} className="text-xs">
                          <span className="line-through text-rose-300/80">{c.original}</span>{" "}
                          <span className="text-emerald-300">→ {c.corrected}</span>
                          <span className="text-slate-500"> — {c.explanation_uz}</span>
                        </p>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
