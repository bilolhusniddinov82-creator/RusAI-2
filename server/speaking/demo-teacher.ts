import { DemoAIProvider, LATIN_PHRASES } from "@/server/ai/demo-provider";
import type { ChatMessage } from "@/shared/ai-types";
import type { Correction } from "@/shared/speaking/types";
import type { SpeakingModeId } from "@/shared/speaking/modes";

// Last-resort teacher for when no LLM key is configured at all: reuses the
// existing rule-based DemoAIProvider, but shapes its answer the way the
// speaking lesson needs it — the corrected sentence, an Uzbek explanation,
// and the conversation continuing with one question.

// Uzbek versions of the demo provider's (Russian) mistake explanations.
const NOTE_UZ: Record<string, string> = {
  "Обстоятельство времени («вчера») обычно ставится в начало предложения.":
    "«Вчера» (kecha) kabi vaqt so'zlari odatda gapning boshiga qo'yiladi.",
  "Наречие степени «очень» обычно ставится перед глаголом, а не в конце.":
    "«Очень» (juda) so'zi fe'ldan oldin keladi, gap oxirida emas.",
  "Для одного конкретного действия в будущем используется глагол совершенного вида — «пойти».":
    "Kelajakdagi bitta aniq harakat uchun tugallangan fe'l ishlatiladi: «идти» emas, «пойти».",
  "Глагол в прошедшем времени согласуется по роду с подлежащим: он был, она была, оно было.":
    "O'tgan zamonda fe'l egasining jinsiga moslashadi: он был, она была, оно было.",
  "В словах «чувство», «чувствовать» буква «в» не слышна, но пишется.":
    "«Чувство» so'zida «в» harfi eshitilmaydi, lekin yoziladi.",
  "В слове «здравствуй» пишется непроизносимая «в»: здраВствуй.": "«Здравствуй» so'zida birinchi «в» eshitilmaydi, lekin yoziladi.",
  "Правильно пишется «здесь» — через «з».": "To'g'ri yozilishi: «здесь» — «з» harfi bilan.",
  "«Извините» пишется через «и»: изв-И-ните.": "«Извините» so'zi «и» harfi bilan yoziladi.",
  "Правильно: «пожалуйста» — с «й» и на конце «а».": "To'g'ri: «пожалуйста» — «й» bilan va oxirida «а».",
  "«Щас» — разговорное сокращение, на письме лучше «сейчас».": "«Щас» — so'zlashuv shakli, to'g'risi: «сейчас» (hozir).",
  "Правильно пишется «сегодня» (читается [сиво́дня]).": "To'g'ri yozilishi: «сегодня» (bugun), «г» harfi [в] deb o'qiladi.",
  "Пишется «его», хотя произносится [ево́].": "«Его» deb yoziladi, lekin [ево] deb o'qiladi.",
  "«Чё» — очень разговорное, правильно: «что».": "«Чё» — juda so'zlashuv shakli, to'g'risi: «что» (nima).",
  "Правильно: «только».": "To'g'ri: «только» (faqat).",
  "Правильно: «вообще».": "To'g'ri: «вообще» (umuman).",
  "«Грустный» — от слова «грусть», поэтому пишется «т».": "«Грустный» so'zi «грусть» so'zidan, shuning uchun «т» yoziladi.",
  "«Интересный» пишется без «т»: от слова «интерес».": "«Интересный» so'zida «т» yo'q: u «интерес» so'zidan.",
  "Литературная форма — «их» (их дом, их книга).": "Adabiy shakli — «их» (ularning): их дом.",
  "«Полчаса» пишется слитно.": "«Полчаса» (yarim soat) qo'shib yoziladi.",
  "Правило: ЖИ-ШИ пиши с буквой «и».": "Qoida: ЖИ va ШИ doim «и» bilan yoziladi.",
  "Правило: ЧА-ЩА пиши с буквой «а».": "Qoida: ЧА va ЩА doim «а» bilan yoziladi.",
  "Правило: ЧУ-ЩУ пиши с буквой «у».": "Qoida: ЧУ va ЩУ doim «у» bilan yoziladi.",
};

// Scenario questions (with Uzbek translation) so the lesson follows the
// chosen topic even without an LLM. The opening question is in modes.ts.
type Q = [ru: string, uz: string];
const MODE_QUESTIONS: Record<SpeakingModeId, Q[]> = {
  intro: [
    ["Откуда ты?", "Qayerdansiz?"],
    ["Где ты живёшь?", "Qayerda yashaysiz?"],
    ["Сколько тебе лет?", "Necha yoshdasiz?"],
    ["Кем ты работаешь?", "Kim bo'lib ishlaysiz?"],
    ["Какие языки ты знаешь?", "Qaysi tillarni bilasiz?"],
  ],
  daily: [
    ["Что ты делаешь утром?", "Ertalab nima qilasiz?"],
    ["Что ты ешь на завтрак?", "Nonushtaga nima yeysiz?"],
    ["Где ты работаешь или учишься?", "Qayerda ishlaysiz yoki o'qiysiz?"],
    ["Что ты делаешь вечером?", "Kechqurun nima qilasiz?"],
    ["Во сколько ты ложишься спать?", "Soat nechada uxlaysiz?"],
  ],
  family: [
    ["Как зовут твою маму?", "Onangizning ismi nima?"],
    ["Кем работает твой папа?", "Otangiz kim bo'lib ishlaydi?"],
    ["Сколько человек в твоей семье?", "Oilangizda necha kishi bor?"],
    ["У тебя есть дети?", "Farzandlaringiz bormi?"],
    ["Что вы делаете вместе в выходные?", "Dam olish kunlari birga nima qilasizlar?"],
  ],
  shopping: [
    ["Какой цвет вы хотите?", "Qaysi rangni xohlaysiz?"],
    ["Какой размер вам нужен?", "Sizga qaysi o'lcham kerak?"],
    ["Это стоит пятьсот рублей. Вы будете покупать?", "Bu besh yuz rubl turadi. Sotib olasizmi?"],
    ["Вы будете платить картой или наличными?", "Karta bilan to'laysizmi yoki naqd pulmi?"],
    ["Вам нужен пакет?", "Paket kerakmi?"],
  ],
  restaurant: [
    ["Что вы будете есть?", "Nima yeysiz?"],
    ["Вы хотите суп или салат?", "Sho'rva xohlaysizmi yoki salat?"],
    ["Вам нравится наше блюдо?", "Taomimiz yoqdimi?"],
    ["Хотите десерт?", "Desert xohlaysizmi?"],
    ["Вам принести счёт?", "Hisobni olib kelaymi?"],
  ],
  travel: [
    ["Сколько дней ты будешь в Москве?", "Moskvada necha kun bo'lasiz?"],
    ["Где ты будешь жить?", "Qayerda turasiz?"],
    ["Как ты поедешь в гостиницу: на такси или на метро?", "Mehmonxonaga qanday borasiz: taksidami yoki metroda?"],
    ["Что ты хочешь посмотреть в Москве?", "Moskvada nimani ko'rmoqchisiz?"],
    ["Ты уже купил билет обратно?", "Qaytish chiptasini oldingizmi?"],
  ],
  free: [
    ["Что ты любишь делать в свободное время?", "Bo'sh vaqtingizda nima qilishni yoqtirasiz?"],
    ["Какая у тебя любимая еда?", "Sevimli taomingiz nima?"],
    ["Какая сегодня погода?", "Bugun ob-havo qanday?"],
    ["Ты любишь спорт?", "Sportni yoqtirasizmi?"],
    ["Какой фильм ты смотрел недавно?", "Yaqinda qaysi filmni ko'rdingiz?"],
  ],
  grammar: [
    ["У тебя есть машина?", "Mashinangiz bormi?"],
    ["У тебя есть брат или сестра?", "Aka-uka yoki opa-singlingiz bormi?"],
    ["Что у тебя есть в сумке?", "Sumkangizda nima bor?"],
    ["У тебя есть кошка или собака?", "Mushugingiz yoki itingiz bormi?"],
    ["У тебя есть время сегодня вечером?", "Bugun kechqurun vaqtingiz bormi?"],
  ],
  interview: [
    ["Где вы работали раньше?", "Oldin qayerda ishlagansiz?"],
    ["Сколько лет вы работаете?", "Necha yildan beri ishlaysiz?"],
    ["Почему вы хотите работать у нас?", "Nima uchun bizda ishlamoqchisiz?"],
    ["Какие языки вы знаете?", "Qaysi tillarni bilasiz?"],
    ["Когда вы можете начать работать?", "Qachon ishni boshlay olasiz?"],
  ],
};

// «ты изучаешь» → «я изучаю», to turn a short answer into a full sentence.
const VERB_YA: Record<string, string> = {
  живёшь: "живу", живешь: "живу", любишь: "люблю", хочешь: "хочу", учишь: "учу", пьёшь: "пью",
  ешь: "ем", встаёшь: "встаю", говоришь: "говорю", смотришь: "смотрю", будешь: "буду",
  летишь: "лечу", едешь: "еду", идёшь: "иду", поедешь: "поеду", ложишься: "ложусь",
  занимаешься: "занимаюсь", учишься: "учусь", можешь: "могу", пишешь: "пишу",
};
function verbToYa(verb: string): string | null {
  const v = verb.toLowerCase();
  if (VERB_YA[v]) return VERB_YA[v];
  if (/[ая]ешь$/.test(v)) return v.replace(/ешь$/, "ю");
  if (/[ая]ешься$/.test(v)) return v.replace(/ешься$/, "юсь");
  return null;
}

/** A short answer as the full sentence the learner should say. */
function fullSentence(question: string, answer: string): string | null {
  const a = answer.replace(/[.!?]+$/, "").trim();
  // Already a sentence of its own («Меня зовут Бобур», «Я из Ташкента»).
  if (/(?<![а-яё])(я|меня|мне|мой|моя|у\s+меня|зовут)(?![а-яё])/i.test(a)) return null;
  if (/как\s+тебя\s+зовут/i.test(question)) return a.split(/\s+/).length <= 2 ? `Меня зовут ${a}.` : null;
  if (/сколько\s+тебе\s+лет/i.test(question) && /\d/.test(a)) return `Мне ${a.match(/\d+/)![0]} лет.`;
  const m = question.match(/(?:что|где|куда|кем|чем|когда|как)\s+ты\s+([а-яё]+)/i);
  const ya = m ? verbToYa(m[1]) : null;
  if (ya && !a.toLowerCase().includes(ya)) return `Я ${ya} ${a.charAt(0).toLowerCase()}${a.slice(1)}.`;
  return null;
}

const ASK_UZBEK =
  /(по-?узбекски|на\s+узбекском|(?<![а-яё])(узбекча|узбечка|узбекчя|ўзбекча|озбекча|узбекча)(?![а-яё])|u?o?['‘’ʻ`]?zbekcha|o['‘’ʻ`]?zbek\s+tilida)/i;

// The browser recognizer is set to Russian, so Uzbek speech arrives written
// in Cyrillic («узбекча гапир», «рахмат», «исмим …»). These words tell it apart.
const UZ_CYR_WORDS = new Set([
  "мен", "менинг", "сиз", "сен", "исмим", "исминг", "нима", "гапир", "гапиринг", "гепар",
  "рахмат", "рахмет", "салом", "яхши", "тушунмадим", "тушунмаяпман", "калай", "билмайман", "керак",
  "йук", "каердан", "узбекча", "узбечка", "озбекча", "хайр", "кейин", "бугун", "эртага", "ассалому", "алайкум",
]);

export function looksUzbekCyrillic(text: string) {
  if (/[ўқғҳ]/i.test(text)) return true;
  return (text.toLowerCase().match(/[а-яё]+/g) ?? []).some((w) => UZ_CYR_WORDS.has(w));
}

const UZ_TRANSLIT: Record<string, string> = {
  а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "yo", ж: "j", з: "z", и: "i", й: "y", к: "k", л: "l",
  м: "m", н: "n", о: "o", п: "p", р: "r", с: "s", т: "t", у: "u", ф: "f", х: "x", ц: "ts", ч: "ch", ш: "sh",
  щ: "sh", ъ: "'", ы: "i", ь: "", э: "e", ю: "yu", я: "ya", ў: "o'", қ: "q", ғ: "g'", ҳ: "h",
};
/** Uzbek Cyrillic → Latin, so the Latin phrase list can recognise it. */
function toLatinUz(text: string) {
  return text.toLowerCase().replace(/[а-яёўқғҳ]/g, (c) => UZ_TRANSLIT[c] ?? c);
}
const NOT_UNDERSTOOD = /(не\s+понимаю|не\s+понял|не\s+поняла|непонятно|повтори|ещё\s+раз|tushunmadim|tushunmayapman|qaytaring|nima\s+dedingiz)/i;
const REACTIONS = ["Хорошо!", "Отлично!", "Понятно.", "Интересно!", "Молодец!"];

// Questions the learner asks Anna herself. A real teacher answers them
// (that is good conversation practice) and then hands the turn back.
const ABOUT_TEACHER: [RegExp, string][] = [
  [/как\s+(вас|тебя|твоё|твое|ваше)\s*(зовут|имя)|как\s+вас\s+звать/i, "Меня зовут Анна. Я твой учитель русского языка."],
  [/откуда\s+(вы|ты)/i, "Я из Москвы."],
  [/где\s+(вы|ты)\s+живёте|где\s+(вы|ты)\s+живете|где\s+ты\s+живёшь|где\s+ты\s+живешь/i, "Я живу в Москве."],
  [/сколько\s+(вам|тебе)\s+лет/i, "Это секрет! Но я давно работаю учителем."],
  [/как\s+(у\s+)?(вас|тебя)\s+дела|как\s+дела|как\s+(вы|ты)\s*\??$/i, "У меня всё хорошо, спасибо!"],
  [/кем\s+(вы|ты)\s+работаете|кем\s+(вы|ты)\s+работаешь/i, "Я работаю учителем русского языка."],
  [/(вы|ты)\s+(бот|робот|человек)/i, "Я искусственный интеллект — твой учитель русского языка."],
];

const pick = <T,>(list: T[]) => list[Math.floor(Math.random() * list.length)];

function lastTeacherQuestion(messages: ChatMessage[]): Q | null {
  const text = [...messages].reverse().find((m) => m.role === "assistant")?.content ?? "";
  const [ru, uz = ""] = text.split(/\s[—–]\s(?=[A-Za-z])/);
  const q = ru.match(/[^.!?«»]*\?/g)?.pop()?.trim();
  // Keep only the translated question, not our coaching sentence before it.
  const uzQ = uz.replace(/^To'liq gap bilan javob bering\.\s*/, "").trim();
  return q ? [q, uzQ] : null;
}

// Don't ask what the learner has already told us («Я из Ташкента» → skip «Откуда ты?»).
const ANSWERED: [ask: RegExp, evidence: RegExp][] = [
  [/откуда/i, /(?<![а-яё])из\s+[а-яё]/i],
  [/зовут/i, /зовут|исмим|ismim/i],
  [/где ты живёшь/i, /(?<![а-яё])живу(?![а-яё])/i],
  [/сколько тебе лет/i, /\d+\s*(год|лет)/i],
  [/кем ты работаешь|где ты работаешь/i, /(?<![а-яё])работаю(?![а-яё])/i],
  [/какие языки/i, /(?<![а-яё])(говорю|знаю)(?![а-яё])/i],
];

function nextQuestion(messages: ChatMessage[], mode: SpeakingModeId, level: string): string {
  const said = messages.filter((m) => m.role === "assistant").map((m) => m.content).join("\n");
  const student = messages.filter((m) => m.role === "user").map((m) => m.content).join("\n");
  const answered = (q: string) => ANSWERED.some(([ask, evidence]) => ask.test(q) && evidence.test(student));
  const fresh = MODE_QUESTIONS[mode].filter(([ru]) => !said.includes(ru) && !answered(ru));
  const [ru, uz] = fresh.length ? fresh[0] : pick(MODE_QUESTIONS[mode]);
  return level === "A1" || level === "A2" ? `${ru} — ${uz}` : ru;
}

const provider = new DemoAIProvider();

export async function demoTeacherTurn(
  messages: ChatMessage[],
  level: string,
  mode: SpeakingModeId
): Promise<{ reply: string; correction: Correction | null }> {
  const last = [...messages].reverse().find((m) => m.role === "user")?.content.trim() ?? "";
  const asked = lastTeacherQuestion(messages);

  // "Can you speak Uzbek?" — explain why the lesson is in Russian, in Uzbek,
  // and ask the same question again with its translation.
  if (ASK_UZBEK.test(last)) {
    const again = asked ? `${asked[0]}` : nextQuestion(messages, mode, "B1");
    return {
      reply:
        `Я говорю с тобой по-русски — так ты быстрее заговоришь. ${again} — ` +
        `Men siz bilan ruscha gaplashaman, shunda tezroq gapirib ketasiz. Tushunmasangiz, o'zbekcha tarjima qilib beraman.` +
        (asked?.[1] ? ` Savol: «${asked[1]}»` : ""),
      correction: null,
    };
  }
  const aboutTeacher = /[а-яё]/i.test(last) ? ABOUT_TEACHER.find(([re]) => re.test(last)) : undefined;
  if (aboutTeacher) {
    // Answer briefly, then continue with the next question of the lesson.
    return { reply: `${aboutTeacher[1]} ${nextQuestion(messages, mode, level)}`, correction: null };
  }
  if (NOT_UNDERSTOOD.test(last)) {
    return {
      reply: asked
        ? `Хорошо, ещё раз, медленно: ${asked[0]} — ${asked[1] || "Savolni qayta beraman, sekinroq."}`
        : `Ничего страшного! ${nextQuestion(messages, mode, "A1")}`,
      correction: null,
    };
  }

  // Uzbek answer (Latin script, or Cyrillic from the recognizer): give the
  // Russian version and ask to repeat it.
  const latinUzbek = !!last && !/[а-яё]/i.test(last) && /[a-z]/i.test(last);
  if (latinUzbek || looksUzbekCyrillic(last)) {
    const src = latinUzbek ? last : toLatinUz(last);
    // "salom, mening ismim Bobur" → every known phrase, in order of appearance.
    const hits = LATIN_PHRASES.filter((p) => p.test.test(src)).sort(
      (a, b) => src.search(a.test) - src.search(b.test)
    );
    if (hits.length) {
      // "ismim Bobur" → put the learner's own name in place of «…».
      const name = last.match(/(?:ismim|исмим|my name is)\s+([^\s,.!?]+)/i)?.[1];
      const n = name ? name.charAt(0).toUpperCase() + name.slice(1) : "";
      const withName = (s: string) => (n ? s.replace(/…(\s+[А-ЯЁ])/, `${n}.$1`).replace("…", n) : s);
      const ru = withName(hits.map((h) => h.ru.split(" / ")[0]).join(" "));
      const next = withName(hits[hits.length - 1].next);
      return {
        reply: `По-русски: «${ru}». Повтори, пожалуйста: «${next}»`,
        correction: {
          original: last,
          corrected: ru,
          explanation_uz: `Siz o'zbekcha aytdingiz. Ruschasi: «${ru}». Endi buni ruscha aytib ko'ring.`,
          example_ru: next,
          example_uz: "",
          category: "uzbek_to_russian",
        },
      };
    }
    return {
      reply: `Скажи, пожалуйста, по-русски. ${asked ? asked[0] : ""} — Iltimos, ruscha javob bering.${asked?.[1] ? ` Savol: «${asked[1]}»` : ""}`,
      correction: null,
    };
  }

  const first = await provider.chat(messages, { level });

  if (first.correction) {
    const { before, after, note } = first.correction;
    const corrected = last.toLowerCase().includes(before.toLowerCase())
      ? last.replace(new RegExp(before.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i"), after)
      : after;
    return {
      reply: `Правильно: «${corrected}». ${nextQuestion(messages, mode, level)}`,
      correction: {
        original: last,
        corrected,
        explanation_uz: NOTE_UZ[note] ?? "Bu yerda kichik xato bor — to'g'ri variantga qarang.",
        example_ru: corrected,
        example_uz: "",
        category: "grammar",
      },
    };
  }

  // Short answer ("русский язык") → show the full sentence to say.
  const words = last.split(/\s+/).filter(Boolean).length;
  const full = asked && words <= 3 ? fullSentence(asked[0], last) : null;
  if (full) {
    const q = nextQuestion(messages, mode, level);
    const [qRu, qUz] = q.split(" — ");
    return {
      reply: `Хорошо! Полным предложением: «${full}» ${qRu}${qUz ? ` — To'liq gap bilan javob bering. ${qUz}` : ""}`,
      correction: null,
    };
  }

  // Otherwise: the demo tutor's reaction to what was said, then the next
  // question of this lesson's scenario.
  const firstSentence = first.reply.match(/^[^.!?]*[.!]/)?.[0]?.trim();
  const reaction = firstSentence && !/спросил|у меня всё|у меня все/i.test(firstSentence) ? firstSentence : pick(REACTIONS);
  return { reply: `${reaction} ${nextQuestion(messages, mode, level)}`, correction: null };
}
