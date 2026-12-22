import { createHash, randomBytes, scrypt, timingSafeEqual } from "crypto";
import { promisify } from "util";
import { cookies, headers } from "next/headers";
import { db, dbEnabled } from "@/server/db";

// Email + password accounts with server-side sessions.
// - Passwords: scrypt with a per-user random salt.
// - Sessions: the cookie carries a random 32-byte token; the database keeps
//   only its SHA-256, so a leaked database cannot be used to log in.

const scryptAsync = promisify(scrypt) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;

export const SESSION_COOKIE = "rusai_session";
const SESSION_DAYS = 30;

export interface SessionUser {
  id: string;
  name: string;
  email: string;
  role: string;
  isAdmin: boolean;
}

export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  const hash = await scryptAsync(password, salt, 64);
  return `${salt.toString("hex")}:${hash.toString("hex")}`;
}

export async function verifyPassword(password: string, stored: string | null) {
  if (!stored) return false;
  const [saltHex, hashHex] = stored.split(":");
  if (!saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, "hex");
  const actual = await scryptAsync(password, Buffer.from(saltHex, "hex"), expected.length);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

/** Emails listed in ADMIN_EMAILS always get admin rights (bootstrap the first admin). */
export function isAdminEmail(email: string) {
  return (process.env.ADMIN_EMAILS ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean)
    .includes(email.toLowerCase());
}

export function normalizeEmail(email: string) {
  return email.trim().toLowerCase();
}

async function isHttps() {
  const h = await headers();
  return (h.get("x-forwarded-proto") ?? "").split(",")[0].trim() === "https";
}

export async function createSession(userId: string) {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 3600_000);
  const h = await headers();
  await db().session.create({
    data: { tokenHash: sha256(token), userId, expiresAt, userAgent: h.get("user-agent")?.slice(0, 300) ?? null },
  });
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: await isHttps(),
    path: "/",
    expires: expiresAt,
  });
}

export async function destroySession() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token && dbEnabled()) {
    await db().session.deleteMany({ where: { tokenHash: sha256(token) } }).catch(() => {});
  }
  jar.delete(SESSION_COOKIE);
}

/** The logged-in user of this request, or null. Never throws. */
export async function getSessionUser(): Promise<SessionUser | null> {
  if (!dbEnabled()) return null;
  try {
    const token = (await cookies()).get(SESSION_COOKIE)?.value;
    if (!token) return null;
    const session = await db().session.findUnique({
      where: { tokenHash: sha256(token) },
      include: { user: { select: { id: true, name: true, email: true, role: true, lastSeenAt: true } } },
    });
    if (!session || session.expiresAt < new Date()) return null;
    const u = session.user;
    // Activity marker for the admin panel, written at most every 10 minutes.
    if (!u.lastSeenAt || Date.now() - u.lastSeenAt.getTime() > 10 * 60_000) {
      db().user.update({ where: { id: u.id }, data: { lastSeenAt: new Date() } }).catch(() => {});
    }
    const isAdmin = u.role === "admin" || isAdminEmail(u.email);
    return { id: u.id, name: u.name, email: u.email, role: isAdmin ? "admin" : u.role, isAdmin };
  } catch (err) {
    console.error("[auth] session lookup failed", err);
    return null;
  }
}
