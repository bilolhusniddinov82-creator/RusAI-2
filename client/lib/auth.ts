"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useUserStore } from "@/client/store/user-store";
import { useLearningStore } from "@/client/store/learning-store";

// Browser side of accounts: who is logged in, and mirroring the local
// progress stores to the account.

export interface MeUser {
  id: string;
  name: string;
  email: string;
  role: string;
  isAdmin: boolean;
}
export interface Me {
  authEnabled: boolean;
  user: MeUser | null;
}

let cached: Promise<Me> | null = null;

export function fetchMe(force = false): Promise<Me> {
  if (!cached || force) {
    cached = fetch("/api/auth/me", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => ({ authEnabled: !!d?.authEnabled, user: d?.user ?? null }))
      .catch(() => ({ authEnabled: false, user: null }));
  }
  return cached;
}

export function useMe() {
  const [me, setMe] = useState<Me | null>(null);
  useEffect(() => {
    let alive = true;
    fetchMe().then((m) => alive && setMe(m));
    return () => {
      alive = false;
    };
  }, []);
  const refresh = useCallback(() => fetchMe(true).then(setMe), []);
  return { me, refresh };
}

// ---------- progress snapshot ----------

const SYNC_MARKER = "rusai-sync-user";

function snapshot() {
  const u = useUserStore.getState();
  const l = useLearningStore.getState();
  return {
    user: {
      name: u.name,
      level: u.level,
      goal: u.goal,
      dailyMinutes: u.dailyMinutes,
      minutesToday: u.minutesToday,
      minutesDate: u.minutesDate,
      xp: u.xp,
      streak: u.streak,
      lastActiveDate: u.lastActiveDate,
      onboarded: u.onboarded,
      interfaceLang: u.interfaceLang,
    },
    learning: {
      vocabStatus: l.vocabStatus,
      lessonProgress: l.lessonProgress,
      achievements: l.achievements,
      unlockedVocabBatch: l.unlockedVocabBatch,
      levelTests: l.levelTests,
      speakingHistory: (l.speakingHistory ?? []).slice(0, 10),
    },
  };
}

function applySnapshot(data: any) {
  if (!data || typeof data !== "object") return;
  const { interfaceLang, ...user } = data.user ?? {};
  // Keep this browser's interface language and theme; take everything else.
  useUserStore.setState({ ...user, ...(interfaceLang ? { interfaceLang } : {}) });
  useLearningStore.setState({ ...(data.learning ?? {}) });
}

/** Clears local progress (logout / a different account on this browser). */
export function clearLocalProgress() {
  useUserStore.getState().resetProgress();
  useLearningStore.getState().resetAll();
  try {
    localStorage.removeItem(SYNC_MARKER);
  } catch {}
}

/**
 * Mirrors local progress to the logged-in account.
 * First load of an account on this browser: server progress wins if it has
 * any (new device), otherwise the local (guest) progress is uploaded.
 * After that, every change is uploaded (debounced, flushed on page close).
 */
export function useProgressSync(user: MeUser | null): boolean {
  const pending = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Id of the account whose first sync on this page has finished. */
  const [readyFor, setReadyFor] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    let unsubscribe: (() => void) | null = null;

    const upload = (beacon = false) => {
      const body = JSON.stringify(snapshot());
      if (beacon && navigator.sendBeacon) {
        navigator.sendBeacon("/api/me/progress", new Blob([body], { type: "application/json" }));
        return;
      }
      fetch("/api/me/progress", { method: "PUT", headers: { "content-type": "application/json" }, body }).catch(() => {});
    };
    const schedule = () => {
      if (pending.current) clearTimeout(pending.current);
      pending.current = setTimeout(() => {
        pending.current = null;
        upload();
      }, 2000);
    };
    const flush = () => {
      if (pending.current) {
        clearTimeout(pending.current);
        pending.current = null;
        upload(true);
      }
    };

    (async () => {
      let marker: string | null = null;
      try {
        marker = localStorage.getItem(SYNC_MARKER);
      } catch {}
      if (marker !== user.id) {
        const res = await fetch("/api/me/progress", { cache: "no-store" }).catch(() => null);
        const server = res?.ok ? await res.json().catch(() => null) : null;
        if (cancelled) return;
        if (server?.data) applySnapshot(server.data);
        else upload();
        try {
          localStorage.setItem(SYNC_MARKER, user.id);
        } catch {}
      }
      if (cancelled) return;
      setReadyFor(user.id);
      const a = useUserStore.subscribe(schedule);
      const b = useLearningStore.subscribe(schedule);
      unsubscribe = () => {
        a();
        b();
      };
    })();

    window.addEventListener("pagehide", flush);
    return () => {
      cancelled = true;
      unsubscribe?.();
      flush();
      window.removeEventListener("pagehide", flush);
    };
  }, [user]);

  return !user || readyFor === user.id;
}

export async function logout() {
  await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
  clearLocalProgress();
  await fetchMe(true);
}
