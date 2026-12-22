"use client";

import {
  BookOpen,
  Briefcase,
  Handshake,
  MessageCircle,
  Plane,
  ShoppingBag,
  Sun,
  Users,
  UtensilsCrossed,
  type LucideIcon,
} from "lucide-react";
import { SPEAKING_MODES, type SpeakingModeId } from "@/shared/speaking/modes";
import { cn } from "@/shared/utils";

export const MODE_ICONS: Record<SpeakingModeId, LucideIcon> = {
  free: MessageCircle,
  daily: Sun,
  intro: Handshake,
  shopping: ShoppingBag,
  restaurant: UtensilsCrossed,
  travel: Plane,
  family: Users,
  interview: Briefcase,
  grammar: BookOpen,
};

export function ModePicker({
  value,
  onChange,
  disabled,
}: {
  value: SpeakingModeId;
  onChange: (id: SpeakingModeId) => void;
  disabled?: boolean;
}) {
  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 w-full" role="radiogroup" aria-label="Dars mavzusi">
      {SPEAKING_MODES.map((m) => {
        const Icon = MODE_ICONS[m.id];
        const selected = m.id === value;
        return (
          <button
            key={m.id}
            role="radio"
            aria-checked={selected}
            disabled={disabled}
            onClick={() => onChange(m.id)}
            className={cn(
              "text-left rounded-2xl border-2 p-3 transition-all touch-manipulation",
              selected
                ? "border-indigo-500 bg-indigo-500/10"
                : "border-slate-800 bg-slate-900 hover:border-slate-700 hover:bg-slate-800/60"
            )}
          >
            <Icon className={cn("w-5 h-5 mb-2", selected ? "text-indigo-400" : "text-slate-400")} />
            <p className="text-sm font-bold leading-tight">{m.titleUz}</p>
            <p className="text-[11px] text-slate-500 leading-tight mt-0.5">{m.titleRu}</p>
            <p className="text-xs text-slate-400 mt-1.5 leading-snug hidden sm:block">{m.descUz}</p>
          </button>
        );
      })}
    </div>
  );
}
