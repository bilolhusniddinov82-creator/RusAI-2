import { requireAdmin } from "@/server/admin/access";
import { SPEAKING_LIMITS } from "@/server/speaking/guard";
import { Badge, PageTitle } from "@/client/components/admin/ui";

const ENV: { name: string; what: string; required?: boolean }[] = [
  { name: "DATABASE_URL", what: "Postgres bazasi — hisoblar, admin panel, bot", required: true },
  { name: "ADMIN_EMAILS", what: "Admin bo‘ladigan emaillar (vergul bilan)", required: true },
  { name: "OPENAI_API_KEY", what: "Real-time ovozli o‘qituvchi, bot ovozi (STT/TTS)" },
  { name: "ANTHROPIC_API_KEY", what: "Matnli o‘qituvchi va baholash (OpenAI o‘rniga ham bo‘ladi)" },
  { name: "TELEGRAM_BOT_TOKEN", what: "Telegram bot (@BotFather dan)" },
  { name: "TELEGRAM_WEBHOOK_SECRET", what: "Webhook himoyasi — tasodifiy uzun satr" },
  { name: "TELEGRAM_ADMIN_CHAT_ID", what: "Admin xabarlari boradigan chat id" },
  { name: "CRON_SECRET", what: "Kunlik so‘z cron’ini himoyalash (Vercel avtomatik yuboradi)" },
];

export default async function AdminSystem() {
  await requireAdmin("/admin/system");
  const limits: [string, string][] = [
    ["Dars maksimal davomiyligi", `${SPEAKING_LIMITS.maxLessonSeconds / 60} daqiqa`],
    ["Jim turish limiti", `${SPEAKING_LIMITS.idleSeconds} soniya`],
    ["Bitta javob tokenlari", String(SPEAKING_LIMITS.maxOutputTokens)],
    ["Real-time darslar / soat / IP", String(SPEAKING_LIMITS.sessionsPerHour)],
    ["Real-time darslar / kun / IP", String(SPEAKING_LIMITS.sessionsPerDay)],
    ["Matnli javoblar / 10 daqiqa / IP", String(SPEAKING_LIMITS.textTurnsPer10Min)],
    ["Baholashlar / soat / IP", String(SPEAKING_LIMITS.evaluationsPerHour)],
  ];

  return (
    <div className="max-w-4xl space-y-5">
      <PageTitle title="Tizim" sub="Server sozlamalari (qiymatlar ko‘rsatilmaydi, faqat bor-yo‘qligi)." />
      <div className="card divide-y divide-slate-800">
        {ENV.map((e) => {
          const set = !!process.env[e.name]?.trim();
          return (
            <div key={e.name} className="p-3 flex items-center gap-3 text-sm">
              <code className="font-mono text-xs w-56 shrink-0">{e.name}</code>
              <span className="flex-1 text-slate-400 text-xs">{e.what}</span>
              {set ? <Badge tone="ok">bor</Badge> : <Badge tone={e.required ? "bad" : "warn"}>yo‘q</Badge>}
            </div>
          );
        })}
      </div>
      <p className="text-xs text-slate-400">
        OpenAI kalitining ishlashini tekshirish:{" "}
        <a href="/api/realtime/session" target="_blank" className="text-indigo-300 underline">
          /api/realtime/session
        </a>{" "}
        (kalitni ko‘rsatmaydi, faqat holatini).
      </p>
      <div className="card p-4">
        <p className="text-sm font-bold mb-2">Xarajat limitlari</p>
        <dl className="grid sm:grid-cols-2 gap-x-6 gap-y-1.5 text-sm">
          {limits.map(([k, v]) => (
            <div key={k} className="flex justify-between gap-3">
              <dt className="text-slate-400">{k}</dt>
              <dd className="font-mono">{v}</dd>
            </div>
          ))}
        </dl>
        <p className="text-[11px] text-slate-500 mt-3">O‘zgartirish: Vercel → Environment Variables (SPEAKING_* nomlari .env.example’da).</p>
      </div>
    </div>
  );
}
