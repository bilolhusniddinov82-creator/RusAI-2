// The nine speaking scenarios of the AI Speaking Teacher. Shared by the
// client (mode picker, fallback opening line) and the server (the teacher's
// instructions), so a scenario is defined in exactly one place.

export const SPEAKING_MODE_IDS = [
  "free",
  "daily",
  "intro",
  "shopping",
  "restaurant",
  "travel",
  "family",
  "interview",
  "grammar",
] as const;

export type SpeakingModeId = (typeof SPEAKING_MODE_IDS)[number];

export interface SpeakingMode {
  id: SpeakingModeId;
  titleUz: string;
  titleRu: string;
  descUz: string;
  /** What the teacher should practise in this scenario (goes into the AI instructions). */
  scenario: string;
  /** First line of the lesson when the browser voice (fallback) is used. */
  openingRu: string;
  openingUz: string;
}

export const SPEAKING_MODES: SpeakingMode[] = [
  {
    id: "intro",
    titleUz: "Tanishuv",
    titleRu: "Знакомство",
    descUz: "Ism, yosh, qayerdan ekaningiz, kasbingiz",
    scenario:
      "Getting to know each other: name, age, where the student is from, where they live, what they do, languages they speak. Practise «Меня зовут…», «Я из…», «Мне … лет».",
    openingRu: "Привет! Меня зовут Анна. Как тебя зовут?",
    openingUz: "Salom! Mening ismim Anna. Ismingiz nima?",
  },
  {
    id: "daily",
    titleUz: "Kundalik hayot",
    titleRu: "Повседневная жизнь",
    descUz: "Kun tartibi, uy, ish va dam olish",
    scenario:
      "Daily routine: waking up, breakfast, work or study, free time, evening. Practise present-tense verbs (встаю, завтракаю, работаю) and time expressions (утром, днём, вечером, в 8 часов).",
    openingRu: "Привет! Давай поговорим о твоём дне. Во сколько ты обычно встаёшь?",
    openingUz: "Salom! Kuningiz haqida gaplashamiz. Odatda soat nechada turasiz?",
  },
  {
    id: "family",
    titleUz: "Oila",
    titleRu: "Семья",
    descUz: "Oila a'zolari, ularning ismi va kasbi",
    scenario:
      "Family: family members, their names, ages and jobs, «у меня есть брат/сестра», possessives (мой, моя, мои).",
    openingRu: "Привет! Расскажи мне о своей семье. У тебя есть брат или сестра?",
    openingUz: "Salom! Oilangiz haqida aytib bering. Akangiz yoki opangiz bormi?",
  },
  {
    id: "shopping",
    titleUz: "Do'konda",
    titleRu: "В магазине",
    descUz: "Narx so'rash, xarid qilish, o'lcham va rang",
    scenario:
      "Role-play in a shop: the teacher is the shop assistant. Practise «Сколько стоит…?», «Дайте, пожалуйста…», numbers and prices in рубли/сумы, colours and sizes.",
    openingRu: "Здравствуйте! Добро пожаловать в магазин. Что вы хотите купить?",
    openingUz: "Assalomu alaykum! Do'konga xush kelibsiz. Nima sotib olmoqchisiz?",
  },
  {
    id: "restaurant",
    titleUz: "Restoranda",
    titleRu: "В ресторане",
    descUz: "Taom buyurtma qilish, menyu, hisob",
    scenario:
      "Role-play in a café or restaurant: the teacher is the waiter. Practise ordering (Я буду…, Можно…?), food and drink words, asking for the bill (Счёт, пожалуйста).",
    openingRu: "Добрый день! Вот меню. Что вы будете пить?",
    openingUz: "Xayrli kun! Mana menyu. Nima ichasiz?",
  },
  {
    id: "travel",
    titleUz: "Sayohat",
    titleRu: "Путешествие",
    descUz: "Aeroport, vokzal, mehmonxona, yo'l so'rash",
    scenario:
      "Travel situations: airport, train station, hotel check-in, asking for directions. Practise «Где находится…?», «Мне нужен билет до…», motion verbs (еду, иду, лечу) at a beginner level.",
    openingRu: "Привет! Представь, что ты в аэропорту в Москве. Куда ты летишь?",
    openingUz: "Salom! Tasavvur qiling, siz Moskva aeroportidasiz. Qayerga uchyapsiz?",
  },
  {
    id: "free",
    titleUz: "Erkin suhbat",
    titleRu: "Свободный разговор",
    descUz: "Istalgan mavzuda tabiiy suhbat",
    scenario:
      "Free conversation on topics the student likes: hobbies, weather, food, plans, films, sport. Follow the student's interests but keep the language at their level.",
    openingRu: "Привет! О чём ты хочешь поговорить сегодня?",
    openingUz: "Salom! Bugun nima haqida gaplashmoqchisiz?",
  },
  {
    id: "grammar",
    titleUz: "Grammatik suhbat",
    titleRu: "Грамматика в разговоре",
    descUz: "Bitta grammatik mavzuni suhbatda mashq qilish",
    scenario:
      "Grammar through conversation. Pick ONE structure suited to the level and practise it with many short questions: A1 — «у меня есть», present tense of -ать/-ить verbs, prepositional case after в/на (в Ташкенте); A2 — past tense with gender (был/была), accusative case. Briefly say which structure you practise (in Uzbek) at the start.",
    openingRu: "Привет! Сегодня мы тренируем фразу «У меня есть». Что у тебя есть дома?",
    openingUz: "Salom! Bugun «У меня есть» (menda bor) iborasini mashq qilamiz. Uyingizda nima bor?",
  },
  {
    id: "interview",
    titleUz: "Ish suhbati",
    titleRu: "Собеседование",
    descUz: "Ishga kirish suhbati: tajriba va ko'nikmalar",
    scenario:
      "Role-play a simple job interview: the teacher is a friendly employer. Ask about name, profession, experience, skills, why the student wants this job. Keep questions short and level-appropriate; use «вы».",
    openingRu: "Здравствуйте! Спасибо, что пришли. Расскажите, пожалуйста, кем вы работаете?",
    openingUz: "Assalomu alaykum! Kelganingiz uchun rahmat. Iltimos, kim bo'lib ishlaysiz?",
  },
];

export function getSpeakingMode(id: string | null | undefined): SpeakingMode {
  return SPEAKING_MODES.find((m) => m.id === id) ?? SPEAKING_MODES[0];
}

/** Suggested order for a beginner; used to recommend the next lesson. */
export const BEGINNER_PATH: SpeakingModeId[] = [
  "intro",
  "daily",
  "family",
  "shopping",
  "restaurant",
  "travel",
  "free",
  "grammar",
  "interview",
];
