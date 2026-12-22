// Pronunciation signal from the speech recognizer: token log-probabilities
// of a transcription, grouped into words. Shared by the realtime engine
// (browser) and the Telegram bot (server).

export interface LogprobToken {
  token: string;
  logprob: number;
}

/**
 * Word-level confidence from the transcription model's token log-probs.
 * This is computed from the learner's audio: words the model could not
 * recognise confidently are the ones that were hard to understand.
 */
export function analyzeLogprobs(logprobs: LogprobToken[] | undefined | null) {
  if (!Array.isArray(logprobs) || !logprobs.length) return null;
  const words: { text: string; lps: number[] }[] = [];
  let cur = { text: "", lps: [] as number[] };
  for (const t of logprobs) {
    if (typeof t?.token !== "string" || typeof t?.logprob !== "number") continue;
    if (/^\s/.test(t.token) && cur.text.trim()) {
      words.push(cur);
      cur = { text: "", lps: [] };
    }
    cur.text += t.token;
    if (/\p{L}/u.test(t.token)) cur.lps.push(t.logprob);
  }
  if (cur.text.trim()) words.push(cur);

  const scored = words
    .filter((w) => w.lps.length)
    .map((w) => ({
      word: w.text.trim().replace(/[^\p{L}-]/gu, ""),
      prob: Math.exp(w.lps.reduce((a, b) => a + b, 0) / w.lps.length),
    }))
    .filter((w) => w.word);
  if (!scored.length) return null;
  return {
    confidence: scored.reduce((a, w) => a + w.prob, 0) / scored.length,
    unclearWords: scored.filter((w) => w.prob < 0.5 && /[а-яё]/i.test(w.word) && w.word.length > 1).map((w) => w.word),
  };
}
