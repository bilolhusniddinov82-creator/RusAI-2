"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useSpeechRecognition } from "@/client/lib/speech/stt";
import { useMicLevel } from "@/client/lib/speech/mic-level";
import { primeSpeech, speak, stopSpeaking } from "@/client/lib/speech/tts";
import {
  DEFAULT_IDLE_SECONDS,
  DEFAULT_MAX_LESSON_SECONDS,
  micAvailable,
  newId,
  type EngineStatus,
  type StartOptions,
  type StartResult,
  type TeacherEngine,
} from "@/client/speaking/engine";
import { getSpeakingMode, type SpeakingModeId } from "@/shared/speaking/modes";
import { CorrectionSchema, type SessionCorrection, type Turn } from "@/shared/speaking/types";

// Fallback teacher: the browser's own speech recognition and speech
// synthesis (existing lib/speech helpers) + the teacher over text
// (/api/ai/chat with `speakingMode`). Used when the OpenAI Realtime voice
// session is unavailable; turn-based instead of real-time, but the same
// lesson, rules and evaluation.

export function useBrowserTeacher(): TeacherEngine {
  const stt = useSpeechRecognition({ lang: "ru-RU" });
  const micLevel = useMicLevel(stt.listening);

  const [status, setStatus] = useState<EngineStatus>("idle");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [corrections, setCorrections] = useState<SessionCorrection[]>([]);
  const [aiSpeaking, setAiSpeaking] = useState(false);
  const [thinking, setThinking] = useState(false);
  const [muted, setMutedState] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const live = useRef(false);
  const mutedRef = useRef(false);
  const turnsRef = useRef<Turn[]>([]);
  const lesson = useRef<{ mode: SpeakingModeId; level: string }>({ mode: "free", level: "A1" });
  const listenStart = useRef(0);
  const firstHeard = useRef(0);
  const lastSent = useRef("");
  const levels = useRef({ mic: 0, ai: 0 });
  const aiSpeakingRef = useRef(false);
  /** We closed the mic ourselves (typed answer) — not silence. */
  const selfStopped = useRef(false);

  levels.current.mic = stt.listening ? micLevel : 0;

  const setTurnsBoth = useCallback((fn: (prev: Turn[]) => Turn[]) => {
    turnsRef.current = fn(turnsRef.current);
    setTurns(turnsRef.current);
  }, []);

  const openMic = useCallback(() => {
    if (!live.current || mutedRef.current || !stt.supported) return;
    listenStart.current = Date.now();
    firstHeard.current = 0;
    stt.start();
  }, [stt]);

  const say = useCallback(
    async (text: string) => {
      aiSpeakingRef.current = true;
      setAiSpeaking(true);
      // Synthetic level for the visualizer: the browser gives no TTS audio stream.
      const t0 = performance.now();
      const id = setInterval(() => {
        const t = (performance.now() - t0) / 1000;
        levels.current.ai = 0.35 + 0.25 * Math.sin(t * 9) + 0.15 * Math.sin(t * 23);
      }, 60);
      // Speak the Russian part; the Uzbek gloss after « — » is on screen.
      const spoken = text.split(/\s[—–]\s(?=[A-Za-zʻ'’]+)/)[0];
      await speak(spoken);
      clearInterval(id);
      levels.current.ai = 0;
      aiSpeakingRef.current = false;
      setAiSpeaking(false);
    },
    []
  );

  const teacherTurn = useCallback(
    async (userTurn: Turn) => {
      const history = [...turnsRef.current, userTurn];
      setTurnsBoth(() => history);
      setThinking(true);
      setNotice(null);
      try {
        const res = await fetch("/api/ai/chat", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            speakingMode: lesson.current.mode,
            level: lesson.current.level,
            messages: history
              .filter((t) => t.text.trim())
              .map((t) => ({ role: t.role, content: t.text.slice(0, 1000) })),
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          setNotice(data?.message ?? "Javob olinmadi. Qayta urinib ko'ring.");
          return;
        }
        if (!live.current) return;
        const correction = data?.correction ? CorrectionSchema.safeParse(data.correction) : null;
        if (correction?.success) {
          setCorrections((prev) => [...prev, { ...correction.data, id: newId(), turnId: userTurn.id }]);
        }
        const reply = typeof data?.reply === "string" && data.reply.trim() ? data.reply.trim() : null;
        if (!reply) {
          setNotice("Javob olinmadi. Qayta urinib ko'ring.");
          return;
        }
        setTurnsBoth((prev) => [...prev, { id: newId(), role: "assistant", text: reply, at: Date.now() }]);
        setThinking(false);
        await say(reply);
      } catch {
        setNotice("Internet aloqasi yo'q yoki server javob bermadi. Qayta urinib ko'ring.");
      } finally {
        setThinking(false);
      }
      openMic();
    },
    [openMic, say, setTurnsBoth]
  );

  // First recognised words of an answer — the start of the measured speech.
  useEffect(() => {
    if (stt.listening && !firstHeard.current && stt.lastHeardAt > listenStart.current + 50) {
      firstHeard.current = stt.lastHeardAt;
    }
  }, [stt.listening, stt.lastHeardAt]);

  // A finished spoken answer → teacher's turn.
  useEffect(() => {
    if (stt.listening || !stt.transcript || stt.transcript === lastSent.current || !live.current) return;
    lastSent.current = stt.transcript;
    // The first result arrives ~0.4 s after speech begins.
    const speechMs = firstHeard.current ? Math.max(300, stt.lastHeardAt - firstHeard.current + 400) : null;
    teacherTurn({
      id: newId(),
      role: "user",
      text: stt.transcript,
      speechMs,
      confidence: stt.confidence,
      at: Date.now(),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stt.listening, stt.transcript]);

  // Mic closed with nothing heard (silence / no-speech): wait for a tap.
  useEffect(() => {
    if (stt.listening) return;
    if (selfStopped.current) {
      selfStopped.current = false;
      return;
    }
    if (live.current && !stt.transcript && !thinking && !aiSpeakingRef.current) {
      mutedRef.current = true;
      setMutedState(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stt.listening]);

  useEffect(() => {
    if (stt.error) setNotice(stt.error);
  }, [stt.error]);

  const start = useCallback(
    async ({ mode, level, resume }: StartOptions): Promise<StartResult> => {
      primeSpeech();
      lesson.current = { mode, level };
      live.current = true;
      mutedRef.current = false;
      lastSent.current = "";
      setMutedState(false);
      setNotice(stt.supported ? null : "Bu brauzer ovozni tanimaydi — javoblarni pastdagi maydonga yozing (Chrome yoki Edge tavsiya etiladi).");
      setCorrections(resume?.corrections ?? []);
      setStatus("live");

      const mic = micAvailable();
      if (!mic.ok && stt.supported) setNotice(mic.message);

      if (resume?.turns.length) {
        setTurnsBoth(() => resume.turns.filter((t) => t.text.trim()).map((t) => ({ ...t, partial: false })));
        openMic();
      } else {
        const m = getSpeakingMode(mode);
        const opening = `${m.openingRu} — ${m.openingUz}`;
        setTurnsBoth(() => [{ id: newId(), role: "assistant", text: opening, at: Date.now() }]);
        say(opening).then(openMic);
      }
      return { ok: true, maxLessonSeconds: DEFAULT_MAX_LESSON_SECONDS, idleSeconds: DEFAULT_IDLE_SECONDS };
    },
    [openMic, say, setTurnsBoth, stt.supported]
  );

  const end = useCallback(() => {
    live.current = false;
    stt.stop();
    stopSpeaking();
    aiSpeakingRef.current = false;
    setAiSpeaking(false);
    setThinking(false);
    setStatus((s) => (s === "idle" ? s : "ended"));
  }, [stt]);

  useEffect(
    () => () => {
      live.current = false;
      stopSpeaking();
    },
    []
  );

  const setMuted = useCallback(
    (m: boolean) => {
      mutedRef.current = m;
      setMutedState(m);
      if (m) {
        stt.stop();
      } else {
        // Tapping the mic while the teacher talks interrupts them.
        stopSpeaking();
        openMic();
      }
    },
    [openMic, stt]
  );

  const sendText = useCallback(
    (text: string) => {
      const clean = text.trim().slice(0, 1000);
      if (!clean || !live.current) return;
      if (stt.listening) selfStopped.current = true;
      stt.stop();
      stopSpeaking();
      lastSent.current = stt.transcript;
      teacherTurn({ id: newId(), role: "user", text: clean, typed: true, at: Date.now() });
    },
    [stt, teacherTurn]
  );

  const getLevels = useCallback(() => levels.current, []);

  return {
    kind: "browser",
    status,
    turns,
    corrections,
    userSpeaking: stt.listening,
    aiSpeaking,
    thinking,
    muted: muted || !stt.supported,
    notice,
    failure: null,
    start,
    end,
    setMuted,
    sendText,
    getLevels,
  };
}
