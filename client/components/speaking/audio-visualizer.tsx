"use client";

import { useEffect, useRef, useState } from "react";
import { Mic, MicOff } from "lucide-react";
import { VoiceOrb, type OrbPhase } from "@/client/components/speaking/voice-orb";
import { cn } from "@/shared/utils";

type GetLevels = () => { mic: number; ai: number };

// Live audio visuals of the speaking lesson. They poll the engine's levels
// in their own animation loop, so 60 fps of audio data never re-renders the
// page.

/** Scrolling bar waveform: the learner's voice in amber, the teacher's in violet. */
export function AudioVisualizer({ getLevels, active }: { getLevels: GetLevels; active: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const ctx = el.getContext("2d");
    if (!ctx) return;
    const BARS = 48;
    const history: { v: number; who: "mic" | "ai" }[] = Array.from({ length: BARS }, () => ({ v: 0, who: "mic" }));
    let raf = 0;
    let last = 0;

    const draw = (t: number) => {
      raf = requestAnimationFrame(draw);
      if (t - last < 45) return;
      last = t;
      const dpr = window.devicePixelRatio || 1;
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (el.width !== w * dpr || el.height !== h * dpr) {
        el.width = w * dpr;
        el.height = h * dpr;
      }
      const { mic, ai } = active ? getLevels() : { mic: 0, ai: 0 };
      history.shift();
      history.push(ai > mic ? { v: ai, who: "ai" } : { v: mic, who: "mic" });

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const gap = 3;
      const bw = Math.max(2, (w - gap * (BARS - 1)) / BARS);
      history.forEach((b, i) => {
        const bh = Math.max(3, Math.min(1, b.v * 1.6) * (h - 4));
        ctx.fillStyle = b.v < 0.02 ? "rgba(148,163,184,0.25)" : b.who === "ai" ? "#a78bfa" : "#f59e0b";
        const x = i * (bw + gap);
        const y = (h - bh) / 2;
        ctx.beginPath();
        if (typeof ctx.roundRect === "function") ctx.roundRect(x, y, bw, bh, bw / 2);
        else ctx.rect(x, y, bw, bh);
        ctx.fill();
      });
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [getLevels, active]);

  return <canvas ref={canvas} className="w-full h-12" aria-hidden />;
}

/** The existing mascot orb as the teacher's avatar, driven by real audio levels. */
export function TeacherAvatar({
  phase,
  getLevels,
  onTap,
}: {
  phase: OrbPhase;
  getLevels: GetLevels;
  onTap?: () => void;
}) {
  const [level, setLevel] = useState(0);
  const [variant] = useState(() => Math.floor(Math.random() * 3));

  useEffect(() => {
    if (phase !== "listening") {
      setLevel(0);
      return;
    }
    const id = setInterval(() => setLevel(getLevels().mic), 90);
    return () => clearInterval(id);
  }, [phase, getLevels]);

  return <VoiceOrb phase={phase} level={level} speakingVariant={variant} onTap={onTap} />;
}

/** Large microphone button with a ring that follows the learner's voice. */
export function MicButton({
  muted,
  listening,
  getLevels,
  onClick,
  disabled,
}: {
  muted: boolean;
  listening: boolean;
  getLevels: GetLevels;
  onClick: () => void;
  disabled?: boolean;
}) {
  const ring = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    let raf = 0;
    const loop = () => {
      raf = requestAnimationFrame(loop);
      const v = muted ? 0 : getLevels().mic;
      if (ring.current) {
        ring.current.style.transform = `scale(${1 + Math.min(1, v * 1.5) * 0.45})`;
        ring.current.style.opacity = String(muted ? 0 : 0.25 + Math.min(1, v * 2) * 0.5);
      }
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [muted, getLevels]);

  return (
    <button
      onClick={onClick}
      disabled={disabled}
      aria-label={muted ? "Mikrofonni yoqish" : "Mikrofonni o'chirish"}
      aria-pressed={!muted}
      className="relative w-20 h-20 sm:w-24 sm:h-24 shrink-0 rounded-full disabled:opacity-40 touch-manipulation"
    >
      <span
        ref={ring}
        className="absolute inset-0 rounded-full bg-amber-400/60 transition-transform duration-75"
        aria-hidden
      />
      <span
        className={cn(
          "relative flex w-full h-full items-center justify-center rounded-full border-4 shadow-xl transition-colors",
          muted
            ? "bg-slate-800 border-slate-700 text-slate-400"
            : listening
            ? "bg-gradient-to-br from-amber-400 to-orange-500 border-amber-300/50 text-white"
            : "bg-gradient-to-br from-indigo-500 to-violet-500 border-white/10 text-accent-fg"
        )}
      >
        {muted ? <MicOff className="w-8 h-8 sm:w-9 sm:h-9" /> : <Mic className="w-8 h-8 sm:w-9 sm:h-9" />}
      </span>
    </button>
  );
}
