import type { Prisma } from "@prisma/client";
import { db } from "@/server/db";
import { SPEAKING_MODES, getSpeakingMode, type SpeakingModeId } from "@/shared/speaking/modes";
import { textTeacherTurn } from "@/server/speaking/text-teacher";
import { rateLimit } from "@/server/speaking/guard";
import type { ChatMessage } from "@/shared/ai-types";
import { escapeHtml, sendMessage, tg, tgDownload, tgUpload } from "@/bot/api";
import { openAIAudioEnabled, synthesize, transcribe } from "@/bot/openai-audio";
import { formatWord, wordOfDay } from "@/bot/daily-word";

// RusAI Telegram bot: the same Speaking Teacher as the website (same rules,
// same scenarios), over Telegram text and voice messages.

const HISTORY = 16;
const MAX_VOICE_SECONDS = 90;
const BOT_LEVELS = ["A1", "A2", "B1", "B2"] as const;

interface TgUser {
  id: number;
  username?: string;
  first_name?: string;
}
interface TgMessage {
  message_id: number;
  chat: { id: number; type: string };
  from?: TgUser;
  text?: string;
  voice?: { file_id: string; duration: number; file_size?: number };
  audio?: { file_id: string; duration: number };
}
export interface TgUpdate {
  update_id: number;
  message?: TgMessage;
  callback_query?: { id: string; from: TgUser; data?: string; message?: TgMessage };
  my_chat_member?: { chat: { id: number }; new_chat_member: { status: string } };
}

const HELP =
  "🇷🇺 <b>RusAI — rus tili o‘qituvchisi</b>\n\n" +
  "Menga <b>ruscha</b> yozing yoki 🎙 <b>ovozli xabar</b> yuboring — men javob beraman, xatolaringizni o‘zbek tilida tushuntiraman.\n\n" +
  "/mavzu — suhbat mavzusi (do‘kon, restoran, sayohat…)\n" +
  "/daraja — darajangiz (A1–B2)\n" +
  "/soz — kunning so‘zi\n" +
  "/kunlik — har kuni yangi so‘z (yoqish/o‘chirish)\n" +
  "/yangi — suhbatni boshidan boshlash\n" +
  "/yordam — shu yordam";

const modeKeyboard = () => ({
  inline_keyboard: chunk(
    SPEAKING_MODES.map((m) => ({ text: m.titleUz, callback_data: `mode:${m.id}` })),
    2
  ),
});
const levelKeyboard = () => ({
  inline_keyboard: [BOT_LEVELS.map((l) => ({ text: l, callback_data: `level:${l}` }))],
});

function chunk<T>(list: T[], n: number) {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += n) out.push(list.slice(i, i + n));
  return out;
}

async function getChat(chatId: string, from?: TgUser) {
  return db().telegramChat.upsert({
    where: { id: chatId },
    create: { id: chatId, username: from?.username ?? null, firstName: from?.first_name ?? null },
    update: {
      username: from?.username ?? undefined,
      firstName: from?.first_name ?? undefined,
      blocked: false,
      lastMessageAt: new Date(),
    },
  });
}

function historyOf(raw: Prisma.JsonValue | null): ChatMessage[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((m) => {
    const o = m as { role?: string; content?: string };
    return (o.role === "user" || o.role === "assistant") && typeof o.content === "string"
      ? [{ role: o.role, content: o.content }]
      : [];
  });
}

/** Opening line of a lesson: Russian + Uzbek translation. */
function opening(mode: SpeakingModeId) {
  const m = getSpeakingMode(mode);
  return `${m.openingRu} — ${m.openingUz}`;
}

/** The Russian part of a reply (before the « — Uzbek» gloss), for the voice. */
function russianPart(reply: string) {
  return reply.split(/\s[—–]\s(?=[A-Za-zʻ'’])/)[0].trim();
}

async function sendVoiceReply(chatId: string, text: string) {
  if (!openAIAudioEnabled()) return;
  const audio = await synthesize(russianPart(text));
  if (!audio) return;
  await tgUpload("sendVoice", { chat_id: chatId }, { field: "voice", name: "reply.ogg", type: "audio/ogg", data: audio });
}

async function startLesson(chatId: string, mode: SpeakingModeId, level: string) {
  const first = opening(mode);
  await db().telegramChat.update({
    where: { id: chatId },
    data: { mode, level, history: [{ role: "assistant", content: first }] },
  });
  await sendMessage(
    chatId,
    `🎯 Mavzu: <b>${escapeHtml(getSpeakingMode(mode).titleUz)}</b> · Daraja: <b>${level}</b>\n\n${escapeHtml(first)}`
  );
  await sendVoiceReply(chatId, first);
}

/** One learner message (typed or transcribed) → the teacher's answer. */
async function teacherReply(chatId: string, userText: string, chat: { mode: string; level: string; history: Prisma.JsonValue | null }) {
  const mode = getSpeakingMode(chat.mode).id;
  let history = historyOf(chat.history);
  if (!history.length) history = [{ role: "assistant", content: opening(mode) }];
  const messages: ChatMessage[] = [...history, { role: "user", content: userText.slice(0, 1000) }];

  await tg("sendChatAction", { chat_id: chatId, action: "typing" });
  const turn = await textTeacherTurn({
    speakingMode: mode,
    level: (BOT_LEVELS as readonly string[]).includes(chat.level) ? (chat.level as (typeof BOT_LEVELS)[number]) : "A1",
    messages,
  });

  let text = "";
  if (turn.correction) {
    const c = turn.correction;
    text +=
      `✏️ <b>Tuzatish</b>\n` +
      `<s>${escapeHtml(c.original)}</s>\n` +
      `✅ <b>${escapeHtml(c.corrected)}</b>\n` +
      `💡 ${escapeHtml(c.explanation_uz)}\n` +
      (c.example_ru ? `📌 ${escapeHtml(c.example_ru)}${c.example_uz ? ` — <i>${escapeHtml(c.example_uz)}</i>` : ""}\n` : "") +
      "\n";
  }
  text += `👩‍🏫 ${escapeHtml(turn.reply)}`;
  await sendMessage(chatId, text);

  const next = [...messages, { role: "assistant" as const, content: turn.reply }].slice(-HISTORY);
  await db().telegramChat.update({
    where: { id: chatId },
    data: { history: next as unknown as Prisma.InputJsonValue, messageCount: { increment: 1 } },
  });
  await sendVoiceReply(chatId, turn.reply);
}

async function onCommand(chatId: string, cmd: string, from: TgUser | undefined) {
  const chat = await getChat(chatId, from);
  switch (cmd) {
    case "/start":
      await sendMessage(chatId, `Salom, ${escapeHtml(from?.first_name ?? "do‘stim")}! 👋\n\n${HELP}\n\nAvval mavzuni tanlang:`, {
        reply_markup: modeKeyboard(),
      });
      return;
    case "/mavzu":
      await sendMessage(chatId, "Qaysi mavzuda gaplashamiz?", { reply_markup: modeKeyboard() });
      return;
    case "/daraja":
      await sendMessage(chatId, `Hozirgi darajangiz: <b>${chat.level}</b>. Tanlang:`, { reply_markup: levelKeyboard() });
      return;
    case "/soz":
      await sendMessage(chatId, formatWord(wordOfDay()));
      await sendVoiceReply(chatId, `${wordOfDay().word}. ${wordOfDay().example}`);
      return;
    case "/kunlik": {
      const on = !chat.dailyWord;
      await db().telegramChat.update({ where: { id: chatId }, data: { dailyWord: on } });
      await sendMessage(chatId, on ? "✅ Har kuni ertalab yangi so‘z yuboraman." : "🔕 Kunlik so‘z o‘chirildi. /kunlik — qayta yoqish.");
      return;
    }
    case "/yangi":
      await startLesson(chatId, getSpeakingMode(chat.mode).id, chat.level);
      return;
    default:
      await sendMessage(chatId, HELP);
  }
}

export async function handleUpdate(update: TgUpdate) {
  // User blocked / unblocked the bot.
  if (update.my_chat_member) {
    const id = String(update.my_chat_member.chat.id);
    const blocked = ["kicked", "left"].includes(update.my_chat_member.new_chat_member.status);
    await db().telegramChat.updateMany({ where: { id }, data: { blocked } });
    return;
  }

  if (update.callback_query) {
    const q = update.callback_query;
    const chatId = String(q.message?.chat.id ?? q.from.id);
    const chat = await getChat(chatId, q.from);
    await tg("answerCallbackQuery", { callback_query_id: q.id });
    const [kind, value] = (q.data ?? "").split(":");
    if (kind === "mode" && SPEAKING_MODES.some((m) => m.id === value)) {
      await startLesson(chatId, value as SpeakingModeId, chat.level);
    } else if (kind === "level" && (BOT_LEVELS as readonly string[]).includes(value)) {
      await db().telegramChat.update({ where: { id: chatId }, data: { level: value } });
      await sendMessage(chatId, `✅ Daraja: <b>${value}</b>. /yangi — shu darajada suhbatni boshlash.`);
    }
    return;
  }

  const msg = update.message;
  if (!msg || msg.chat.type !== "private") return; // the bot works in private chats only
  const chatId = String(msg.chat.id);

  if (!rateLimit(`tg:${chatId}`, 40, 10 * 60_000).ok) {
    await sendMessage(chatId, "⏳ Juda ko‘p xabar. Bir necha daqiqadan keyin davom etamiz.");
    return;
  }

  const text = msg.text?.trim();
  if (text?.startsWith("/")) {
    await onCommand(chatId, text.split(/[\s@]/)[0].toLowerCase(), msg.from);
    return;
  }

  const chat = await getChat(chatId, msg.from);

  const voice = msg.voice ?? msg.audio;
  if (voice) {
    if (!openAIAudioEnabled()) {
      await sendMessage(chatId, "🎙 Ovozli xabarlar hozircha sozlanmagan. Iltimos, ruscha yozib yuboring.");
      return;
    }
    if (voice.duration > MAX_VOICE_SECONDS) {
      await sendMessage(chatId, `🎙 Ovozli xabar ${MAX_VOICE_SECONDS} soniyadan qisqa bo‘lsin.`);
      return;
    }
    if (!rateLimit(`tg-voice:${chatId}`, 30, 3600_000).ok) {
      await sendMessage(chatId, "⏳ Bir soatlik ovozli xabarlar limiti tugadi. Hozircha yozib yuboring.");
      return;
    }
    await tg("sendChatAction", { chat_id: chatId, action: "typing" });
    const file = await tgDownload(voice.file_id);
    const heard = file ? await transcribe(file.data, file.path.split("/").pop() || "voice.ogg") : null;
    if (!heard?.text) {
      await sendMessage(chatId, "😕 Ovozingizni tushunolmadim. Yana bir bor, aniqroq gapirib ko‘ring.");
      return;
    }
    await db().telegramChat.update({ where: { id: chatId }, data: { voiceCount: { increment: 1 } } });

    let heardMsg = `🗣 <b>Siz:</b> ${escapeHtml(heard.text)}`;
    if (heard.confidence !== null) {
      const pct = Math.round(heard.confidence * 100);
      heardMsg += `\n🎯 Nutq aniqligi: <b>${pct}%</b>`;
      if (heard.unclearWords.length) heardMsg += ` · aniqroq ayting: ${escapeHtml(heard.unclearWords.slice(0, 5).join(", "))}`;
    }
    await sendMessage(chatId, heardMsg);
    await teacherReply(chatId, heard.text, chat);
    return;
  }

  if (text) {
    await teacherReply(chatId, text, chat);
    return;
  }

  await sendMessage(chatId, "Menga ruscha matn yoki ovozli xabar yuboring 🙂");
}
