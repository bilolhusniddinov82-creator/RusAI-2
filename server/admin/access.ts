import { redirect } from "next/navigation";
import { getSessionUser, type SessionUser } from "@/server/auth";

/**
 * For admin pages and server actions: the admin user, or a redirect.
 * Called in every admin entry point — layouts alone do not protect server
 * actions, which can be invoked directly.
 */
export async function requireAdmin(next = "/admin"): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(next)}`);
  if (!user.isAdmin) redirect("/dashboard");
  return user;
}

export function fmtDate(d: Date | string | null | undefined) {
  if (!d) return "—";
  const date = typeof d === "string" ? new Date(d) : d;
  return date.toLocaleString("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    year: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Tashkent",
  });
}

export function fmtDuration(sec: number) {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function daysAgo(n: number) {
  return new Date(Date.now() - n * 24 * 3600_000);
}
