"use client";

import { useEffect, useRef } from "react";
import { Keyboard, Volume2 } from "lucide-react";
import { speak } from "@/client/lib/speech/tts";
import type { SessionCorrection, Turn } from "@/shared/speaking/types";
import { cn } from "@/shared/utils";

/** "Как тебя зовут? — Ismingiz nima?" → Russian line + Uzbek gloss. */
export function splitGloss(text: string): { ru: string; uz: string | null } {
  const m = text.match(/^(.*?)\s[—–]\s([A-Za-zʻ'’][^]*)$/);
  if (m && !/[а-яё]/i.test(m[2])) return { ru: m[1], uz: m[2] };
  return { ru: text, uz: null };
}

export function CorrectionCard({ c }: { c: Pick<SessionCorrection, "original" | "corrected" | "explanation_uz" | "example_ru" | "example_uz" | "category"> }) {
  const label = c.category === "uzbek_to_russian" ? "Ruschasi" : "Tuzatish";
  return (
    <div className="rounded-2xl border border-rose-500/40 bg-rose-500/10 p-3 text-left">
      <p className="text-[11px] uppercase tracking-wide font-bold text-rose-400 mb-1.5">{label}</p>
      <p className="text-sm">
        <span className="line-through text-rose-300/80 break-words">{c.original}</span>
      </p>
      <p className="text-sm font-semibold text-emerald-300 mt-0.5 flex items-start gap-1.5">
        <span className="break-words">→ {c.corrected}</span>
        <button
          onClick={() => speak(c.corrected)}
          className="shrink-0 p-1 -m-1 text-emerald-400/80 hover:text-emerald-300"
          aria-label="Tinglash"
        >
          <Volume2 className="w-3.5 h-3.5" />
        </button>
      </p>
      <p className="text-xs text-slate-300 mt-2 leading-relaxed">💡 {c.explanation_uz}</p>
      {c.example_ru && (
        <p className="text-xs text-slate-400 mt-1.5">
          Misol: <span className="text-slate-200">{c.example_ru}</span>
          {c.example_uz && <span className="italic"> — {c.example_uz}</span>}
        </p>
      )}
    </div>
  );
}

export function LiveTranscript({
  turns,
  corrections,
  className,
}: {
  turns: Turn[];
  corrections: SessionCorrection[];
  className?: string;
}) {
  const end = useRef<HTMLDivElement>(null);
  const lastLen = turns.length ? turns[turns.length - 1].text.length : 0;

  useEffect(() => {
    end.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [turns.length, lastLen, corrections.length]);

  const turnIds = new Set(turns.map((t) => t.id));
  const orphan = corrections.filter((c) => !c.turnId || !turnIds.has(c.turnId));

  return (
    <div className={cn("space-y-3 overflow-y-auto overscroll-contain", className)} aria-live="polite">
      {turns.map((t) => {
        const mine = corrections.filter((c) => c.turnId === t.id);
        if (t.role === "assistant") {
          const { ru, uz } = splitGloss(t.text);
          return (
            <div key={t.id} className="flex">
              <div className="max-w-[88%] rounded-2xl rounded-tl-md bg-slate-800 px-3.5 py-2.5">
                <p className="text-[11px] font-bold text-violet-300 mb-0.5">Anna</p>
                <p className="text-sm leading-relaxed text-slate-100 break-words">
                  {ru || "…"}
                  {t.partial && <span className="inline-block w-1.5 h-3.5 ml-1 align-middle bg-violet-300 animate-pulse" />}
                </p>
                {uz && <p className="text-xs text-slate-400 italic mt-1 break-words">{uz}</p>}
              </div>
            </div>
          );
        }
        return (
          <div key={t.id} className="space-y-2">
            <div className="flex justify-end">
              <div className="max-w-[88%] rounded-2xl rounded-tr-md bg-indigo-500/15 border border-indigo-500/30 px-3.5 py-2.5">
                <p className="text-sm leading-relaxed text-indigo-100 break-words">
                  {t.typed && <Keyboard className="inline w-3.5 h-3.5 mr-1 -mt-0.5 text-indigo-300" />}
                  {t.text || <span className="text-indigo-300/70">gapiryapsiz…</span>}
                </p>
              </div>
            </div>
            {mine.map((c) => (
              <div key={c.id} className="pl-6 sm:pl-12">
                <CorrectionCard c={c} />
              </div>
            ))}
          </div>
        );
      })}
      {orphan.map((c) => (
        <div key={c.id} className="pl-6 sm:pl-12">
          <CorrectionCard c={c} />
        </div>
      ))}
      <div ref={end} />
    </div>
  );
}
