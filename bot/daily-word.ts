import { VOCAB_WORDS, type VocabWord } from "@/shared/lessons/vocab-data";
import { escapeHtml } from "@/bot/api";

// "Word of the day": the same word for everyone on a given (Tashkent) day,
// cycling through the course vocabulary from A1 upwards.

export function wordOfDay(date = new Date()): VocabWord {
  const day = Math.floor((date.getTime() + 5 * 3600_000) / 86_400_000); // UTC+5
  const pool = VOCAB_WORDS.filter((w) => w.level === "A1" || w.level === "A2");
  const list = pool.length ? pool : VOCAB_WORDS;
  return list[day % list.length];
}

export function formatWord(w: VocabWord) {
  return (
    `📘 <b>Kunning so‘zi</b>\n\n` +
    `<b>${escapeHtml(w.word)}</b> — ${escapeHtml(w.translation)}\n` +
    `<i>[${escapeHtml(w.pronunciation)}]</i>\n\n` +
    `🇷🇺 ${escapeHtml(w.example)}\n` +
    `🇺🇿 ${escapeHtml(w.exampleTranslation)}\n\n` +
    `Shu so‘z bilan gap tuzib, menga ovozli xabar yuboring 🎙`
  );
}
