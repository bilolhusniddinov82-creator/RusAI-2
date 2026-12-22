"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Loader2, Lock, Mail, User } from "lucide-react";
import { Logo } from "@/client/components/ui/logo";
import { fetchMe } from "@/client/lib/auth";
import { useUserStore } from "@/client/store/user-store";
import { cn } from "@/shared/utils";

type Mode = "login" | "register";

function safeNext(next: string | null) {
  // Only same-site paths — never redirect to another origin.
  return next && next.startsWith("/") && !next.startsWith("//") ? next : "/dashboard";
}

function Form({ initial }: { initial: Mode }) {
  const router = useRouter();
  const params = useSearchParams();
  const next = safeNext(params.get("next"));
  const localName = useUserStore((s) => s.name);

  const [mode, setMode] = useState<Mode>(initial);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [disabled, setDisabled] = useState(false);

  useEffect(() => {
    if (localName && !name) setName(localName);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [localName]);

  useEffect(() => {
    fetchMe(true).then((me) => {
      if (me.user) router.replace(next);
      else if (!me.authEnabled) setDisabled(true);
    });
  }, [next, router]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/auth/${mode}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(mode === "register" ? { name, email, password } : { email, password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.message ?? "Xatolik yuz berdi. Qayta urinib ko'ring.");
        return;
      }
      await fetchMe(true);
      router.replace(next);
    } catch {
      setError("Internet aloqasini tekshiring.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center px-4 py-10">
      <div className="w-full max-w-md card p-6 sm:p-8 animate-in">
        <Link href="/" className="flex items-center gap-2 mb-6">
          <Logo size={28} />
          <span className="font-display text-xl font-extrabold tracking-tight">Rus<span className="text-gradient">AI</span></span>
        </Link>

        <div className="flex p-1 mb-6 rounded-2xl border border-slate-700/70 bg-slate-900/60">
          {(["login", "register"] as Mode[]).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => {
                setMode(m);
                setError(null);
              }}
              className={cn(
                "flex-1 py-2.5 rounded-xl text-sm font-bold transition-all",
                mode === m ? "bg-accent text-accent-fg shadow" : "text-slate-400 hover:text-slate-200"
              )}
            >
              {m === "login" ? "Kirish" : "Ro‘yxatdan o‘tish"}
            </button>
          ))}
        </div>

        <h1 className="text-2xl font-extrabold font-display mb-1">
          {mode === "login" ? "Xush kelibsiz!" : "Hisob yarating"}
        </h1>
        <p className="text-sm text-slate-400 mb-6">
          {mode === "login"
            ? "Davom etish uchun hisobingizga kiring."
            : "Progressingiz saqlanadi va istalgan qurilmada davom ettirasiz."}
        </p>

        {disabled && (
          <p className="mb-4 text-sm rounded-xl border border-amber-500/40 bg-amber-500/10 text-amber-200 px-3 py-2">
            Hisoblar hali yoqilmagan: serverga ma’lumotlar bazasi ulanmagan. Saytdan hisobsiz foydalanishingiz mumkin.
          </p>
        )}

        <form onSubmit={submit} className="space-y-3">
          {mode === "register" && (
            <label className="block">
              <span className="text-xs font-semibold text-slate-400">Ism</span>
              <div className="mt-1 flex items-center gap-2 rounded-xl bg-slate-800 px-3 focus-within:ring-2 focus-within:ring-indigo-500">
                <User className="w-4 h-4 text-slate-500" />
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                  maxLength={60}
                  autoComplete="name"
                  className="flex-1 bg-transparent py-3 text-base sm:text-sm outline-none"
                  placeholder="Ismingiz"
                />
              </div>
            </label>
          )}
          <label className="block">
            <span className="text-xs font-semibold text-slate-400">Email</span>
            <div className="mt-1 flex items-center gap-2 rounded-xl bg-slate-800 px-3 focus-within:ring-2 focus-within:ring-indigo-500">
              <Mail className="w-4 h-4 text-slate-500" />
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                autoComplete="email"
                className="flex-1 bg-transparent py-3 text-base sm:text-sm outline-none"
                placeholder="siz@example.com"
              />
            </div>
          </label>
          <label className="block">
            <span className="text-xs font-semibold text-slate-400">Parol</span>
            <div className="mt-1 flex items-center gap-2 rounded-xl bg-slate-800 px-3 focus-within:ring-2 focus-within:ring-indigo-500">
              <Lock className="w-4 h-4 text-slate-500" />
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                minLength={mode === "register" ? 8 : 1}
                autoComplete={mode === "register" ? "new-password" : "current-password"}
                className="flex-1 bg-transparent py-3 text-base sm:text-sm outline-none"
                placeholder={mode === "register" ? "Kamida 8 ta belgi" : "Parolingiz"}
              />
            </div>
          </label>

          {error && (
            <p className="text-sm text-rose-300 rounded-xl bg-rose-500/10 border border-rose-500/30 px-3 py-2" role="alert">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={busy || disabled}
            className="w-full flex items-center justify-center gap-2 py-3.5 rounded-2xl btn-primary text-base"
          >
            {busy && <Loader2 className="w-4 h-4 animate-spin" />}
            {mode === "login" ? "Kirish" : "Hisob yaratish"}
          </button>
        </form>
      </div>
    </div>
  );
}

export function AuthForm({ initial }: { initial: Mode }) {
  return (
    <Suspense fallback={null}>
      <Form initial={initial} />
    </Suspense>
  );
}
