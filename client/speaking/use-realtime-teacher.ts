"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  StreamMeter,
  micAvailable,
  micErrorResult,
  newId,
  type EngineStatus,
  type StartOptions,
  type StartResult,
  type TeacherEngine,
} from "@/client/speaking/engine";
import { CorrectionSchema, type SessionCorrection, type Turn } from "@/shared/speaking/types";
import { analyzeLogprobs } from "@/shared/speaking/logprobs";

// Real-time voice teacher on the OpenAI Realtime API over WebRTC.
// Flow: our server mints an ephemeral key (/api/realtime/session) → the
// browser opens a WebRTC call straight to OpenAI with that key → audio
// flows both ways with low latency, and JSON events on the "oai-events"
// data channel give us live transcripts, turn detection, tool calls
// (correction cards) and usage.

const CALLS_URL = "https://api.openai.com/v1/realtime/calls";
const CONNECT_TIMEOUT_MS = 15_000;

interface Internals {
  pc: RTCPeerConnection | null;
  dc: RTCDataChannel | null;
  mic: MediaStream | null;
  audio: HTMLAudioElement | null;
  ctx: AudioContext | null;
  micMeter: StreamMeter | null;
  aiMeter: StreamMeter | null;
  levelTimer: ReturnType<typeof setInterval> | null;
  speechStart: Map<string, number>;
  lastUserTurnId: string | null;
  outputActive: boolean;
  lastAiAudioAt: number;
  aiSpeaking: boolean;
  levels: { mic: number; ai: number };
  live: boolean;
}

const emptyInternals = (): Internals => ({
  pc: null,
  dc: null,
  mic: null,
  audio: null,
  ctx: null,
  micMeter: null,
  aiMeter: null,
  levelTimer: null,
  speechStart: new Map(),
  lastUserTurnId: null,
  outputActive: false,
  lastAiAudioAt: 0,
  aiSpeaking: false,
  levels: { mic: 0, ai: 0 },
  live: false,
});

export function useRealtimeTeacher(): TeacherEngine {
  const [status, setStatus] = useState<EngineStatus>("idle");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [corrections, setCorrections] = useState<SessionCorrection[]>([]);
  const [userSpeaking, setUserSpeaking] = useState(false);
  const [aiSpeaking, setAiSpeaking] = useState(false);
  const [thinking, setThinking] = useState(false);
  const [muted, setMutedState] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [failure, setFailure] = useState<{ code: string; message: string } | null>(null);
  const r = useRef<Internals>(emptyInternals());

  const send = useCallback((event: Record<string, unknown>) => {
    const dc = r.current.dc;
    if (dc && dc.readyState === "open") dc.send(JSON.stringify(event));
  }, []);

  const upsertTurn = useCallback((id: string, role: Turn["role"], patch: Partial<Turn>, append?: string) => {
    setTurns((prev) => {
      const i = prev.findIndex((t) => t.id === id);
      if (i < 0) {
        return [...prev, { id, role, text: append ?? "", partial: true, at: Date.now(), ...patch }];
      }
      const next = prev.slice();
      next[i] = { ...next[i], ...patch, text: append !== undefined ? next[i].text + append : patch.text ?? next[i].text };
      return next;
    });
  }, []);

  const cleanup = useCallback(() => {
    const s = r.current;
    s.live = false;
    if (s.levelTimer) clearInterval(s.levelTimer);
    try {
      s.dc?.close();
    } catch {}
    try {
      s.pc?.getSenders().forEach((sender) => sender.track?.stop());
      s.pc?.close();
    } catch {}
    s.mic?.getTracks().forEach((t) => t.stop());
    s.micMeter?.disconnect();
    s.aiMeter?.disconnect();
    if (s.audio) {
      s.audio.pause();
      s.audio.srcObject = null;
      s.audio.remove();
    }
    s.ctx?.close().catch(() => {});
    r.current = emptyInternals();
    setUserSpeaking(false);
    setAiSpeaking(false);
    setThinking(false);
  }, []);

  useEffect(() => cleanup, [cleanup]);

  const handleFunctionCalls = useCallback(
    (response: any) => {
      const output: any[] = Array.isArray(response?.output) ? response.output : [];
      const calls = output.filter((o) => o?.type === "function_call");
      if (!calls.length) return;
      for (const call of calls) {
        let ok = false;
        if (call.name === "report_correction") {
          let args: unknown = null;
          try {
            args = JSON.parse(call.arguments ?? "{}");
          } catch {}
          const parsed = CorrectionSchema.safeParse(args);
          if (parsed.success) {
            ok = true;
            const turnId = r.current.lastUserTurnId;
            setCorrections((prev) => [...prev, { ...parsed.data, id: newId(), turnId }]);
          }
        }
        send({
          type: "conversation.item.create",
          item: { type: "function_call_output", call_id: call.call_id, output: JSON.stringify({ shown: ok }) },
        });
      }
      // The model called the tool instead of speaking: let it speak now.
      const spoke = output.some((o) => o?.type === "message");
      if (!spoke && response?.status === "completed") send({ type: "response.create" });
    },
    [send]
  );

  const onEvent = useCallback(
    (ev: any) => {
      const s = r.current;
      switch (ev?.type) {
        case "input_audio_buffer.speech_started": {
          const id = ev.item_id ?? newId();
          s.speechStart.set(id, typeof ev.audio_start_ms === "number" ? ev.audio_start_ms : -1);
          s.lastUserTurnId = id;
          setUserSpeaking(true);
          upsertTurn(id, "user", { partial: true });
          break;
        }
        case "input_audio_buffer.speech_stopped": {
          setUserSpeaking(false);
          setThinking(true);
          const id = ev.item_id;
          const start = id ? s.speechStart.get(id) : undefined;
          if (id && typeof start === "number" && start >= 0 && typeof ev.audio_end_ms === "number") {
            upsertTurn(id, "user", { speechMs: Math.max(0, ev.audio_end_ms - start) });
          }
          break;
        }
        case "conversation.item.input_audio_transcription.delta":
          if (ev.item_id && typeof ev.delta === "string") upsertTurn(ev.item_id, "user", {}, ev.delta);
          break;
        case "conversation.item.input_audio_transcription.completed": {
          const text = typeof ev.transcript === "string" ? ev.transcript.trim() : "";
          if (!text) {
            setTurns((prev) => prev.filter((t) => t.id !== ev.item_id));
            break;
          }
          const audio = analyzeLogprobs(ev.logprobs);
          upsertTurn(ev.item_id, "user", {
            text,
            partial: false,
            confidence: audio?.confidence ?? null,
            unclearWords: audio?.unclearWords ?? [],
          });
          break;
        }
        case "conversation.item.input_audio_transcription.failed":
          setTurns((prev) => prev.filter((t) => t.id !== ev.item_id || t.text.trim()));
          break;
        case "response.created":
          setThinking(true);
          break;
        case "response.output_audio_transcript.delta":
        case "response.audio_transcript.delta":
        case "response.output_text.delta":
          setThinking(false);
          if (ev.item_id && typeof ev.delta === "string") upsertTurn(ev.item_id, "assistant", {}, ev.delta);
          break;
        case "response.output_audio_transcript.done":
        case "response.audio_transcript.done":
        case "response.output_text.done": {
          const text = (ev.transcript ?? ev.text ?? "").trim();
          if (ev.item_id) upsertTurn(ev.item_id, "assistant", { partial: false, ...(text ? { text } : {}) });
          break;
        }
        case "output_audio_buffer.started":
          s.outputActive = true;
          break;
        case "output_audio_buffer.stopped":
        case "output_audio_buffer.cleared":
          s.outputActive = false;
          break;
        case "response.done":
          setThinking(false);
          // An interrupted reply keeps its partial transcript; mark it final.
          setTurns((prev) => prev.map((t) => (t.role === "assistant" && t.partial ? { ...t, partial: false } : t)));
          handleFunctionCalls(ev.response);
          break;
        case "error": {
          const code = ev.error?.code ?? "";
          if (["response_cancel_not_active", "conversation_already_has_active_response"].includes(code)) break;
          console.warn("[realtime] error event", ev.error);
          setNotice(`AI xatosi: ${ev.error?.message ?? "noma'lum xato"}`);
          break;
        }
      }
    },
    [handleFunctionCalls, upsertTurn]
  );

  const start = useCallback(
    async ({ mode, level }: StartOptions): Promise<StartResult> => {
      cleanup();
      setTurns([]);
      setCorrections([]);
      setNotice(null);
      setFailure(null);
      setMutedState(false);
      setStatus("connecting");

      const fail = (code: string, message: string): StartResult => {
        cleanup();
        setStatus("idle");
        return { ok: false, code, message };
      };

      if (typeof RTCPeerConnection === "undefined") {
        return fail("webrtc_unsupported", "Bu brauzer real-time ovozli aloqani (WebRTC) qo'llamaydi.");
      }
      const mic = micAvailable();
      if (!mic.ok) return fail(mic.code, mic.message);

      // Created inside the click handler's call stack so mobile browsers
      // (iOS Safari) allow the teacher's audio to play.
      const s = r.current;
      const audio = document.createElement("audio");
      audio.autoplay = true;
      audio.setAttribute("playsinline", "");
      audio.style.display = "none";
      document.body.appendChild(audio);
      s.audio = audio;
      const Ctx = window.AudioContext || (window as any).webkitAudioContext;
      s.ctx = new Ctx();
      s.ctx.resume().catch(() => {});

      try {
        s.mic = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        });
      } catch (err) {
        const e = micErrorResult(err);
        return fail(e.code, e.message);
      }

      let session: any;
      try {
        const res = await fetch("/api/realtime/session", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ mode, level }),
        });
        session = await res.json().catch(() => ({}));
        if (!res.ok || !session?.clientSecret) {
          return fail(session?.code ?? "server_error", session?.message ?? "Server real-time sessiyani ocha olmadi.");
        }
      } catch {
        return fail("network", "Serverga ulanib bo'lmadi. Internet aloqasini tekshiring.");
      }

      try {
        const pc = new RTCPeerConnection();
        s.pc = pc;
        pc.ontrack = (e) => {
          const [stream] = e.streams;
          if (!stream || !s.audio) return;
          s.audio.srcObject = stream;
          s.audio.play().catch(() => {});
          if (s.ctx && !s.aiMeter) s.aiMeter = new StreamMeter(s.ctx, stream);
        };
        s.mic.getAudioTracks().forEach((track) => pc.addTrack(track, s.mic!));
        s.micMeter = new StreamMeter(s.ctx, s.mic);

        const dc = pc.createDataChannel("oai-events");
        s.dc = dc;
        dc.onmessage = (m) => {
          try {
            onEvent(JSON.parse(m.data));
          } catch {}
        };
        const opened = new Promise<void>((resolve, reject) => {
          dc.onopen = () => resolve();
          setTimeout(() => reject(new Error("timeout")), CONNECT_TIMEOUT_MS);
        });
        // Avoid an "unhandled rejection" if we bail out before awaiting it.
        opened.catch(() => {});

        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        const sdpRes = await fetch(CALLS_URL, {
          method: "POST",
          body: offer.sdp,
          headers: { authorization: `Bearer ${session.clientSecret}`, "content-type": "application/sdp" },
          signal: AbortSignal.timeout(CONNECT_TIMEOUT_MS),
        });
        if (!sdpRes.ok) {
          const detail = await sdpRes.text().catch(() => "");
          console.warn("[realtime] SDP exchange failed", sdpRes.status, detail);
          return fail("openai_unavailable", `OpenAI real-time aloqasi o'rnatilmadi (xato ${sdpRes.status}).`);
        }
        await pc.setRemoteDescription({ type: "answer", sdp: await sdpRes.text() });
        await opened;

        pc.onconnectionstatechange = () => {
          if (!r.current.live) return;
          if (pc.connectionState === "failed" || pc.connectionState === "closed") {
            cleanup();
            setStatus("ended");
            setFailure({ code: "connection_lost", message: "Real-time aloqa uzilib qoldi." });
          }
        };
      } catch (err) {
        console.warn("[realtime] connect failed", err);
        return fail("openai_unavailable", "OpenAI real-time aloqasi o'rnatilmadi (tarmoq yoki xizmat muammosi).");
      }

      // Meter loop: audio levels for the visualizer and "teacher is speaking".
      s.live = true;
      s.levelTimer = setInterval(() => {
        const st = r.current;
        const mic = st.micMeter && st.mic?.getAudioTracks()[0]?.enabled ? st.micMeter.level() : 0;
        const ai = st.aiMeter ? st.aiMeter.level() : 0;
        st.levels = { mic, ai };
        const now = performance.now();
        if (ai > 0.02) st.lastAiAudioAt = now;
        const speaking = st.outputActive || now - st.lastAiAudioAt < 450;
        if (speaking !== st.aiSpeaking) {
          st.aiSpeaking = speaking;
          setAiSpeaking(speaking);
          if (speaking) setThinking(false);
        }
      }, 80);

      setStatus("live");
      // The teacher opens the lesson (see "Start of lesson" in the instructions).
      send({ type: "response.create" });
      return {
        ok: true,
        maxLessonSeconds: Number(session.maxLessonSeconds) || 600,
        idleSeconds: Number(session.idleSeconds) || 120,
      };
    },
    [cleanup, onEvent, send]
  );

  const end = useCallback(() => {
    cleanup();
    setStatus((s) => (s === "idle" ? s : "ended"));
    setTurns((prev) => prev.filter((t) => t.text.trim()).map((t) => ({ ...t, partial: false })));
  }, [cleanup]);

  const setMuted = useCallback((m: boolean) => {
    r.current.mic?.getAudioTracks().forEach((t) => (t.enabled = !m));
    setMutedState(m);
  }, []);

  const sendText = useCallback(
    (text: string) => {
      const clean = text.trim().slice(0, 1000);
      if (!clean) return;
      const id = newId();
      r.current.lastUserTurnId = id;
      setTurns((prev) => [...prev, { id, role: "user", text: clean, typed: true, at: Date.now() }]);
      // Interrupt the teacher if they are still talking, then answer the text.
      if (r.current.aiSpeaking) send({ type: "response.cancel" });
      send({
        type: "conversation.item.create",
        item: { type: "message", role: "user", content: [{ type: "input_text", text: clean }] },
      });
      send({ type: "response.create" });
      setThinking(true);
    },
    [send]
  );

  const getLevels = useCallback(() => r.current.levels, []);

  return {
    kind: "realtime",
    status,
    turns,
    corrections,
    userSpeaking,
    aiSpeaking,
    thinking,
    muted,
    notice,
    failure,
    start,
    end,
    setMuted,
    sendText,
    getLevels,
  };
}
