/**
 * Centralized Persian (fa-IR) localization and Jamshid character dialogue strings
 * for «جمشید موتوری» (Jamshid Rider).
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
  /** Stable clip ID matching `public/assets/audio/voice/<id>.mp3` */
  id: string;
  event: DialogueEventType;
  text: string;
  /** Direction hint used by ElevenLabs TTS when synthesizing voice audio */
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
    subtitle: 'در حال آماده‌سازی گاراژ...',
    ready: 'آماده حرکت!',
    studioCredit: 'گروه بازی‌سازی جمشید',
  },

  nav: {
    ariaLabel: 'منوی اصلی جمشید موتوری',
    roadsTab: 'انتخاب جاده',
    garageTab: 'تعویض موتور / گاراژ',
    garageShortTab: 'گاراژ و ارتقا',
    startRun: 'بزن بریم!',
    back: 'بازگشت',
  },

  roads: {
    sectionTitle: 'انتخاب مسیر و جاده',
    sectionHint: 'مسیری که دوست داری انتخاب کن و گازش رو بگیر',
    selectedRouteBadge: 'مسیر انتخابی',
    selectedBadge: 'انتخاب شده',
    chooseAction: 'انتخاب مسیر',
    unlockAction: 'باز کردن مسیر',
    bestRecordLabel: 'رکورد',
    noRecordYet: 'هنوز رکوردی ثبت نشده',
    meterUnit: 'متر',
    chalus: {
      name: 'جاده چالوس',
      tagline: 'جنگل‌های سرسبز البرز، پیچ‌های باصفا و تپه‌های جون‌دار برای تک‌چرخ',
      surfaceBadge: 'کوهستانی و سرسبز',
      difficultyLabel: 'متعادل',
      signLabel: 'چالوس',
    },
    lut: {
      name: 'کویر لوت',
      tagline: 'تپه‌های طلایی شن، کلوت‌های داغ و پرش‌های هیجان‌انگیز کویری',
      surfaceBadge: 'شنی و پرشیب',
      difficultyLabel: 'چالشی',
      signLabel: 'کویر لوت',
    },
    tehran: {
      name: 'بزرگراه تهران',
      tagline: 'بزرگراه همت در غروب تهران، پل‌های هوایی و رمپ‌های پرسرعت',
      surfaceBadge: 'سرعتی و شهری',
      difficultyLabel: 'پرسرعت',
      signLabel: 'بزرگراه همت تهران',
    },
    forest: {
      name: 'جنگل‌های شمال',
      tagline: 'مسیرهای جنگلی مه آلود، پل‌های چوبی و تپه‌های لغزنده',
      surfaceBadge: 'گل‌آلود و چالشی',
      difficultyLabel: 'حرفه‌ای',
      signLabel: 'جنگل‌های شمال',
    },
  },

  garage: {
    titlePrefix: 'گاراژ جمشید',
    headerTitle: 'گاراژ جمشید • تعویض و تیونینگ موتور',
    headerSubtitle: 'تعویض و تیونینگ موتور',
    tuningHeaderTitle: 'ارتقای تخصصی قطعات (تیونینگ)',
    backToGarage: 'بازگشت به گاراژ',
    tapBikeToTune: 'آماده تیونینگ',
    openTuningBtn: 'تیونینگ و ارتقا',
    bikePreviewAria: 'نمایش موتورسیکلت جمشید روی سکوی گاراژ',
    selectedBikeBadge: 'انتخاب شده',
    selectBikeBtn: 'انتخاب',
    buyBikeBtnPrefix: 'خرید موتور',
    lockedBadge: 'قفل',
    comingSoonBadge: 'قفل (به‌زودی)',
    needMoreCoinsToast: 'سکه کافی نداری!',
    settingsTitle: 'تنظیمات',
    settingsSoundLabel: 'صدای بازی و موتور',
    settingsSoundOn: 'روشن',
    settingsSoundOff: 'خاموش',
    settingsControlsHint: 'با پدال گاز و ترمز یا کلیدهای جهت‌دار کنترل کن.',
    settingsClose: 'بستن',
    maxLevel: 'حداکثر سطح',
    maxBadge: 'حداکثر',
    levelPrefix: 'سطح',
    upgradeAction: 'ارتقا',
    notEnoughCoins: 'سکه کمه',
    coinUnit: 'سکه',
    statLabels: {
      topSpeed: 'سرعت نهایی',
      torque: 'شتاب و گشتاور',
      suspension: 'نرمی کمک‌فنر',
      balance: 'تعادل و کنترل',
    },
    upgrades: {
      engine: {
        label: 'قدرت موتور',
        shortDesc: 'گشتاور و شتاب بیشتر برای سربالایی‌های تند',
        unit: 'نیوتن‌متر',
      },
      suspension: {
        label: 'کمک‌فنر مسابقه‌ای',
        shortDesc: 'فرود نرم‌تر و کنترل بهتر روی دست‌اندازها',
        unitPrefix: 'نرمی',
      },
      tires: {
        label: 'لاستیک آفرود عاج‌دار',
        shortDesc: 'چسبندگی محکم‌تر روی خاک و شن کویر',
        unitPrefix: 'چسبندگی',
      },
      balance: {
        label: 'تعادل و شاسی',
        shortDesc: 'کنترل دقیق‌تر در هوا و تک‌چرخ حرفه‌ای',
        unitPrefix: 'پایداری',
      },
      exhaust: {
        label: 'اگزوز و بوست',
        shortDesc: 'افزایش شتاب آنی و نفس موتور در شیب‌ها',
        unitPrefix: 'شتاب',
      },
      gearbox: {
        label: 'گیربکس و زنجیر',
        shortDesc: 'انتقال قدرت نرم‌تر و کلاچ تقویت‌شده',
        baseLabel: 'کلاچ تقویت‌شده',
        unitPrefix: 'دنده',
      },
    },
  },

  hud: {
    soundMute: 'قطع صدا',
    soundUnmute: 'وصل صدا',
    soundShort: 'صدا',
    settings: 'تنظیمات',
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
    wheeliePopup: 'تک‌چرخ!',
    backflipPopup: 'پشتک!',
    frontflipPopup: 'وارو!',
    airtimePopup: 'پرواز بلند!',
    comboPopup: 'کومبو!',
    newRecordPopup: 'رکورد جدید!',
  },

  pause: {
    title: 'توقف بازی',
    subtitleSuffix: 'گاز و ترمز با پدال‌ها یا کلیدهای جهت‌دار',
    resume: 'ادامه بازی',
    restart: 'شروع مجدد',
    backToGarage: 'بازگشت به گاراژ',
    soundSettings: 'تنظیمات صدا',
  },

  gameOver: {
    eyebrow: 'پایان مسیر',
    outOfFuelTitle: 'بنزین تموم شد!',
    crashedTitle: 'جمشید زمین خورد!',
    newRecordPrefix: 'رکورد جدید در',
    newRecordBadge: 'رکورد جدید!',
    distanceLabel: 'مسافت طی‌شده',
    bestRecordLabel: 'رکورد بهترین مسیر',
    coinsEarnedLabel: 'سکه‌های این دست',
    stuntScoreLabel: 'امتیاز حرکات نمایشی',
    flipsLabel: 'پشتک‌ها',
    wheeliesLabel: 'تک‌چرخ‌ها',
    playAgain: 'شروع مجدد',
    goToGarage: 'بازگشت به گاراژ',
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
