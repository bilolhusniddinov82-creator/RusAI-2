"use client";

import { ArrowRight, Clock, Mic2, RotateCcw, Sparkles, Volume2 } from "lucide-react";
import { ProgressRing } from "@/client/components/ui/progress-ring";
import { CorrectionCard } from "@/client/components/speaking/live-transcript";
import { MODE_ICONS } from "@/client/components/speaking/mode-picker";
import { getSpeakingMode } from "@/shared/speaking/modes";
import { speak } from "@/client/lib/speech/tts";
import type { SpeakingEvaluation } from "@/shared/speaking/types";

const SCORE_LABELS: { key: keyof SpeakingEvaluation["scores"]; label: string; hint: string }[] = [
  { key: "grammar", label: "Grammatika", hint: "Ruscha gaplaringiz qanchalik to'g'ri tuzilgani" },
  { key: "vocabulary", label: "Lug'at", hint: "Ishlatilgan so'zlar soni va xilma-xilligi" },
  { key: "fluency", label: "Ravonlik", hint: "Ovozingiz bo'yicha o'lchandi: nutq tezligi va javob uzunligi" },
  { key: "pronunciation", label: "Talaffuz", hint: "Ovozingiz bo'yicha o'lchandi: so'zlaringiz qanchalik aniq tanildi" },
];

function fmt(sec: number) {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function SessionResults({
  result,
  onRestart,
  onStartMode,
  onChooseAnother,
}: {
  result: SpeakingEvaluation;
  onRestart: () => void;
  onStartMode: (modeId: SpeakingEvaluation["nextLesson"]["modeId"]) => void;
  onChooseAnother: () => void;
}) {
  const next = getSpeakingMode(result.nextLesson.modeId);
  const NextIcon = MODE_ICONS[next.id];

  return (
    <div className="w-full space-y-4 animate-in">
      <div className="card p-5 flex flex-col sm:flex-row items-center gap-5">
        {result.overall !== null ? (
          <ProgressRing pct={result.overall} size={104} />
        ) : (
          <div className="w-[104px] h-[104px] rounded-full border-8 border-slate-800 flex items-center justify-center text-slate-500 text-sm">
            —
          </div>
        )}
        <div className="flex-1 text-center sm:text-left">
          <p className="text-xs uppercase tracking-wide text-slate-500 mb-1">Dars natijasi</p>
          <p className="text-base font-semibold leading-snug">{result.summaryUz}</p>
          <div className="flex flex-wrap justify-center sm:justify-start gap-x-4 gap-y-1 mt-2 text-xs text-slate-400">
            <span className="flex items-center gap-1">
              <Clock className="w-3.5 h-3.5" /> {fmt(result.stats.durationSec)}
            </span>
            <span className="flex items-center gap-1">
              <Mic2 className="w-3.5 h-3.5" /> {result.stats.russianTurns} ta ruscha javob
            </span>
            <span>{result.stats.words} so’z</span>
            {result.stats.wpm !== null && <span>{result.stats.wpm} so’z/daqiqa</span>}
          </div>
        </div>
      </div>

      {!result.insufficient && (
        <div className="card p-5 space-y-4">
          {SCORE_LABELS.map(({ key, label, hint }) => {
            const v = result.scores[key];
            return (
              <div key={key}>
                <div className="flex justify-between items-baseline text-sm mb-1">
                  <span className="font-semibold">{label}</span>
                  <span className="font-mono text-slate-300">{v === null ? "o'lchanmadi" : `${v}%`}</span>
                </div>
                <div className="h-2 rounded-full bg-slate-800 overflow-hidden">
                  {v !== null && (
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-violet-500"
                      style={{ width: `${v}%`, transition: "width 0.8s ease" }}
                    />
                  )}
                </div>
                <p className="text-[11px] text-slate-500 mt-1">{hint}</p>
              </div>
            );
          })}
          <p className="text-xs text-slate-400 rounded-xl bg-slate-800/60 p-3 leading-relaxed">
            🎙 {result.pronunciationNote}
          </p>
          {result.unclearWords.length > 0 && (
            <div>
              <p className="text-xs text-slate-400 mb-1.5">Aniqroq aytish kerak bo’lgan so’zlar:</p>
              <div className="flex flex-wrap gap-1.5">
                {result.unclearWords.map((w) => (
                  <button
                    key={w}
                    onClick={() => speak(w)}
                    className="text-xs px-2.5 py-1 rounded-full border border-amber-500/40 bg-amber-500/10 text-amber-300 flex items-center gap-1"
                  >
                    <Volume2 className="w-3 h-3" /> {w}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {(result.strengthsUz.length > 0 || result.improvementsUz.length > 0) && (
        <div className="grid sm:grid-cols-2 gap-4">
          {result.strengthsUz.length > 0 && (
            <div className="card p-4">
              <p className="text-xs uppercase tracking-wide text-emerald-400 font-bold mb-2">Yaxshi tomonlar</p>
              <ul className="space-y-1.5 text-sm text-slate-300">
                {result.strengthsUz.map((s, i) => (
                  <li key={i}>✓ {s}</li>
                ))}
              </ul>
            </div>
          )}
          {result.improvementsUz.length > 0 && (
            <div className="card p-4">
              <p className="text-xs uppercase tracking-wide text-amber-400 font-bold mb-2">Nimani yaxshilash kerak</p>
              <ul className="space-y-1.5 text-sm text-slate-300">
                {result.improvementsUz.map((s, i) => (
                  <li key={i}>→ {s}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {result.corrections.length > 0 && (
        <div className="card p-4">
          <p className="text-xs uppercase tracking-wide text-slate-500 font-bold mb-3">
            Tuzatilgan gaplar ({result.corrections.length})
          </p>
          <div className="space-y-2.5">
            {result.corrections.map((c, i) => (
              <CorrectionCard key={i} c={c} />
            ))}
          </div>
        </div>
      )}

      {result.newVocabulary.length > 0 && (
        <div className="card p-4">
          <p className="text-xs uppercase tracking-wide text-slate-500 font-bold mb-3">Yangi so’zlar</p>
          <div className="grid sm:grid-cols-2 gap-2">
            {result.newVocabulary.map((v) => (
              <button
                key={v.ru}
                onClick={() => speak(v.ru)}
                className="flex items-center gap-2 rounded-xl bg-slate-800/70 px-3 py-2 text-left hover:bg-slate-800"
              >
                <Volume2 className="w-4 h-4 text-indigo-400 shrink-0" />
                <span className="text-sm font-semibold">{v.ru}</span>
                <span className="text-xs text-slate-400 ml-auto text-right">{v.uz}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="card p-4 border-indigo-500/40">
        <p className="text-xs uppercase tracking-wide text-indigo-400 font-bold mb-2">Keyingi dars</p>
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-indigo-500/15 flex items-center justify-center shrink-0">
            <NextIcon className="w-5 h-5 text-indigo-400" />
          </div>
          <div className="flex-1 min-w-0">
            <p className="font-bold text-sm">
              {next.titleUz} <span className="text-slate-500 font-normal">· {next.titleRu}</span>
            </p>
            <p className="text-xs text-slate-400">{result.nextLesson.reasonUz}</p>
          </div>
        </div>
        <button
          onClick={() => onStartMode(next.id)}
          className="mt-3 w-full flex items-center justify-center gap-2 py-3 rounded-xl btn-primary text-sm"
        >
          Boshlash <ArrowRight className="w-4 h-4" />
        </button>
      </div>

      <div className="flex flex-col sm:flex-row gap-2.5">
        <button onClick={onRestart} className="flex-1 flex items-center justify-center gap-2 py-3 rounded-xl btn-ghost text-sm">
          <RotateCcw className="w-4 h-4" /> Shu darsni qaytarish
        </button>
        <button onClick={onChooseAnother} className="flex-1 flex items-center justify-center gap-2 py-3 rounded-xl btn-ghost text-sm">
          <Sparkles className="w-4 h-4" /> Boshqa mavzu tanlash
        </button>
      </div>
      <p className="text-[11px] text-center text-slate-500">
        {result.source === "ai" ? "Grammatika va lug'at AI tomonidan transkript asosida baholandi." : "Grammatika va lug'at transkript asosida avtomatik hisoblandi."}
      </p>
    </div>
  );
}
