import { z } from "zod";
import { SPEAKING_MODE_IDS } from "@/shared/speaking/modes";

// Shared data shapes of a speaking lesson. The zod schemas validate both
// what the AI returns (tool calls, JSON replies) and what the browser posts
// to our API routes, so nothing unchecked reaches the UI or the LLM.

export const LEVELS = ["A1", "A2", "B1", "B2", "C1", "C2"] as const;
export const LevelSchema = z.enum(LEVELS);
export const ModeSchema = z.enum(SPEAKING_MODE_IDS);

export const CORRECTION_CATEGORIES = ["grammar", "vocabulary", "word_order", "uzbek_to_russian"] as const;

export const CorrectionSchema = z.object({
  original: z.string().trim().min(1).max(400),
  corrected: z.string().trim().min(1).max(400),
  explanation_uz: z.string().trim().min(1).max(600),
  example_ru: z.string().trim().max(300).optional().default(""),
  example_uz: z.string().trim().max(300).optional().default(""),
  category: z.enum(CORRECTION_CATEGORIES).optional().default("grammar"),
});
export type Correction = z.infer<typeof CorrectionSchema>;

export interface SessionCorrection extends Correction {
  id: string;
  /** Id of the learner turn this correction belongs to (if known). */
  turnId: string | null;
}

export type Engine = "realtime" | "browser";

export interface Turn {
  id: string;
  role: "user" | "assistant";
  text: string;
  /** Still being transcribed / spoken. */
  partial?: boolean;
  /** Typed instead of spoken — excluded from audio-based scores. */
  typed?: boolean;
  /** Milliseconds of actual speech in this turn (from the voice activity detector). */
  speechMs?: number | null;
  /** 0..1 confidence of the speech recognizer, computed from the audio. */
  confidence?: number | null;
  /** Words the recognizer was unsure about — likely pronunciation problems. */
  unclearWords?: string[];
  at: number;
}

/** What the browser sends to /api/ai/feedback at the end of a lesson. */
export const EvaluationRequestSchema = z.object({
  kind: z.literal("speaking-session"),
  mode: ModeSchema,
  level: LevelSchema,
  engine: z.enum(["realtime", "browser"]),
  durationSec: z.number().min(0).max(4 * 60 * 60),
  turns: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        text: z.string().max(2000),
        typed: z.boolean().optional(),
        speechMs: z.number().min(0).max(10 * 60 * 1000).nullable().optional(),
        confidence: z.number().min(0).max(1).nullable().optional(),
        unclearWords: z.array(z.string().max(60)).max(30).optional(),
      })
    )
    .max(200),
  corrections: z.array(CorrectionSchema).max(100),
});
export type EvaluationRequest = z.infer<typeof EvaluationRequestSchema>;

export interface ScoreSet {
  grammar: number | null;
  vocabulary: number | null;
  fluency: number | null;
  pronunciation: number | null;
}

export interface SpeakingEvaluation {
  scores: ScoreSet;
  overall: number | null;
  /** How pronunciation was measured, or why it could not be. */
  pronunciationNote: string;
  unclearWords: string[];
  corrections: Correction[];
  newVocabulary: { ru: string; uz: string }[];
  summaryUz: string;
  strengthsUz: string[];
  improvementsUz: string[];
  nextLesson: { modeId: (typeof SPEAKING_MODE_IDS)[number]; reasonUz: string };
  stats: {
    studentTurns: number;
    russianTurns: number;
    words: number;
    uniqueWords: number;
    wpm: number | null;
    speakingSeconds: number;
    durationSec: number;
  };
  source: "ai" | "heuristic";
  /** Set when there was not enough speech to grade. */
  insufficient?: boolean;
}

/** Share of letters that are Cyrillic — tells Russian answers from Uzbek (Latin) ones. */
export function cyrillicRatio(text: string) {
  const letters = text.match(/\p{L}/gu) ?? [];
  if (!letters.length) return 0;
  return letters.filter((l) => /[а-яё]/i.test(l)).length / letters.length;
}

export function isRussian(text: string) {
  // Uzbek written in Cyrillic uses ў, қ, ғ, ҳ — Russian never does.
  if (/[ўқғҳ]/i.test(text)) return false;
  return cyrillicRatio(text) >= 0.6;
}
