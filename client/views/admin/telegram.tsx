import { headers } from "next/headers";
import { db } from "@/server/db";
import { daysAgo, fmtDate, requireAdmin } from "@/server/admin/access";
import { adminChatIds, telegramEnabled, tg } from "@/bot/api";
import { getSpeakingMode } from "@/shared/speaking/modes";
import { Badge, PageTitle, Stat } from "@/client/components/admin/ui";
import { broadcastTelegram, setupTelegramWebhook } from "@/server/admin/actions";

export default async function AdminTelegram({ searchParams }: { searchParams: Promise<{ msg?: string }> }) {
  await requireAdmin("/admin/telegram");
  const { msg } = await searchParams;
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "";
  const base = `https://${host}`;

  const enabled = telegramEnabled();
  const [me, hook, total, active7, voice, daily, chats] = await Promise.all([
    enabled ? tg<{ username: string; first_name: string }>("getMe", {}) : null,
    enabled ? tg<{ url: string; pending_update_count: number; last_error_message?: string; last_error_date?: number }>("getWebhookInfo", {}) : null,
    db().telegramChat.count(),
    db().telegramChat.count({ where: { lastMessageAt: { gte: daysAgo(7) } } }),
    db().telegramChat.aggregate({ _sum: { voiceCount: true, messageCount: true } }),
    db().telegramChat.count({ where: { dailyWord: true, blocked: false } }),
    db().telegramChat.findMany({ orderBy: { lastMessageAt: "desc" }, take: 30 }),
  ]);
  const hookOk = !!hook?.url && hook.url.endsWith("/api/telegram/webhook");

  return (
    <div className="max-w-5xl space-y-5">
      <PageTitle title="Telegram bot" sub="Ovozli speaking mashqi, kunlik so‘z va admin xabarlari." />
      {msg && <p className="card p-3 text-sm text-sky-200 border-sky-500/40">{msg}</p>}

      <div className="card p-4 space-y-2 text-sm">
        <p className="flex items-center gap-2">
          <span className="text-slate-400">Bot:</span>
          {!enabled ? (
            <Badge tone="bad">TELEGRAM_BOT_TOKEN yo‘q</Badge>
          ) : me ? (
            <>
              <Badge tone="ok">ishlayapti</Badge>
              <a href={`https://t.me/${me.username}`} target="_blank" rel="noreferrer" className="text-indigo-300 underline">
                @{me.username}
              </a>
            </>
          ) : (
            <Badge tone="bad">token noto‘g‘ri</Badge>
          )}
        </p>
        <p className="flex items-center gap-2 flex-wrap">
          <span className="text-slate-400">Webhook:</span>
          {hookOk ? <Badge tone="ok">o‘rnatilgan</Badge> : <Badge tone="warn">o‘rnatilmagan</Badge>}
          <span className="text-xs text-slate-500 break-all">{hook?.url || ""}</span>
        </p>
        {hook?.last_error_message && (
          <p className="text-xs text-rose-300">
            Oxirgi xato: {hook.last_error_message}
            {hook.last_error_date ? ` (${fmtDate(new Date(hook.last_error_date * 1000))})` : ""}
          </p>
        )}
        <p className="flex items-center gap-2">
          <span className="text-slate-400">Admin xabarlari:</span>
          {adminChatIds().length ? <Badge tone="ok">{adminChatIds().length} ta chat</Badge> : <Badge tone="warn">TELEGRAM_ADMIN_CHAT_ID yo‘q</Badge>}
        </p>
        <p className="flex items-center gap-2">
          <span className="text-slate-400">Webhook himoyasi:</span>
          {process.env.TELEGRAM_WEBHOOK_SECRET ? <Badge tone="ok">secret bor</Badge> : <Badge tone="bad">TELEGRAM_WEBHOOK_SECRET yo‘q</Badge>}
        </p>
        <form action={setupTelegramWebhook} className="flex flex-col sm:flex-row gap-2 pt-2">
          <input name="base" defaultValue={base} className="flex-1 bg-slate-800 rounded-xl px-3 py-2 text-sm outline-none" />
          <button className="px-4 py-2 rounded-xl btn-primary text-sm" disabled={!enabled}>
            Webhookni o‘rnatish
          </button>
        </form>
        <p className="text-[11px] text-slate-500">Saytni Vercel’ga joylagandan keyin bir marta bosing (manzil https:// bo‘lishi shart).</p>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Stat label="Bot foydalanuvchilari" value={total} hint={`${active7} ta faol (7 kun)`} />
        <Stat label="Xabarlar" value={voice._sum.messageCount ?? 0} />
        <Stat label="Ovozli xabarlar" value={voice._sum.voiceCount ?? 0} />
        <Stat label="Kunlik so‘z obunachilari" value={daily} />
      </div>

      <form action={broadcastTelegram} className="card p-4 space-y-2">
        <p className="text-sm font-bold">Hammaga xabar yuborish</p>
        <textarea
          name="text"
          rows={3}
          required
          maxLength={3500}
          placeholder="Masalan: Bugun yangi mavzu qo‘shildi — «Restoranda»!"
          className="w-full bg-slate-800 rounded-xl px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-indigo-500"
        />
        <button className="px-4 py-2 rounded-xl btn-primary text-sm" disabled={!enabled}>
          Yuborish
        </button>
      </form>

      <div className="card overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-slate-500 border-b border-slate-800">
              <th className="p-3">Foydalanuvchi</th>
              <th className="p-3">Mavzu</th>
              <th className="p-3">Daraja</th>
              <th className="p-3">Xabar / ovoz</th>
              <th className="p-3">Kunlik so‘z</th>
              <th className="p-3">Oxirgi xabar</th>
            </tr>
          </thead>
          <tbody>
            {chats.map((c) => (
              <tr key={c.id} className="border-b border-slate-800/60">
                <td className="p-3">
                  {c.firstName ?? "—"} {c.username && <span className="text-xs text-slate-500">@{c.username}</span>}
                  {c.blocked && (
                    <>
                      {" "}
                      <Badge tone="bad">bloklagan</Badge>
                    </>
                  )}
                </td>
                <td className="p-3 text-xs">{getSpeakingMode(c.mode).titleUz}</td>
                <td className="p-3">{c.level}</td>
                <td className="p-3 font-mono text-xs">
                  {c.messageCount} / {c.voiceCount}
                </td>
                <td className="p-3">{c.dailyWord ? "✓" : "—"}</td>
                <td className="p-3 text-xs text-slate-400 whitespace-nowrap">{fmtDate(c.lastMessageAt)}</td>
              </tr>
            ))}
            {!chats.length && (
              <tr>
                <td colSpan={6} className="p-6 text-center text-slate-500">
                  Hali bot foydalanuvchilari yo‘q.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
