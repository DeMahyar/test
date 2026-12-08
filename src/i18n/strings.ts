/**
 * Centralized Persian (fa-IR) localization and Jamshid character dialogue strings
 * for «جمشید موتوری» (Jamshid Rider).
 *
 * All player-facing UI copy, road metadata, upgrade labels, modals, and voice-synced
 * Jamshid reactions live here to guarantee natural colloquial Iranian Persian,
 * proper ZWNJ (نیم‌فاصله) typography, and zero scattered hardcoded strings.
 */

export type DialogueEventType =
  | 'start'
  | 'wheelie'
  | 'coin'
  | 'crash'
  | 'game_over'
  | 'record'
  | 'upgrade';

export interface JamshidDialogueLine {
  /** Stable clip ID matching `public/assets/audio/voice/<id>.wav` */
  id: string;
  event: DialogueEventType;
  text: string;
  /** Direction hint used by Gemini 3.8 TTS when synthesizing voice audio */
  voiceStyle: string;
}

export const APP_STRINGS = {
  brand: {
    fullTitle: 'جمشید موتوری',
    firstWord: 'جمشید',
    secondWord: 'موتوری',
    metaDescription:
      'جمشید موتوری — بازی موتورسواری دوبعدی ایرانی در جاده چالوس و کویر لوت با گاراژ تیونینگ، تک‌چرخ و دیالوگ‌های فارسی جمشید.',
    ogDescription:
      'با جمشید موتوری بزن به دل جاده چالوس و کویر لوت، تک‌چرخ بزن و موتورت رو تیونینگ کن!',
  },

  loading: {
    subtitle: 'در حال گرم کردن موتور جمشید...',
    ready: 'آماده حرکت!',
  },

  nav: {
    ariaLabel: 'منوی اصلی جمشید موتوری',
    roadsTab: 'انتخاب جاده',
    garageTab: 'گاراژ و ارتقا',
    startRun: 'بزن بریم!',
  },

  roads: {
    sectionTitle: 'کدوم جاده رو بریم؟',
    sectionHint: 'مسیری که دوست داری انتخاب کن و گازش رو بگیر',
    selectedBadge: 'مسیر انتخابی',
    chooseAction: 'انتخاب این جاده',
    bestRecordLabel: 'بهترین رکورد',
    noRecordYet: 'هنوز رکوردی ثبت نشده',
    meterUnit: 'متر',
    chalus: {
      name: 'جاده چالوس',
      tagline: 'جنگل‌های سرسبز البرز، پیچ‌های باصفا و تپه‌های جون‌دار برای تک‌چرخ',
      surfaceBadge: 'کوهستانی و سرسبز',
      difficultyLabel: 'متعادل',
    },
    lut: {
      name: 'کویر لوت',
      tagline: 'تپه‌های طلایی شن، کلوت‌های داغ و پرش‌های هیجان‌انگیز کویری',
      surfaceBadge: 'شنی و پرشیب',
      difficultyLabel: 'چالشی',
    },
  },

  garage: {
    titlePrefix: 'گاراژ جمشید',
    bikePreviewAria: 'پیش‌نمایش جمشید روی موتورسیکلت در گاراژ',
    maxLevel: 'فول آپشن!',
    maxBadge: 'حداکثر',
    upgradeAction: 'ارتقا بده',
    notEnoughCoins: 'سکه کم داری',
    coinUnit: 'سکه',
    upgrades: {
      engine: {
        label: 'قدرت موتور',
        shortDesc: 'گشتاور و شتاب بیشتر برای بالا رفتن از سربالایی‌های تند',
        unit: 'نیوتن‌متر',
      },
      suspension: {
        label: 'کمک‌فنر',
        shortDesc: 'فرود نرم‌تر و کنترل بهتر روی دست‌اندازهای جاده',
        unitPrefix: 'نرمی',
      },
      tires: {
        label: 'لاستیک و چسبندگی',
        shortDesc: 'چسبندگی محکم‌تر روی آسفالت، خاک و شن‌های کویر',
        unitPrefix: 'اصطکاک',
      },
      balance: {
        label: 'تعادل و شاسی',
        shortDesc: 'حفظ تعادل دقیق‌تر در هوا و تک‌چرخ‌های حرفه‌ای‌تر',
        unitPrefix: 'تعادل',
      },
    },
  },

  hud: {
    soundMute: 'قطع صدا',
    soundUnmute: 'وصل صدا',
    soundShort: 'صدا',
    restart: 'شروع مجدد',
    restartShort: 'مجدد',
    garage: 'بازگشت به گاراژ',
    garageShort: 'گاراژ',
    pause: 'توقف بازی',
    pauseShort: 'توقف',
    brake: 'ترمز',
    gas: 'گاز',
    speedometer: 'سرعت‌سنج',
    kmhShort: 'کم/س',
    recordPrefix: 'رکورد',
    fuelRefilled: 'باک پر شد!',
    outOfFuelAlert: 'بنزین ته کشید!',
    secondsUnit: 'ثانیه',
    driverDownAlert: 'کله کردی!',
    wheeliePopup: 'تک‌چرخ!',
    backflipPopup: 'پشتک!',
    frontflipPopup: 'وارو!',
    airtimePopup: 'پرواز!',
    newRecordPopup: 'رکورد جدید!',
  },

  pause: {
    title: 'توقف بازی',
    subtitleSuffix: 'گاز و ترمز با پدال‌ها یا کلیدهای جهت‌دار',
    resume: 'ادامه مسیر',
    restart: 'شروع از اول',
    backToGarage: 'بازگشت به گاراژ',
  },

  gameOver: {
    eyebrow: 'پایان مسیر',
    outOfFuelTitle: 'بنزین تموم شد!',
    crashedTitle: 'جمشید زمین خورد!',
    newRecordPrefix: 'رکورد جدید در',
    distanceLabel: 'مسافت طی‌شده',
    coinsEarnedLabel: 'سکه این دست',
    flipsLabel: 'پشتک‌ها',
    wheeliesLabel: 'تک‌چرخ‌ها',
    playAgain: 'یه دست دیگه!',
    goToGarage: 'برو به گاراژ',
  },
} as const;

export const JAMSHID_DIALOGUES: Record<DialogueEventType, JamshidDialogueLine[]> = {
  start: [
    {
      id: 'start_01',
      event: 'start',
      text: 'بزن بریم که جاده منتظرمونه!',
      voiceStyle: 'Upbeat, energetic, warm charismatic Iranian young man starting a motorcycle ride',
    },
    {
      id: 'start_02',
      event: 'start',
      text: 'یا علی! گازش رو بگیر بریم جلو!',
      voiceStyle: 'Cheerful, confident, playful colloquial Persian rider energy',
    },
  ],
  wheelie: [
    {
      id: 'wheelie_01',
      event: 'wheelie',
      text: 'ایول! این بود یه تک‌چرخ مشتی!',
      voiceStyle: 'Thrilled, proud, laughing slightly while pulling a cool motorcycle wheelie',
    },
    {
      id: 'wheelie_03',
      event: 'wheelie',
      text: 'بنازم به این تعادل، دمت گرم!',
      voiceStyle: 'Admiring, upbeat colloquial Tehran slang excitement',
    },
  ],
  coin: [
    {
      id: 'coin_01',
      event: 'coin',
      text: 'جونم سکه! جیبمون پر شد!',
      voiceStyle: 'Happy, quick lighthearted chuckle collecting coins',
    },
    {
      id: 'coin_02',
      event: 'coin',
      text: 'به به! خرج تیونینگ در اومد!',
      voiceStyle: 'Playful, pleased Iranian casual remark',
    },
    {
      id: 'coin_03',
      event: 'coin',
      text: 'اینم از این! بریز تو دخل!',
      voiceStyle: 'Quick, witty, upbeat colloquial Persian voice',
    },
  ],
  crash: [
    {
      id: 'crash_01',
      event: 'crash',
      text: 'آخ! کمرم شکست بابا!',
      voiceStyle: 'Comical, surprised groan after tumbling off a motorcycle, lighthearted not dark',
    },
    {
      id: 'crash_02',
      event: 'crash',
      text: 'وای وای! با کله رفتم تو خاک!',
      voiceStyle: 'Funny, breathless Iranian exclamation after a silly crash',
    },
    {
      id: 'crash_04',
      event: 'crash',
      text: 'آخ آخ! این یکی دیگه خیلی محکم بود!',
      voiceStyle: 'Wincing but humorous colloquial Persian reaction to a tumble',
    },
  ],
  game_over: [
    {
      id: 'game_over_03',
      event: 'game_over',
      text: 'با یه ذره تیونینگ، این تپه رو قورت می‌دیم!',
      voiceStyle: 'Playful, optimistic mechanic-biker voice',
    },
  ],
  record: [
    {
      id: 'record_03',
      event: 'record',
      text: 'ترکوندیم! اسم جمشید رفت صدر جدول!',
      voiceStyle: 'Ecstatic, energetic Iranian victory shout',
    },
  ],
  upgrade: [
    {
      id: 'upgrade_02',
      event: 'upgrade',
      text: 'دستت درد نکنه! عجب حالی پیدا کرد!',
      voiceStyle: 'Grateful, enthusiastic colloquial Iranian voice',
    },
    {
      id: 'upgrade_03',
      event: 'upgrade',
      text: 'به به! حالا جاده خودش کنار می‌ره!',
      voiceStyle: 'Confident, playful, grinning Iranian motorcycle enthusiast',
    },
  ],
};

export const ALL_JAMSHID_DIALOGUE_LINES: JamshidDialogueLine[] = (
  Object.values(JAMSHID_DIALOGUES) as JamshidDialogueLine[][]
).flat();
