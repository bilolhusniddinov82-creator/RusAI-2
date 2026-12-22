import { analyzeLogprobs, type LogprobToken } from "@/shared/speaking/logprobs";

// Speech-to-text and text-to-speech for the Telegram bot, on the server's
// OPENAI_API_KEY. Telegram voice messages are OGG/Opus, which the
// transcription API accepts directly, and the speech API can answer in
// OGG/Opus, which is what Telegram's sendVoice expects.

const STT_MODEL = process.env.OPENAI_TRANSCRIBE_MODEL?.trim() || "gpt-4o-transcribe";
const TTS_MODEL = process.env.OPENAI_TTS_MODEL?.trim() || "gpt-4o-mini-tts";
const TTS_VOICE = process.env.OPENAI_TTS_VOICE?.trim() || "coral";

function key() {
  return process.env.OPENAI_API_KEY?.trim().replace(/^["']|["']$/g, "") || null;
}

export function openAIAudioEnabled() {
  return !!key();
}

export interface Transcription {
  text: string;
  /** 0..1 recognizer confidence computed from the audio, if available. */
  confidence: number | null;
  unclearWords: string[];
}

export async function transcribe(audio: ArrayBuffer, filename = "voice.ogg"): Promise<Transcription | null> {
  const k = key();
  if (!k) return null;
  const form = new FormData();
  form.append("file", new Blob([audio], { type: "audio/ogg" }), filename);
  form.append("model", STT_MODEL);
  form.append("response_format", "json");
  form.append("prompt", "Ученик из Узбекистана учит русский язык. Говорит по-русски, иногда по-узбекски.");
  // Token log-probabilities → audio-based clarity (pronunciation) signal.
  if (STT_MODEL.startsWith("gpt-4o")) form.append("include[]", "logprobs");
  try {
    const res = await fetch("https://api.openai.com/v1/audio/transcriptions", {
      method: "POST",
      headers: { authorization: `Bearer ${k}` },
      body: form,
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) {
      console.error("[openai-audio] transcription failed", res.status, (await res.text()).slice(0, 300));
      return null;
    }
    const data = (await res.json()) as { text?: string; logprobs?: LogprobToken[] };
    const audioScore = analyzeLogprobs(data.logprobs);
    return {
      text: (data.text ?? "").trim(),
      confidence: audioScore?.confidence ?? null,
      unclearWords: audioScore?.unclearWords ?? [],
    };
  } catch (err) {
    console.error("[openai-audio] transcription error", err);
    return null;
  }
}

/** Russian speech as OGG/Opus (Telegram voice note), or null. */
export async function synthesize(text: string): Promise<ArrayBuffer | null> {
  const k = key();
  if (!k || !text.trim()) return null;
  try {
    const res = await fetch("https://api.openai.com/v1/audio/speech", {
      method: "POST",
      headers: { authorization: `Bearer ${k}`, "content-type": "application/json" },
      body: JSON.stringify({
        model: TTS_MODEL,
        voice: TTS_VOICE,
        input: text.slice(0, 1200),
        response_format: "opus",
        instructions: "Говори по-русски медленно, чётко и дружелюбно, как учитель для начинающих.",
      }),
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) {
      console.error("[openai-audio] speech failed", res.status, (await res.text()).slice(0, 300));
      return null;
    }
    return await res.arrayBuffer();
  } catch (err) {
    console.error("[openai-audio] speech error", err);
    return null;
  }
}
