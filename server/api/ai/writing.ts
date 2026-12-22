import { NextResponse } from "next/server";
import { z } from "zod";
import { completeWithLLM, parseJSONObject } from "@/server/ai/provider";
import { clientIp, rateLimit } from "@/server/speaking/guard";

// Writing trainer check.
//  - With an LLM key (Anthropic or OpenAI): a real review of the text.
//  - Without one: pattern checks for common A2 mistakes, and scores computed
//    from the text itself (mistakes per sentence, word variety) — never random.

const CHECKS: { test: RegExp; fix: (m: string) => string; before: string; after: string; note: string }[] = [
  {
    test: /я\s+вчера\s+ходил/i,
    fix: (m) => (m[0] === "Я" ? "Вчера я ходил" : "вчера я ходил"),
    before: "я вчера ходил",
    after: "вчера я ходил",
    note: "Обстоятельство времени («вчера») лучше поставить в начало предложения.",
  },
  {
    test: /нравится(\s+[^.!?]*?)\s+очень(?![а-яё])/i,
    fix: (m) => m.replace(/нравится(\s+[^.!?]*?)\s+очень/i, "очень нравится$1"),
    before: "нравится ... очень",
    after: "очень нравится",
    note: "Наречие степени «очень» обычно ставится перед глаголом.",
  },
  {
    test: /(?<![а-яё])хочу идти(?![а-яё])/i,
    fix: (m) => m.replace(/идти/i, "пойти"),
    before: "хочу идти",
    after: "хочу пойти",
    note: "Для одного конкретного действия в будущем используется совершенный вид — «пойти».",
  },
  {
    test: /(?<![а-яё])кушать(?![а-яё])/i,
    fix: (m) => (m[0] === "К" ? "Есть" : "есть"),
    before: "кушать",
    after: "есть",
    note: "В нейтральной речи чаще используется «есть», а не «кушать».",
  },
];

const RequestSchema = z.object({ text: z.string().max(4000) });

const ReviewSchema = z.object({
  corrected: z.string(),
  issues: z.array(z.object({ before: z.string(), after: z.string(), note: z.string() })).max(10),
  feedback: z.string(),
  scores: z.object({
    grammar: z.number().min(0).max(100),
    vocabulary: z.number().min(0).max(100),
    naturalness: z.number().min(0).max(100),
  }),
});

const clamp = (n: number, lo: number, hi: number) => Math.round(Math.min(hi, Math.max(lo, n)));

function heuristicReview(text: string, words: string[]) {
  let corrected = text;
  const issues: { before: string; after: string; note: string }[] = [];
  for (const check of CHECKS) {
    if (check.test.test(corrected)) {
      issues.push({ before: check.before, after: check.after, note: check.note });
      corrected = corrected.replace(check.test, check.fix);
    }
  }

  const sentences = Math.max(1, text.split(/[.!?…]+/).filter((s) => s.trim()).length);
  const unique = new Set(words).size;
  const variety = unique / words.length;
  const lengthFactor = Math.min(words.length, 60) / 60;
  const avgSentence = words.length / sentences;

  const scores = {
    grammar: clamp(95 - (60 * issues.length) / sentences, 30, 95),
    vocabulary: clamp(45 + 35 * variety + 15 * lengthFactor, 30, 95),
    naturalness: clamp(92 - issues.length * 12 - (avgSentence < 3 ? 10 : 0), 30, 95),
  };

  const feedback =
    (issues.length
      ? "Хорошая попытка! Вот несколько правок, которые сделают текст более естественным."
      : "Типичных ошибок не найдено — хорошая работа!") +
    " (Базовая проверка без AI: оценки посчитаны по самому тексту — ошибкам на предложение и разнообразию слов.)";

  return { corrected, issues, feedback, scores, source: "basic" as const };
}

async function llmReview(text: string) {
  const raw = await completeWithLLM({
    system:
      "Ты опытный преподаватель русского языка для иностранцев (уровень A1–B1). Проверь текст ученика. " +
      'Верни ТОЛЬКО JSON: {"corrected": "весь исправленный текст", "issues": [{"before": "фрагмент с ошибкой", "after": "исправление", "note": "короткое объяснение по-русски"}], ' +
      '"feedback": "1–2 ободряющих предложения по-русски", "scores": {"grammar": 0-100, "vocabulary": 0-100, "naturalness": 0-100}}. ' +
      "issues — до 8 реальных ошибок. Не придумывай ошибок, если их нет. grammar — доля предложений без грамматических ошибок; " +
      "vocabulary — разнообразие и точность слов; naturalness — насколько текст звучит естественно для носителя.",
    messages: [{ role: "user", content: text }],
    maxTokens: 1200,
    json: true,
    timeoutMs: 25_000,
  });
  const parsed = ReviewSchema.safeParse(parseJSONObject(raw));
  if (!parsed.success) return null;
  const r = parsed.data;
  return {
    ...r,
    scores: {
      grammar: Math.round(r.scores.grammar),
      vocabulary: Math.round(r.scores.vocabulary),
      naturalness: Math.round(r.scores.naturalness),
    },
    source: "ai" as const,
  };
}

export async function POST(req: Request) {
  const parsed = RequestSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ message: "Неверный запрос." }, { status: 400 });
  }
  const text = parsed.data.text.trim();
  const words = (text.toLowerCase().match(/[а-яё]+/g) ?? []);
  if (words.length < 3) {
    return NextResponse.json(
      { message: "Текст слишком короткий — напиши по-русски хотя бы одно-два предложения." },
      { status: 400 }
    );
  }

  const limit = rateLimit(`writing:${clientIp(req)}`, 30, 3600_000);
  if (!limit.ok) {
    return NextResponse.json(
      { message: `Слишком много проверок. Попробуй через ${Math.ceil(limit.retryAfterSec / 60)} мин.` },
      { status: 429 }
    );
  }

  const review = (await llmReview(text).catch(() => null)) ?? heuristicReview(text, words);
  return NextResponse.json(review);
}
