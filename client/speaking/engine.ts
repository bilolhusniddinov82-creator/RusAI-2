"use client";

import type { SpeakingModeId } from "@/shared/speaking/modes";
import type { Engine, SessionCorrection, Turn } from "@/shared/speaking/types";

// The contract both teacher engines fulfil — the OpenAI Realtime voice
// engine and the browser-voice fallback — so the lesson UI does not care
// which one is running.

export type EngineStatus = "idle" | "connecting" | "live" | "ended";

export interface StartOptions {
  mode: SpeakingModeId;
  level: string;
  /** Continue a lesson that another engine started (keeps the transcript). */
  resume?: { turns: Turn[]; corrections: SessionCorrection[] };
}

export type StartResult =
  | { ok: true; maxLessonSeconds: number; idleSeconds: number }
  | { ok: false; code: string; message: string };

export interface TeacherEngine {
  kind: Engine;
  status: EngineStatus;
  turns: Turn[];
  corrections: SessionCorrection[];
  userSpeaking: boolean;
  aiSpeaking: boolean;
  thinking: boolean;
  /** Microphone is not capturing (muted / closed). */
  muted: boolean;
  /** Non-fatal message to show (e.g. a request failed, try again). */
  notice: string | null;
  /** Set when a live session broke and cannot continue on this engine. */
  failure: { code: string; message: string } | null;
  start(opts: StartOptions): Promise<StartResult>;
  end(): void;
  setMuted(muted: boolean): void;
  sendText(text: string): void;
  /** Current audio levels 0..1, polled by visualizers (no re-render per frame). */
  getLevels(): { mic: number; ai: number };
}

/** Defaults for the browser engine; the realtime engine gets them from the server. */
export const DEFAULT_MAX_LESSON_SECONDS = 10 * 60;
export const DEFAULT_IDLE_SECONDS = 120;

export function newId() {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
}

export function micErrorResult(err: unknown): { ok: false; code: string; message: string } {
  const name = (err as { name?: string })?.name ?? "";
  if (name === "NotAllowedError" || name === "SecurityError")
    return {
      ok: false,
      code: "mic_denied",
      message:
        "Mikrofonga ruxsat berilmadi. Brauzer manzil satridagi qulf belgisini bosib, mikrofonga ruxsat bering va qayta urinib ko'ring.",
    };
  if (name === "NotFoundError" || name === "OverconstrainedError")
    return { ok: false, code: "mic_missing", message: "Mikrofon topilmadi. Mikrofon ulanganini tekshiring." };
  if (name === "NotReadableError")
    return {
      ok: false,
      code: "mic_busy",
      message: "Mikrofonni boshqa dastur ishlatyapti. Uni yopib, qayta urinib ko'ring.",
    };
  return { ok: false, code: "mic_error", message: "Mikrofonni ochib bo'lmadi." };
}

/** getUserMedia only exists on HTTPS (or localhost). */
export function micAvailable(): { ok: true } | { ok: false; code: string; message: string } {
  if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
    return {
      ok: false,
      code: "mic_insecure",
      message: "Mikrofon faqat xavfsiz (https://) sahifada ishlaydi. Saytni https orqali oching.",
    };
  }
  return { ok: true };
}

/** RMS level meter on a MediaStream via the Web Audio API. */
export class StreamMeter {
  private analyser: AnalyserNode;
  private source: MediaStreamAudioSourceNode;
  private data: Uint8Array<ArrayBuffer>;

  constructor(ctx: AudioContext, stream: MediaStream) {
    this.source = ctx.createMediaStreamSource(stream);
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 512;
    this.analyser.smoothingTimeConstant = 0.5;
    this.source.connect(this.analyser);
    this.data = new Uint8Array(new ArrayBuffer(this.analyser.fftSize));
  }

  level() {
    this.analyser.getByteTimeDomainData(this.data);
    let sum = 0;
    for (let i = 0; i < this.data.length; i++) {
      const v = (this.data[i] - 128) / 128;
      sum += v * v;
    }
    return Math.min(1, Math.sqrt(sum / this.data.length) * 4);
  }

  disconnect() {
    try {
      this.source.disconnect();
    } catch {}
  }
}
