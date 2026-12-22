// Thin client for the Telegram Bot API. Server-side only — the bot token
// never reaches the browser. Every function is a no-op (returns null) when
// TELEGRAM_BOT_TOKEN is not configured, so callers never have to check.

export function telegramEnabled() {
  return !!process.env.TELEGRAM_BOT_TOKEN?.trim();
}

function botUrl(method: string) {
  return `https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN?.trim()}/${method}`;
}

export async function tg<T = unknown>(method: string, body: Record<string, unknown>): Promise<T | null> {
  if (!telegramEnabled()) return null;
  try {
    const res = await fetch(botUrl(method), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
    const data = await res.json().catch(() => null);
    if (!data?.ok) {
      console.error(`[telegram] ${method} failed`, data?.description ?? res.status);
      return null;
    }
    return data.result as T;
  } catch (err) {
    console.error(`[telegram] ${method} error`, err);
    return null;
  }
}

/** Sends a file (e.g. an OGG voice reply) as multipart form data. */
export async function tgUpload(method: string, fields: Record<string, string>, file: { field: string; name: string; type: string; data: ArrayBuffer }) {
  if (!telegramEnabled()) return null;
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) form.append(k, v);
  form.append(file.field, new Blob([file.data], { type: file.type }), file.name);
  try {
    const res = await fetch(botUrl(method), { method: "POST", body: form, signal: AbortSignal.timeout(30_000) });
    const data = await res.json().catch(() => null);
    if (!data?.ok) console.error(`[telegram] ${method} failed`, data?.description ?? res.status);
    return data?.ok ? data.result : null;
  } catch (err) {
    console.error(`[telegram] ${method} error`, err);
    return null;
  }
}

/** Downloads a file the user sent (voice message) by its file_id. */
export async function tgDownload(fileId: string): Promise<{ data: ArrayBuffer; path: string } | null> {
  const file = await tg<{ file_path?: string; file_size?: number }>("getFile", { file_id: fileId });
  if (!file?.file_path) return null;
  const res = await fetch(
    `https://api.telegram.org/file/bot${process.env.TELEGRAM_BOT_TOKEN?.trim()}/${file.file_path}`,
    { signal: AbortSignal.timeout(20_000) }
  );
  if (!res.ok) return null;
  return { data: await res.arrayBuffer(), path: file.file_path };
}

export function sendMessage(chatId: string | number, text: string, extra: Record<string, unknown> = {}) {
  return tg("sendMessage", { chat_id: chatId, text: text.slice(0, 4000), parse_mode: "HTML", ...extra });
}

/** Chat ids that receive admin notifications (TELEGRAM_ADMIN_CHAT_ID, comma-separated). */
export function adminChatIds() {
  return (process.env.TELEGRAM_ADMIN_CHAT_ID ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Best-effort notification to the admins; never throws, never blocks long. */
export async function notifyAdmin(text: string) {
  const ids = adminChatIds();
  if (!ids.length || !telegramEnabled()) return;
  await Promise.all(ids.map((id) => sendMessage(id, text, { disable_web_page_preview: true })));
}

export function escapeHtml(s: string) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
