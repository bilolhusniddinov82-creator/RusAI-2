import { create } from "zustand";
import { persist } from "zustand/middleware";

export type VocabStatus = "known" | "unknown" | "repeat";

/** One finished AI Speaking Teacher lesson, kept for the conversation history. */
export interface SpeakingRecord {
  id: string;
  /** When the lesson ended (ms since epoch). */
  at: number;
  mode: string;
  engine: "realtime" | "browser";
  durationSec: number;
  overall: number | null;
  scores: { grammar: number | null; vocabulary: number | null; fluency: number | null; pronunciation: number | null };
  transcript: { role: "user" | "assistant"; text: string }[];
  corrections: { original: string; corrected: string; explanation_uz: string }[];
}

const SPEAKING_HISTORY_LIMIT = 15;

export interface LevelTestAttempt {
  /** When the last attempt finished (ms since epoch). */
  at: number;
  score: number;
  passed: boolean;
}

interface LearningState {
  vocabStatus: Record<string, VocabStatus>;
  lessonProgress: Record<string, number>;
  achievements: string[];
  unlockedVocabBatch: number;
  /** Last level-up exam attempt, keyed by the level being tested (e.g. "A2"). */
  levelTests: Record<string, LevelTestAttempt>;
  speakingHistory: SpeakingRecord[];
  setVocabStatus: (word: string, status: VocabStatus) => void;
  setLessonProgress: (lessonId: string, pct: number) => void;
  unlockAchievement: (id: string) => void;
  unlockVocabBatch: (batch: number) => void;
  recordLevelTest: (level: string, attempt: LevelTestAttempt) => void;
  addSpeakingRecord: (record: SpeakingRecord) => void;
  /** Clears all learning history — used when a new learner signs up. */
  resetAll: () => void;
}

export const useLearningStore = create<LearningState>()(
  persist(
    (set) => ({
      vocabStatus: {},
      lessonProgress: {},
      achievements: [],
      unlockedVocabBatch: 1,
      levelTests: {},
      speakingHistory: [],
      setVocabStatus: (word, status) =>
        set((s) => ({ vocabStatus: { ...s.vocabStatus, [word]: status } })),
      setLessonProgress: (lessonId, pct) =>
        set((s) => ({
          lessonProgress: { ...s.lessonProgress, [lessonId]: pct },
        })),
      unlockAchievement: (id) =>
        set((s) =>
          s.achievements.includes(id)
            ? s
            : { achievements: [...s.achievements, id] }
        ),
      unlockVocabBatch: (batch) =>
        set((s) => (s.unlockedVocabBatch >= batch ? s : { unlockedVocabBatch: batch })),
      recordLevelTest: (level, attempt) =>
        set((s) => ({ levelTests: { ...s.levelTests, [level]: attempt } })),
      addSpeakingRecord: (record) =>
        set((s) => ({ speakingHistory: [record, ...(s.speakingHistory ?? [])].slice(0, SPEAKING_HISTORY_LIMIT) })),
      resetAll: () =>
        set({ vocabStatus: {}, lessonProgress: {}, achievements: [], unlockedVocabBatch: 1, levelTests: {}, speakingHistory: [] }),
    }),
    {
      name: "rusai-learning",
      version: 2,
      // v1 pre-filled achievements nobody had earned, and its progress belonged
      // to the demo user that the user store also drops — start clean.
      migrate: (persisted: any, version) =>
        version < 2
          ? { vocabStatus: {}, lessonProgress: {}, achievements: [], unlockedVocabBatch: 1, levelTests: {} }
          : persisted,
    }
  )
);
