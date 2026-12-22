import { completeWithLLM, hasLLMKey, parseJSONObject } from "@/server/ai/provider";
import { VOCAB_WORDS } from "@/shared/lessons/vocab-data";
import { BEGINNER_PATH, SPEAKING_MODE_IDS, getSpeakingMode, type SpeakingModeId } from "@/shared/speaking/modes";
import { CorrectionSchema, isRussian, type Correction, type EvaluationRequest, type SpeakingEvaluation } from "@/shared/speaking/types";

// End-of-lesson evaluation. Every number comes from what actually happened
// in the lesson — never from a random generator:
//  - fluency and pronunciation are measured from the audio (speech timing
//    from the voice-activity detector; recognizer confidence computed from
//    the audio) and are never guessed from text;
//  - grammar and vocabulary come from the transcript: the LLM grades the
//    learner's sentences when a key is configured, otherwise they are
//    computed from the teacher's corrections and the words used.
// A score that cannot be measured is null and the UI says why.

type Turn = EvaluationRequest["turns"][number];

const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(n)));
const FILLERS = new Set(["ну", "э", "эм", "ээ", "ммм", "мм", "типа", "короче", "вот"]);

function wordsOf(text: string) {
  return (text.toLowerCase().match(/[а-яё]+(?:-[а-яё]+)?/gi) ?? []).filter((w) => !FILLERS.has(w));
}

function measure(req: EvaluationRequest) {
  const student = req.turns.filter((t) => t.role === "user" && t.text.trim());
  const russian = student.filter((t) => isRussian(t.text));
  const words = russian.flatMap((t) => wordsOf(t.text));
  const stems = new Set(words.map((w) => w.slice(0, 5)));
  const uniqueWords = new Set(words).size;
  const avgWords = russian.length ? words.length / russian.length : 0;

  // Fluency: only spoken Russian turns with a measured speech duration.
  const timed = russian.filter((t) => !t.typed && typeof t.speechMs === "number" && t.speechMs > 300);
  const timedWords = timed.reduce((s, t) => s + wordsOf(t.text).length, 0);
  const timedMs = timed.reduce((s, t) => s + (t.speechMs ?? 0), 0);
  const wpm = timedMs > 0 ? Math.round(timedWords / (timedMs / 60000)) : null;
  const speakingSeconds = Math.round(
    student.filter((t) => !t.typed).reduce((s, t) => s + (t.speechMs ?? 0), 0) / 1000
  );

  // Pronunciation: recognizer confidence of spoken Russian turns (audio-based).
  const confs = russian
    .filter((t) => !t.typed && typeof t.confidence === "number")
    .map((t) => t.confidence as number);
  const avgConf = confs.length ? confs.reduce((a, b) => a + b, 0) / confs.length : null;
  const unclearWords = [...new Set(russian.flatMap((t) => (t.typed ? [] : t.unclearWords ?? [])))].slice(0, 12);

  return { student, russian, words, stems, uniqueWords, avgWords, timed, wpm, speakingSeconds, avgConf, confs, unclearWords };
}

function fluencyScore(m: ReturnType<typeof measure>, level: string) {
  if (m.wpm === null || !m.timed.length) return null;
  // A comfortable beginner pace is ~70–90 words per minute of speech.
  const target = level === "A1" ? 75 : level === "A2" ? 90 : 110;
  const rate = Math.min(1, m.wpm / target);
  const length = Math.min(1, m.avgWords / (level === "A1" ? 5 : 8));
  return clamp((rate * 0.6 + length * 0.4) * 100);
}

function pronunciationScore(avgConf: number | null) {
  if (avgConf === null) return null;
  // ≈0.55 average confidence: hard to understand; ≈0.95: very clear.
  return clamp(Math.max(10, Math.min(98, ((avgConf - 0.55) / 0.4) * 100)));
}

function heuristicGrammar(m: ReturnType<typeof measure>, corrections: Correction[]) {
  if (!m.russian.length) return null;
  const errors = corrections.filter((c) => c.category !== "uzbek_to_russian").length;
  return clamp((1 - Math.min(errors, m.russian.length) / m.russian.length) * 100);
}

function heuristicVocabulary(m: ReturnType<typeof measure>) {
  if (!m.russian.length) return null;
  return clamp(Math.min(1, m.stems.size / 40) * 60 + Math.min(1, m.avgWords / 7) * 40);
}

// Homonyms whose course translation is usually not the meaning used in
// conversation («у тебя есть» = "bor", not "yemoq").
const AMBIGUOUS = new Set(["есть", "мир", "ключ", "лук", "коса"]);

/** Words the teacher used in this lesson that are in the course vocabulary. */
function vocabularyFromLesson(req: EvaluationRequest, studentWords: string[]) {
  const said = new Set(studentWords.map((w) => w.slice(0, 5)));
  const teacherWords = new Set(
    req.turns.filter((t) => t.role === "assistant").flatMap((t) => wordsOf(t.text))
  );
  const out: { ru: string; uz: string }[] = [];
  for (const v of VOCAB_WORDS) {
    const w = v.word.toLowerCase();
    if (w.includes(" ") || AMBIGUOUS.has(w) || said.has(w.slice(0, 5))) continue;
    // Same word, or another case ending of it (паспорт → паспорта), but not
    // a different word sharing the beginning (правило ≠ правильно).
    const stem = w.length >= 5 ? w.slice(0, -1) : w;
    const matches = (t: string) => t === w || (w.length >= 5 && t.startsWith(stem) && Math.abs(t.length - w.length) <= 1);
    if ([...teacherWords].some(matches)) {
      out.push({ ru: v.word, uz: v.translation });
      if (out.length >= 8) break;
    }
  }
  return out;
}

function recommendNext(mode: SpeakingModeId, grammar: number | null, fluency: number | null) {
  if (grammar !== null && grammar < 60 && mode !== "grammar")
    return { modeId: "grammar" as SpeakingModeId, reasonUz: "Grammatik xatolar ko'p bo'ldi — grammatik suhbatda mustahkamlab olamiz." };
  if (fluency !== null && fluency < 45)
    return { modeId: mode, reasonUz: "Shu mavzuni yana bir marta takrorlang — gapirish ravonroq bo'ladi." };
  const i = BEGINNER_PATH.indexOf(mode);
  const next = BEGINNER_PATH[(i + 1) % BEGINNER_PATH.length];
  return { modeId: next, reasonUz: `Yaxshi! Endi keyingi mavzu: «${getSpeakingMode(next).titleUz}».` };
}

function dedupeCorrections(list: Correction[]) {
  const seen = new Set<string>();
  return list.filter((c) => {
    const k = c.original.toLowerCase().replace(/[^\p{L}\s]/gu, "").trim();
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

async function llmReview(req: EvaluationRequest) {
  const transcript = req.turns
    .filter((t) => t.text.trim())
    .map((t) => `${t.role === "user" ? (t.typed ? "Ученик (написал)" : "Ученик") : "Учитель"}: ${t.text}`)
    .join("\n")
    .slice(-12000);
  const mode = getSpeakingMode(req.mode);
  const raw = await completeWithLLM({
    system:
      "You are an experienced examiner of Russian as a foreign language for Uzbek-speaking learners. " +
      "You receive the transcript of a speaking lesson (from speech recognition: no punctuation, possible recognition noise — do not penalise punctuation or capitalisation). " +
      "Grade ONLY the student's lines. Do NOT grade pronunciation or fluency (they are measured from audio elsewhere). " +
      'Return ONLY JSON: {"grammar": 0-100, "vocabulary": 0-100, "corrections": [{"original": "", "corrected": "", "explanation_uz": "", "example_ru": "", "example_uz": "", "category": "grammar|vocabulary|word_order|uzbek_to_russian"}], ' +
      '"new_vocabulary": [{"ru": "", "uz": ""}], "summary_uz": "", "strengths_uz": [""], "improvements_uz": [""], "next_mode": "' +
      SPEAKING_MODE_IDS.join("|") +
      '", "next_reason_uz": ""}. ' +
      "grammar = share of the student's Russian sentences without grammar mistakes, adjusted for their complexity. " +
      "vocabulary = range and correct use of words for the student's level. " +
      "corrections: up to 8 real mistakes from the student's lines with the corrected sentence and a short Uzbek explanation. " +
      "new_vocabulary: 5–8 useful words or phrases from this lesson the student should learn, with Uzbek translation. " +
      "All *_uz texts are in Uzbek (Latin script), short and encouraging. If the student said almost nothing in Russian, say so honestly.",
    messages: [
      {
        role: "user",
        content: `Тема урока: ${mode.titleRu}. Уровень: ${req.level}.\n\nРасшифровка:\n${transcript}`,
      },
    ],
    maxTokens: 1600,
    json: true,
    timeoutMs: 30_000,
  });
  return parseJSONObject(raw);
}

export async function evaluateSpeakingSession(req: EvaluationRequest): Promise<SpeakingEvaluation> {
  const m = measure(req);
  const sessionCorrections = req.corrections;
  const fluency = fluencyScore(m, req.level);
  const pronunciation = pronunciationScore(m.avgConf);

  const stats = {
    studentTurns: m.student.length,
    russianTurns: m.russian.length,
    words: m.words.length,
    uniqueWords: m.uniqueWords,
    wpm: m.wpm,
    speakingSeconds: m.speakingSeconds,
    durationSec: Math.round(req.durationSec),
  };

  const pronunciationNote =
    pronunciation !== null
      ? `Talaffuz ovozingiz yozuvidan o'lchandi: nutqni aniqlash modeli so'zlaringizni qanchalik ishonch bilan tanigani (${m.confs.length} ta gap bo'yicha).`
      : req.engine === "browser"
      ? "Bu brauzer ovoz bo'yicha ishonch ma'lumotini bermadi, shuning uchun talaffuz baholanmadi. Real-time rejim yoki Chrome brauzerida aniqroq bo'ladi."
      : "Talaffuzni baholash uchun ruscha gapirilgan javoblar yetarli bo'lmadi.";

  if (!m.russian.length) {
    return {
      scores: { grammar: null, vocabulary: null, fluency: null, pronunciation: null },
      overall: null,
      pronunciationNote,
      unclearWords: [],
      corrections: sessionCorrections,
      newVocabulary: vocabularyFromLesson(req, []),
      summaryUz:
        m.student.length
          ? "Bu darsda ruscha javoblar bo'lmadi, shuning uchun baho qo'yilmadi. Keyingi safar qisqa bo'lsa ham ruscha javob berishga harakat qiling."
          : "Darsda javoblaringiz eshitilmadi, shuning uchun baho qo'yilmadi. Mikrofonni tekshirib, qayta urinib ko'ring.",
      strengthsUz: [],
      improvementsUz: ["Har bir savolga ruscha, hech bo'lmasa 2–3 so'z bilan javob bering."],
      nextLesson: { modeId: req.mode, reasonUz: "Shu darsni qaytadan boshlang." },
      stats,
      source: "heuristic",
      insufficient: true,
    };
  }

  const review = hasLLMKey() ? await llmReview(req) : null;
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? clamp(v) : null);
  const llmCorrections: Correction[] = Array.isArray(review?.corrections)
    ? review.corrections.flatMap((c: unknown) => {
        const p = CorrectionSchema.safeParse(c);
        return p.success ? [p.data] : [];
      })
    : [];

  const grammar = num(review?.grammar) ?? heuristicGrammar(m, sessionCorrections);
  const vocabulary = num(review?.vocabulary) ?? heuristicVocabulary(m);
  const scores = { grammar, vocabulary, fluency, pronunciation };
  const present = Object.values(scores).filter((v): v is number => v !== null);
  const overall = present.length ? clamp(present.reduce((a, b) => a + b, 0) / present.length) : null;

  const strings = (v: unknown) =>
    Array.isArray(v) ? v.filter((s): s is string => typeof s === "string" && !!s.trim()).slice(0, 5) : [];

  // Rule-based summary, used as-is without an LLM and to complete its answer.
  const strengths: string[] = [];
  const improvements: string[] = [];
  if (m.russian.length >= 5) strengths.push(`Darsda ${m.russian.length} marta ruscha javob berdingiz.`);
  if (m.avgWords >= 5) strengths.push("Javoblaringiz to'liq gaplardan iborat bo'ldi.");
  if (pronunciation !== null && pronunciation >= 75) strengths.push("Talaffuzingiz aniq — so'zlaringiz yaxshi tanildi.");
  if (grammar !== null && grammar >= 80) strengths.push("Grammatik xatolar kam bo'ldi.");
  if (m.avgWords < 3) improvements.push("Bir so'z bilan emas, to'liq gap bilan javob bering: «Меня зовут…», «Я живу в…».");
  if (m.unclearWords.length) improvements.push(`Bu so'zlarni sekinroq va aniqroq ayting: ${m.unclearWords.slice(0, 5).join(", ")}.`);
  if (fluency !== null && fluency < 50) improvements.push("Uzoq pauzalarsiz gapirishga harakat qiling — xato qilishdan qo'rqmang.");
  if (grammar !== null && grammar < 70) improvements.push("Tuzatilgan gaplarni ovoz chiqarib 2–3 marta takrorlang.");
  const fallbackNext = recommendNext(req.mode, grammar, fluency);
  const llmNext = SPEAKING_MODE_IDS.find((id) => id === review?.next_mode);

  const newVocabulary = Array.isArray(review?.new_vocabulary)
    ? review.new_vocabulary
        .filter((v: any) => typeof v?.ru === "string" && typeof v?.uz === "string" && v.ru.trim())
        .slice(0, 8)
        .map((v: any) => ({ ru: v.ru.trim().slice(0, 80), uz: v.uz.trim().slice(0, 120) }))
    : vocabularyFromLesson(req, m.words);

  return {
    scores,
    overall,
    pronunciationNote,
    unclearWords: m.unclearWords,
    corrections: dedupeCorrections([...sessionCorrections, ...llmCorrections]).slice(0, 15),
    newVocabulary,
    summaryUz:
      (typeof review?.summary_uz === "string" && review.summary_uz.trim()) ||
      (overall !== null && overall >= 75
        ? "Ajoyib dars! Ruscha ishonch bilan gapiryapsiz."
        : overall !== null && overall >= 50
        ? "Yaxshi dars. Tuzatishlarni takrorlasangiz, natija tez o'sadi."
        : "Boshlanish qilindi. Har kuni qisqa bo'lsa ham ruscha gapirib turing."),
    strengthsUz: strings(review?.strengths_uz).length ? strings(review?.strengths_uz) : strengths,
    improvementsUz: strings(review?.improvements_uz).length
      ? [...strings(review?.improvements_uz), ...improvements.filter((s) => s.startsWith("Bu so'zlarni"))].slice(0, 5)
      : improvements,
    nextLesson:
      llmNext && typeof review?.next_reason_uz === "string"
        ? { modeId: llmNext, reasonUz: review.next_reason_uz.slice(0, 300) }
        : fallbackNext,
    stats,
    source: review ? "ai" : "heuristic",
  };
}
