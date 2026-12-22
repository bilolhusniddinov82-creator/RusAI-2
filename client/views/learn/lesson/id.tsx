"use client";

import { useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { Mic, Check, X, ArrowRight, Volume2 } from "lucide-react";
import { Sidebar } from "@/client/components/dashboard/sidebar";
import { AITutorPanel } from "@/client/components/ai/ai-tutor-panel";
import { getLessonById, getNextLessonId } from "@/shared/lessons/data";
import { useLearningStore } from "@/client/store/learning-store";
import { useUserStore } from "@/client/store/user-store";
import { speak } from "@/client/lib/speech/tts";
import { useSpeechRecognition } from "@/client/lib/speech/stt";

interface LessonScores {
  pronunciation: number | null;
  grammar: number | null;
  vocabulary: number | null;
  fluency: number | null;
  feedback?: string;
  pronunciationNote?: string;
  corrections?: { original: string; corrected: string; explanation_uz: string }[];
}

const SCORE_LABELS: [keyof Pick<LessonScores, "pronunciation" | "grammar" | "vocabulary" | "fluency">, string][] = [
  ["grammar", "Грамматика"],
  ["vocabulary", "Словарь"],
  ["fluency", "Беглость"],
  ["pronunciation", "Произношение"],
];

export default function LessonPage() {
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const lesson = getLessonById(params.id);
  const nextLessonId = getNextLessonId(lesson.id);

  const [stepIndex, setStepIndex] = useState(0);
  const [exerciseAnswer, setExerciseAnswer] = useState<string | null>(null);
  const [testAnswers, setTestAnswers] = useState<(string | null)[]>(
    lesson.miniTest.map(() => null)
  );
  const [speakingDone, setSpeakingDone] = useState(false);
  const [scores, setScores] = useState<LessonScores | null>(null);
  const [speakError, setSpeakError] = useState<string | null>(null);
  const [evaluating, setEvaluating] = useState(false);
  const { listening, transcript, confidence, start, stop, supported, error: micError } = useSpeechRecognition();
  const level = useUserStore((s) => s.level);
  const recordStartRef = useRef(0);
  const pendingEvalRef = useRef(false);

  const setLessonProgress = useLearningStore((s) => s.setLessonProgress);
  const unlockAchievement = useLearningStore((s) => s.unlockAchievement);
  const addXp = useUserStore((s) => s.addXp);
  const addMinutes = useUserStore((s) => s.addMinutes);

  // Reset step state whenever the lesson itself changes (e.g. navigating
  // straight from one lesson's results screen into the next lesson).
  useEffect(() => {
    setStepIndex(0);
    setExerciseAnswer(null);
    setTestAnswers(lesson.miniTest.map(() => null));
    setSpeakingDone(false);
    setScores(null);
    setSpeakError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lesson.id]);

  const step = lesson.steps[stepIndex];
  const pct = Math.round(((stepIndex + 1) / lesson.steps.length) * 100);

  function next() {
    setLessonProgress(lesson.id, Math.min(100, pct));
    if (stepIndex + 1 < lesson.steps.length) {
      setStepIndex(stepIndex + 1);
    }
  }

  async function runSpeaking(speechMs: number) {
    const text = transcript.trim();
    if (!text) {
      setSpeakError("Gapingiz eshitilmadi. Mikrofonga yaqinroq bo‘lib, qaytadan urinib ko‘ring.");
      return;
    }
    setEvaluating(true);
    setSpeakError(null);
    try {
      const res = await fetch("/api/ai/feedback", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text, confidence, speechMs, level }),
      });
      const data = await res.json();
      if (!res.ok) {
        setSpeakError(data?.message || "Baholab bo‘lmadi. Qaytadan urinib ko‘ring.");
        return;
      }
      setScores(data);
      setSpeakingDone(true);
      unlockAchievement("first-conversation");
    } catch {
      setSpeakError("Server bilan aloqa yo‘q. Internetni tekshirib, qaytadan urinib ko‘ring.");
    } finally {
      setEvaluating(false);
    }
  }

  // The recognizer delivers its last result just after stop(), so score the
  // answer once listening has really ended, not at the click.
  useEffect(() => {
    if (listening || !pendingEvalRef.current) return;
    pendingEvalRef.current = false;
    runSpeaking(Math.max(0, Date.now() - recordStartRef.current));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listening]);

  function toggleRecording() {
    if (listening) {
      pendingEvalRef.current = true;
      stop();
    } else {
      setSpeakingDone(false);
      setScores(null);
      setSpeakError(null);
      recordStartRef.current = Date.now();
      pendingEvalRef.current = true;
      start();
    }
  }

  function finishLesson() {
    addXp(150);
    addMinutes(15);
    setLessonProgress(lesson.id, 100);
    unlockAchievement("first-lesson");
    router.push(nextLessonId ? `/learn/lesson/${nextLessonId}` : "/dashboard");
  }

  return (
    <div className="flex flex-col md:flex-row min-h-screen">
      <Sidebar />
      <main className="flex-1 min-w-0 grid lg:grid-cols-[1fr_360px]">
        <div className="px-4 py-6 sm:p-6 lg:p-8 min-w-0 animate-in">
          <div className="flex items-center justify-between mb-2">
            <h1 className="text-xl font-bold font-display">{lesson.title}</h1>
            <span className="text-xs text-slate-400 font-mono">{pct}% завершено</span>
          </div>
          <div className="h-1.5 w-full bg-slate-800 rounded-full mb-8 overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-indigo-500 to-violet-500 transition-all"
              style={{ width: `${pct}%` }}
            />
          </div>

          <div className="card p-6 min-h-[360px]">
            {step.type === "explanation" && (
              <div>
                <h2 className="font-semibold mb-3">Объяснение</h2>
                <p className="text-slate-300 leading-relaxed">{lesson.explanation}</p>
              </div>
            )}

            {step.type === "examples" && (
              <div>
                <h2 className="font-semibold mb-4">Примеры</h2>
                <div className="space-y-3">
                  {lesson.examples.map((ex) => (
                    <div key={ex.ru} className="flex items-center justify-between rounded-xl bg-slate-800/70 px-4 py-3">
                      <span>{ex.ru}</span>
                      <span className="text-xs text-slate-400">{ex.note}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {step.type === "vocabulary" && (
              <div>
                <h2 className="font-semibold mb-4">Слова</h2>
                <div className="space-y-3">
                  {lesson.vocabulary.map((v) => (
                    <div key={v.word} className="flex items-center justify-between rounded-xl bg-slate-800/70 px-4 py-3">
                      <button
                        onClick={() => speak(v.word)}
                        className="flex items-center gap-2 font-medium hover:text-indigo-300"
                      >
                        <Volume2 className="w-4 h-4 text-indigo-400" /> {v.word}
                      </button>
                      <span className="text-sm text-slate-400">{v.translation}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {step.type === "exercise" && (
              <div>
                <h2 className="font-semibold mb-4">Выберите правильный вариант</h2>
                <p className="mb-4">{lesson.exercise.prompt}</p>
                <div className="space-y-2">
                  {lesson.exercise.options.map((opt) => {
                    const isCorrect = opt === lesson.exercise.correct;
                    const selected = exerciseAnswer === opt;
                    return (
                      <button
                        key={opt}
                        onClick={() => setExerciseAnswer(opt)}
                        className={`w-full flex items-center justify-between text-left py-3 px-4 option ${
                          selected
                            ? isCorrect
                              ? "option-correct"
                              : "option-wrong"
                            : ""
                        }`}
                      >
                        {opt}
                        {selected && (isCorrect ? <Check className="w-4 h-4 text-emerald-400" /> : <X className="w-4 h-4 text-rose-400" />)}
                      </button>
                    );
                  })}
                </div>
                {exerciseAnswer && (
                  <p className="mt-4 text-sm text-slate-400 rounded-lg bg-slate-800/70 p-3">
                    💡 {lesson.exercise.explanation}
                  </p>
                )}
              </div>
            )}

            {step.type === "speaking" && (
              <div className="text-center py-6">
                <h2 className="font-semibold mb-4">Расскажи о своём обычном дне</h2>
                {!supported && (
                  <p className="text-xs text-amber-400 mb-3">
                    Голосовой ввод не поддерживается в этом браузере — попробуй Chrome или Edge.
                  </p>
                )}
                <button
                  onClick={toggleRecording}
                  className={`mx-auto w-16 h-16 rounded-full flex items-center justify-center transition-all ${
                    listening
                      ? "bg-rose-500 text-white animate-pulse"
                      : "bg-gradient-to-br from-indigo-500 to-violet-500 text-accent-fg hover:scale-105"
                  }`}
                >
                  <Mic className="w-6 h-6" />
                </button>
                <p className="text-xs mt-3 text-slate-500">
                  {listening ? "Слушаю... нажми ещё раз, чтобы закончить" : "Начать говорить"}
                </p>
                {transcript && (
                  <p className="mt-4 text-sm text-slate-300 rounded-lg bg-slate-800/70 p-3 max-w-sm mx-auto">
                    Ты сказал: «{transcript}»
                  </p>
                )}
                {evaluating && <p className="mt-4 text-sm text-slate-400">Baholanmoqda…</p>}
                {(speakError || micError) && !listening && !evaluating && (
                  <p className="mt-4 text-sm text-rose-400 max-w-sm mx-auto">{speakError || micError}</p>
                )}
                {speakingDone && scores && (
                  <div className="mt-6 space-y-3 text-left max-w-sm mx-auto">
                    {SCORE_LABELS.map(([key, label]) => {
                      const val = scores[key];
                      return (
                        <div key={key}>
                          <div className="flex justify-between text-xs mb-1">
                            <span className="text-slate-400">{label}</span>
                            <span className="font-mono">{val === null ? "—" : `${val}%`}</span>
                          </div>
                          <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                            <div
                              className="h-full bg-gradient-to-r from-indigo-500 to-violet-500 rounded-full"
                              style={{ width: `${val ?? 0}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                    {scores.pronunciation === null && scores.pronunciationNote && (
                      <p className="text-xs text-slate-500">{scores.pronunciationNote}</p>
                    )}
                    {scores.corrections?.map((c) => (
                      <div key={c.original} className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-sm">
                        <p>
                          <span className="line-through text-rose-400">{c.original}</span>
                          <span className="text-slate-500 mx-1.5">→</span>
                          <span className="font-bold text-emerald-400">{c.corrected}</span>
                        </p>
                        <p className="text-xs text-slate-400 mt-1">{c.explanation_uz}</p>
                      </div>
                    ))}
                    {scores.feedback && <p className="text-sm text-slate-300">{scores.feedback}</p>}
                  </div>
                )}
              </div>
            )}

            {step.type === "test" && (
              <div>
                <h2 className="font-semibold mb-4">Мини-тест</h2>
                <div className="space-y-6">
                  {lesson.miniTest.map((q, qi) => (
                    <div key={q.prompt}>
                      <p className="mb-2">{q.prompt}</p>
                      <div className="grid grid-cols-3 gap-2">
                        {q.options.map((opt) => {
                          const selected = testAnswers[qi] === opt;
                          const isCorrect = opt === q.correct;
                          return (
                            <button
                              key={opt}
                              onClick={() =>
                                setTestAnswers((prev) => prev.map((p, i) => (i === qi ? opt : p)))
                              }
                              className={`py-2 rounded-lg text-sm option ${
                                selected
                                  ? isCorrect
                                    ? "option-correct"
                                    : "option-wrong"
                                  : ""
                              }`}
                            >
                              {opt}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {step.type === "results" && (
              <div className="text-center py-6">
                <h2 className="text-2xl font-bold mb-2 font-display">Отличная работа!</h2>
                <p className="text-slate-400 mb-6">Ты стал ближе к следующему уровню.</p>
                <div className="text-4xl font-bold font-mono mb-8 bg-gradient-to-r from-indigo-400 to-violet-400 bg-clip-text text-transparent">
                  +150 XP
                </div>
                <button
                  onClick={finishLesson}
                  className="px-6 py-3 rounded-xl btn-primary font-medium inline-flex items-center gap-2"
                >
                  {nextLessonId ? `Следующий урок: ${getLessonById(nextLessonId).title}` : "В личный кабинет"}
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>

          {step.type !== "results" && (
            <button
              onClick={next}
              className="mt-6 px-6 py-3 rounded-xl btn-primary font-medium inline-flex items-center gap-2"
            >
              Продолжить <ArrowRight className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="p-6 hidden lg:block">
          <div className="sticky top-6 h-[calc(100vh-3rem)]">
            <AITutorPanel topic={lesson.title} />
          </div>
        </div>
      </main>
    </div>
  );
}
