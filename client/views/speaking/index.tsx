"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, Clock, Keyboard, Loader2, Mic, PhoneOff, Radio, Send, Wifi } from "lucide-react";
import { Sidebar } from "@/client/components/dashboard/sidebar";
import { ModeTabs } from "@/client/components/speaking/mode-tabs";
import { ModePicker, MODE_ICONS } from "@/client/components/speaking/mode-picker";
import { AudioVisualizer, MicButton, TeacherAvatar } from "@/client/components/speaking/audio-visualizer";
import { LiveTranscript } from "@/client/components/speaking/live-transcript";
import { SessionResults } from "@/client/components/speaking/session-results";
import { SpeakingHistory } from "@/client/components/speaking/speaking-history";
import type { OrbPhase } from "@/client/components/speaking/voice-orb";
import { useRealtimeTeacher } from "@/client/speaking/use-realtime-teacher";
import { useBrowserTeacher } from "@/client/speaking/use-browser-teacher";
import { getSpeakingMode, type SpeakingModeId } from "@/shared/speaking/modes";
import { isRussian, type Engine, type SessionCorrection, type SpeakingEvaluation, type Turn } from "@/shared/speaking/types";
import { primeSpeech } from "@/client/lib/speech/tts";
import { useUserStore } from "@/client/store/user-store";
import { useLearningStore } from "@/client/store/learning-store";
import { cn } from "@/shared/utils";

// AI Russian Speaking Teacher for Uzbek-speaking learners.
// Engine 1: OpenAI Realtime over WebRTC (real-time voice, server-minted
// ephemeral key). Engine 2 (fallback): browser speech recognition/synthesis
// + the teacher over text. Both feed the same lesson UI and the same
// transcript-and-audio-based evaluation.

type Stage = "select" | "live" | "evaluating" | "results";
type Banner = { tone: "info" | "warn" | "error"; text: string; action?: { label: string; run: () => void } };

interface Snapshot {
  mode: SpeakingModeId;
  engine: Engine;
  durationSec: number;
  turns: Turn[];
  corrections: SessionCorrection[];
}

function clock(sec: number) {
  const s = Math.max(0, Math.round(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export default function SpeakingPage() {
  const level = useUserStore((s) => s.level);
  const addXp = useUserStore((s) => s.addXp);
  const addMinutes = useUserStore((s) => s.addMinutes);
  const setLessonProgress = useLearningStore((s) => s.setLessonProgress);
  const unlockAchievement = useLearningStore((s) => s.unlockAchievement);
  const addSpeakingRecord = useLearningStore((s) => s.addSpeakingRecord);
  const history = useLearningStore((s) => s.speakingHistory) ?? [];

  const realtime = useRealtimeTeacher();
  const browser = useBrowserTeacher();
  const [engineKind, setEngineKind] = useState<Engine>("realtime");
  const engine = engineKind === "realtime" ? realtime : browser;

  const [mounted, setMounted] = useState(false);
  const [stage, setStage] = useState<Stage>("select");
  const [modeId, setModeId] = useState<SpeakingModeId>("intro");
  const [starting, setStarting] = useState(false);
  const [banner, setBanner] = useState<Banner | null>(null);
  const [limits, setLimits] = useState({ max: 600, idle: 120 });
  const [startedAt, setStartedAt] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [showKeyboard, setShowKeyboard] = useState(false);
  const [text, setText] = useState("");
  const [result, setResult] = useState<SpeakingEvaluation | null>(null);
  const [evalError, setEvalError] = useState<string | null>(null);
  const snapshot = useRef<Snapshot | null>(null);
  const lastActivity = useRef(0);
  const finishing = useRef(false);

  useEffect(() => setMounted(true), []);

  // Real-time readiness, shown before the lesson starts (key set? accepted by OpenAI?).
  const [rtStatus, setRtStatus] = useState<{ ok: boolean; message: string } | null>(null);
  useEffect(() => {
    fetch("/api/realtime/session")
      .then((r) => r.json())
      .then((d) => setRtStatus({ ok: !!d?.ok, message: d?.message ?? "" }))
      .catch(() => setRtStatus({ ok: false, message: "Real-time holatini tekshirib bo'lmadi." }));
  }, []);

  const mode = getSpeakingMode(modeId);
  const ModeIcon = MODE_ICONS[mode.id];
  const elapsed = startedAt ? (now - startedAt) / 1000 : 0;
  const remaining = limits.max - elapsed;

  // ---------- start ----------
  const startLesson = useCallback(
    async (id: SpeakingModeId, forceBrowser = false) => {
      // Unlock browser speech inside the click, before any await (iOS).
      primeSpeech();
      setModeId(id);
      setStarting(true);
      setBanner(null);
      setResult(null);
      setEvalError(null);
      finishing.current = false;

      const begin = (kind: Engine, max: number, idle: number) => {
        setEngineKind(kind);
        setLimits({ max, idle });
        const t = Date.now();
        setStartedAt(t);
        setNow(t);
        lastActivity.current = t;
        setStage("live");
      };

      try {
        if (!forceBrowser) {
          const res = await realtime.start({ mode: id, level });
          if (res.ok) {
            begin("realtime", res.maxLessonSeconds, res.idleSeconds);
            return;
          }
          if (res.code.startsWith("mic_")) {
            setBanner({
              tone: "error",
              text: res.message,
              action: { label: "Matn yozib davom etish", run: () => startLesson(id, true) },
            });
            return;
          }
          if (res.code === "rate_limited") {
            setBanner({
              tone: "error",
              text: res.message,
              action: { label: "Oddiy rejimda boshlash", run: () => startLesson(id, true) },
            });
            return;
          }
          setBanner({
            tone: "warn",
            text: `${res.message} Shuning uchun dars oddiy rejimda davom etadi: brauzer ovozi, navbatma-navbat suhbat.`,
          });
        }
        const res = await browser.start({ mode: id, level });
        if (res.ok) begin("browser", res.maxLessonSeconds, res.idleSeconds);
      } finally {
        setStarting(false);
      }
    },
    [browser, level, realtime]
  );

  // ---------- finish & evaluate ----------
  const evaluate = useCallback(
    async (snap: Snapshot) => {
      setStage("evaluating");
      setEvalError(null);
      try {
        const res = await fetch("/api/ai/feedback", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            kind: "speaking-session",
            mode: snap.mode,
            level,
            engine: snap.engine,
            durationSec: snap.durationSec,
            turns: snap.turns.slice(-200).map((t) => ({
              role: t.role,
              text: t.text.slice(0, 2000),
              typed: !!t.typed,
              speechMs: t.speechMs ?? null,
              confidence: t.confidence ?? null,
              unclearWords: (t.unclearWords ?? []).slice(0, 30),
            })),
            corrections: snap.corrections.slice(0, 100).map(({ id: _id, turnId: _t, ...c }) => c),
          }),
        });
        const data = await res.json().catch(() => null);
        if (!res.ok || !data?.scores) throw new Error(data?.message ?? "Baholab bo'lmadi.");
        const evaluation = data as SpeakingEvaluation;
        setResult(evaluation);
        setStage("results");

        const studentTurns = snap.turns.filter((t) => t.role === "user" && isRussian(t.text)).length;
        addSpeakingRecord({
          id: `${Date.now()}`,
          at: Date.now(),
          mode: snap.mode,
          engine: snap.engine,
          durationSec: snap.durationSec,
          overall: evaluation.overall,
          scores: evaluation.scores,
          transcript: snap.turns.slice(-60).map((t) => ({ role: t.role, text: t.text })),
          corrections: evaluation.corrections.slice(0, 15).map((c) => ({
            original: c.original,
            corrected: c.corrected,
            explanation_uz: c.explanation_uz,
          })),
        });
        if (studentTurns > 0) {
          addXp(Math.min(150, 20 + studentTurns * 10));
          addMinutes(Math.max(1, Math.round(snap.durationSec / 60)));
          setLessonProgress("speaking-free", 100);
          unlockAchievement("first-conversation");
        }
      } catch (err) {
        setEvalError(err instanceof Error ? err.message : "Baholab bo'lmadi.");
        setStage("results");
      }
    },
    [addMinutes, addSpeakingRecord, addXp, level, setLessonProgress, unlockAchievement]
  );

  const finish = useCallback(() => {
    if (finishing.current) return;
    finishing.current = true;
    const snap: Snapshot = {
      mode: modeId,
      engine: engineKind,
      durationSec: Math.round((Date.now() - startedAt) / 1000),
      turns: engine.turns.filter((t) => t.text.trim()).map((t) => ({ ...t, partial: false })),
      corrections: engine.corrections,
    };
    engine.end();
    snapshot.current = snap;
    setShowKeyboard(false);
    evaluate(snap);
  }, [engine, engineKind, evaluate, modeId, startedAt]);

  // ---------- live timers: max lesson length & idle ----------
  useEffect(() => {
    if (stage !== "live") return;
    const id = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(id);
  }, [stage]);

  const userTurns = engine.turns.filter((t) => t.role === "user").length;
  useEffect(() => {
    lastActivity.current = Date.now();
  }, [userTurns, engine.userSpeaking]);

  useEffect(() => {
    if (stage !== "live") return;
    if (remaining <= 0) {
      setBanner({ tone: "info", text: "Dars vaqti tugadi — natijalarni hisoblayapmiz." });
      finish();
      return;
    }
    const busy = engine.aiSpeaking || engine.thinking || engine.userSpeaking;
    if (!busy && now - lastActivity.current > limits.idle * 1000) {
      setBanner({ tone: "info", text: "Uzoq vaqt javob bo'lmadi, dars avtomatik yakunlandi." });
      finish();
    }
  }, [engine.aiSpeaking, engine.thinking, engine.userSpeaking, finish, limits.idle, now, remaining, stage]);

  // ---------- realtime connection lost mid-lesson → continue on fallback ----------
  useEffect(() => {
    if (stage !== "live" || engineKind !== "realtime" || !realtime.failure) return;
    setBanner({
      tone: "warn",
      text: `${realtime.failure.message} Dars oddiy rejimda (brauzer ovozi) davom etyapti — suhbat saqlanib qoldi.`,
    });
    const turns = realtime.turns.filter((t) => t.text.trim());
    const corrections = realtime.corrections;
    browser.start({ mode: modeId, level, resume: { turns, corrections } }).then(() => setEngineKind("browser"));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [realtime.failure]);

  function sendTyped() {
    const t = text.trim();
    if (!t) return;
    engine.sendText(t);
    setText("");
  }

  const phase: OrbPhase = engine.aiSpeaking
    ? "speaking"
    : engine.thinking
    ? "thinking"
    : engine.userSpeaking || (!engine.muted && engineKind === "realtime")
    ? "listening"
    : "idle";

  const statusText = engine.aiSpeaking
    ? "Anna gapiryapti…"
    : engine.thinking
    ? "O'ylayapti…"
    : engine.muted
    ? engineKind === "browser"
      ? "Gapirish uchun mikrofonni bosing"
      : "Mikrofon o'chirilgan"
    : engine.userSpeaking
    ? "Sizni tinglayapman…"
    : "Gapiring — tinglayapman";

  const bannerBox = banner && (
    <div
      className={cn(
        "w-full rounded-2xl border px-4 py-3 text-sm flex flex-col sm:flex-row sm:items-center gap-2",
        banner.tone === "error" && "border-rose-500/40 bg-rose-500/10 text-rose-200",
        banner.tone === "warn" && "border-amber-500/40 bg-amber-500/10 text-amber-200",
        banner.tone === "info" && "border-sky-500/40 bg-sky-500/10 text-sky-200"
      )}
      role="alert"
    >
      <AlertTriangle className="w-4 h-4 shrink-0 hidden sm:block" />
      <p className="flex-1 leading-snug">{banner.text}</p>
      {banner.action && (
        <button onClick={banner.action.run} className="text-xs font-bold underline underline-offset-2 self-start sm:self-auto">
          {banner.action.label}
        </button>
      )}
    </div>
  );

  return (
    <div className="flex flex-col md:flex-row min-h-screen">
      <Sidebar />
      <main className="flex-1 min-w-0 px-4 py-5 sm:p-6 lg:p-8 max-w-3xl mx-auto w-full flex flex-col items-center gap-4">
        {stage === "select" && <ModeTabs />}

        {/* ---------------- SELECT ---------------- */}
        {stage === "select" && (
          <>
            <div className="w-full text-center">
              <h1 className="text-2xl font-bold font-display">AI o’qituvchi bilan gapirish</h1>
              <p className="text-sm text-slate-400 mt-1">
                Anna siz bilan ruscha gaplashadi, xatolarni o’zbek tilida tushuntiradi.
              </p>
            </div>
            {bannerBox}
            {rtStatus && (
              <p
                className={cn(
                  "w-full text-xs rounded-xl border px-3 py-2 flex items-start gap-2",
                  rtStatus.ok
                    ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                    : "border-amber-500/30 bg-amber-500/10 text-amber-200"
                )}
              >
                {rtStatus.ok ? <Radio className="w-3.5 h-3.5 mt-0.5 shrink-0" /> : <Wifi className="w-3.5 h-3.5 mt-0.5 shrink-0" />}
                <span>
                  {rtStatus.ok
                    ? "Real-time ovozli o‘qituvchi tayyor."
                    : `Real-time ovoz ishlamaydi: ${rtStatus.message} Dars oddiy rejimda (brauzer ovozi) o‘tadi.`}
                </span>
              </p>
            )}
            <div className="w-full flex items-center justify-between text-xs text-slate-400">
              <span>Mavzuni tanlang</span>
              <span>
                Darajangiz: <span className="font-bold text-slate-200">{mounted ? level : "…"}</span>
              </span>
            </div>
            <ModePicker value={modeId} onChange={setModeId} disabled={starting} />
            <button
              onClick={() => startLesson(modeId)}
              disabled={starting}
              className="w-full sm:w-auto sm:min-w-72 flex items-center justify-center gap-2 py-4 px-8 rounded-2xl btn-primary text-base"
            >
              {starting ? <Loader2 className="w-5 h-5 animate-spin" /> : <Mic className="w-5 h-5" />}
              {starting ? "Ulanmoqda…" : "Darsni boshlash"}
            </button>
            <button
              onClick={() => startLesson(modeId, true)}
              disabled={starting}
              className="text-xs text-slate-500 hover:text-slate-300 -mt-1"
            >
              Oddiy rejimda boshlash (brauzer ovozi, internet sekin bo’lsa)
            </button>
            <ul className="w-full card p-4 text-xs text-slate-400 space-y-1.5">
              <li>🎧 Quloqchin bilan gapirish yaxshiroq — ovoz aks-sadosi bo’lmaydi.</li>
              <li>🗣 Anna bitta savol beradi — siz ruscha javob bering. O’zbekcha aytsangiz, ruschasini o’rgatadi.</li>
              <li>⏱ Bitta dars ko’pi bilan {Math.round(limits.max / 60)} daqiqa davom etadi.</li>
              <li>📊 Oxirida grammatika, lug’at, ravonlik va talaffuz bo’yicha natija chiqadi.</li>
            </ul>
            {mounted && <SpeakingHistory records={history} />}
          </>
        )}

        {/* ---------------- LIVE ---------------- */}
        {stage === "live" && (
          <>
            <div className="w-full flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-indigo-500/15 flex items-center justify-center shrink-0">
                <ModeIcon className="w-5 h-5 text-indigo-400" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-bold truncate">{mode.titleUz}</p>
                <p className="text-[11px] text-slate-500 truncate">
                  {mode.titleRu} · {level}
                </p>
              </div>
              <span
                className={cn(
                  "flex items-center gap-1 text-[11px] px-2 py-1 rounded-full border",
                  engineKind === "realtime"
                    ? "border-emerald-500/40 text-emerald-300 bg-emerald-500/10"
                    : "border-slate-700 text-slate-400"
                )}
                title={engineKind === "realtime" ? "OpenAI Realtime" : "Brauzer ovozi"}
              >
                {engineKind === "realtime" ? <Radio className="w-3 h-3" /> : <Wifi className="w-3 h-3" />}
                {engineKind === "realtime" ? "Real-time" : "Oddiy"}
              </span>
              <span
                className={cn(
                  "flex items-center gap-1 font-mono text-sm tabular-nums",
                  remaining < 60 ? "text-amber-400" : "text-slate-300"
                )}
                aria-label="Dars vaqti"
              >
                <Clock className="w-3.5 h-3.5" /> {clock(elapsed)}
              </span>
            </div>
            {remaining < 60 && remaining > 0 && (
              <p className="w-full text-xs text-amber-300 text-center">Dars tugashiga {Math.ceil(remaining)} soniya qoldi.</p>
            )}
            {bannerBox}
            {engine.notice && (
              <p className="w-full text-xs text-rose-300 rounded-xl bg-rose-500/10 border border-rose-500/30 px-3 py-2 text-center">
                {engine.notice}
              </p>
            )}

            <div className="flex flex-col items-center w-full">
              <TeacherAvatar
                phase={phase}
                getLevels={engine.getLevels}
                onTap={() => engine.setMuted(!engine.muted)}
              />
              <p className="text-sm font-medium text-slate-300 mt-2 h-5" aria-live="polite">
                {statusText}
              </p>
              <div className="w-full max-w-sm mt-2">
                <AudioVisualizer getLevels={engine.getLevels} active />
              </div>
            </div>

            <LiveTranscript
              turns={engine.turns}
              corrections={engine.corrections}
              className="w-full card p-3 sm:p-4 min-h-[160px] max-h-[42vh] sm:max-h-[48vh]"
            />

            <div className="sticky bottom-0 w-full pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))] bg-gradient-to-t from-slate-950 via-slate-950/95 to-transparent">
              {showKeyboard && (
                <div className="flex items-center gap-2 w-full mb-3">
                  <input
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && sendTyped()}
                    placeholder="Ruscha yozing…"
                    maxLength={1000}
                    className="flex-1 min-w-0 bg-slate-800 rounded-xl px-3 py-3 text-base sm:text-sm outline-none focus:ring-2 focus:ring-indigo-500"
                    autoFocus
                    lang="ru"
                  />
                  <button onClick={sendTyped} className="p-3 rounded-xl btn-primary" aria-label="Yuborish">
                    <Send className="w-4 h-4" />
                  </button>
                </div>
              )}
              <div className="flex items-center justify-between gap-4">
                <button
                  onClick={() => setShowKeyboard((v) => !v)}
                  className={cn(
                    "w-14 h-14 rounded-full flex flex-col items-center justify-center border text-[10px] gap-0.5",
                    showKeyboard ? "border-indigo-500/60 text-indigo-300 bg-indigo-500/10" : "border-slate-700 text-slate-400"
                  )}
                  aria-label="Matn bilan yozish"
                >
                  <Keyboard className="w-5 h-5" />
                  Yozish
                </button>
                <MicButton
                  muted={engine.muted}
                  listening={engine.userSpeaking}
                  getLevels={engine.getLevels}
                  onClick={() => engine.setMuted(!engine.muted)}
                />
                <button
                  onClick={finish}
                  className="w-14 h-14 rounded-full flex flex-col items-center justify-center bg-rose-500/15 border border-rose-500/50 text-rose-300 text-[10px] gap-0.5"
                  aria-label="Darsni tugatish"
                >
                  <PhoneOff className="w-5 h-5" />
                  Tugatish
                </button>
              </div>
            </div>
          </>
        )}

        {/* ---------------- EVALUATING ---------------- */}
        {stage === "evaluating" && (
          <div className="flex-1 flex flex-col items-center justify-center gap-3 py-24 text-center">
            {bannerBox}
            <Loader2 className="w-8 h-8 animate-spin text-indigo-400" />
            <p className="text-sm text-slate-300">Suhbatingiz tahlil qilinmoqda…</p>
            <p className="text-xs text-slate-500">Grammatika, lug’at, ravonlik va talaffuz hisoblanyapti.</p>
          </div>
        )}

        {/* ---------------- RESULTS ---------------- */}
        {stage === "results" && (
          <>
            {result ? (
              <SessionResults
                result={result}
                onRestart={() => startLesson(modeId)}
                onStartMode={(id) => startLesson(id)}
                onChooseAnother={() => {
                  setStage("select");
                  setBanner(null);
                }}
              />
            ) : (
              <div className="w-full card p-5 text-center space-y-3">
                <p className="text-sm text-rose-300">{evalError ?? "Baholab bo'lmadi."}</p>
                <div className="flex flex-col sm:flex-row gap-2 justify-center">
                  <button
                    onClick={() => snapshot.current && evaluate(snapshot.current)}
                    className="py-3 px-5 rounded-xl btn-primary text-sm"
                  >
                    Qayta baholash
                  </button>
                  <button onClick={() => setStage("select")} className="py-3 px-5 rounded-xl btn-ghost text-sm">
                    Orqaga
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
}
