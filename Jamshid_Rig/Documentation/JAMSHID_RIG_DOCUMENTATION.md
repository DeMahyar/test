# مستندات فنی سیستم ریگینگ دوبعدی کاراکتر جمشید (Jamshid 2D Skeletal Rig)

## ۱. بررسی تکنولوژی پروژه و انتخاب معماری Rig

بر اساس بررسی پروژه اصلی (React 19 + TypeScript + Vite + HTML5 2D Canvas + کتابخانه فیزیک `planck` برای شبیه‌سازی موتور در مراحل بعدی)، بهترین و سازگارترین معماری برای ریگ دوبعدی جمشید، یک سیستم **2D Forward Kinematics (FK) ماژولار بر پایه JSON و TypeScript** انتخاب شد:

- **ساختار داده استاندارد (JSON Schema)**: جداسازی کامل ساختار اسکلت (`Skeleton/jamshid_skeleton.json`) از تنظیمات اتصال قطعات و Pivotها (`Rig_Config/jamshid_rig_config.json`) و متادیتا (`Metadata/jamshid_rig_bindings.json`).
- **کنترلر مستقل از موتور رندر (`Character_Controller/jamshidRigController.ts`)**: محاسبات سینماتیک مستقیم (FK)، محدودیت زاویه مفاصل (Angle Clamping)، درونیابی نرم حالت‌ها (`lerpPose`) و مدیریت ترتیب لایه‌ها (`Z-Order`) بدون وابستگی به React نوشته شده و مستقیماً در حلقه بازی (Canvas / PixiJS / Planck.js) قابل استفاده است.
- **حفظ کامل فایل‌های مرحله اول**: هیچ‌یک از ۱۹ فایل PNG در پوشه `Jamshid_Character_Assets/` حذف یا بازنویسی نشده‌اند. تنظیمات مقیاس جزئی (`torso_tshirt`، `face`، `hand_left`، `hand_right` و `neck`) صرفاً از طریق `Rig_Config` انجام شده است.

---

## ۲. نتیجه بازرسی خروجی مرحله اول (`Jamshid_Character_Assets/`)

- تمام ۱۹ فایل PNG مستقل در پوشه‌های `Head/`، `Torso/`، `Arms/`، `Hands/`، `Legs/` و `Shoes/` موجود و سالم هستند.
- تمام تصاویر دارای ۴ کانال رنگی RGBA و پس‌زمینه کاملاً شفاف (با حاشیه امن ۱۶ پیکسل) هستند.
- **نکات کالیبراسیون ریگ (بدون تغییر فایل‌های اصلی)**:
  1. عرض آستین‌های کوتاه `torso_tshirt.png` از حلقه آستین `torso_jacket.png` کمی بیشتر بود که با مقیاس `scaleX: 0.64` در `Rig_Config` کاملاً زیر کاپشن چرمی قرار می‌گیرد و فقط بخش جلوی تی‌شرت سفید و زنجیر طلایی نمایان است.
  2. مقیاس قطعات دست (`0.64`)، صورت (`0.68`) و گردن (`0.72`) در `Rig_Config` طوری کالیبره شده‌اند که تناسبات نهایی جمشید دقیقاً مطابق تصویر مرجع باشد.

---

## ۳. ساختار سلسله‌مراتبی ۱۷ استخوان (Bone Hierarchy)

```text
Root (0, 0) — نقطه مرجع کاراکتر روی سطح زمین
└── Pelvis (0, -425) — لگن و مرکز جرم
    ├── Spine (0, -28) — ستون فقرات و تنه
    │   ├── Neck (14, -208) — گردن
    │   │   └── Head (4, -42) — سر [head_base, face, hair]
    │   ├── Left_Shoulder (48, -166) — بازوی چپ (دور)
    │   │   └── Left_Elbow (0, 124) — ساعد چپ
    │   │       └── Left_Wrist (0, 116) — دست چپ
    │   └── Right_Shoulder (-46, -164) — بازوی راست (نزدیک)
    │       └── Right_Elbow (0, 124) — ساعد راست
    │           └── Right_Wrist (0, 116) — دست راست
    ├── Left_Hip (34, 54) — ران چپ (دور)
    │   └── Left_Knee (0, 146) — ساق پای چپ
    │       └── Left_Ankle (0, 142) — کفش چپ
    └── Right_Hip (-30, 56) — ران راست (نزدیک)
        └── Right_Knee (0, 146) — ساق پای راست
            └── Right_Ankle (0, 142) — کفش راست
```

---

## ۴. ترتیب لایه‌بندی (Z-Order) از عقب به جلو

| لایه (Z) | قطعه | استخوان متصل | نقش عمق |
| :---: | :--- | :--- | :--- |
| 01–03 | `arm_left_upper` → `hand_left` → `arm_left_forearm` | `Left_Shoulder / Wrist / Elbow` | دست عقب (پشت تنه) |
| 04–06 | `leg_left_thigh` → `shoe_left` → `leg_left_shin` | `Left_Hip / Ankle / Knee` | پای عقب |
| 07 | `pelvis` | `Pelvis` | لگن مرکزی |
| 08–10 | `neck` → `torso_tshirt` → `torso_jacket` | `Neck / Spine` | گردن، تی‌شرت و کاپشن چرمی |
| 11–13 | `head_base` → `face` → `hair` | `Head` | سر، صورت و مدل موی Mullet |
| 14–16 | `leg_right_thigh` → `shoe_right` → `leg_right_shin` | `Right_Hip / Ankle / Knee` | پای جلو |
| 17–19 | `arm_right_upper` → `hand_right` → `arm_right_forearm` | `Right_Shoulder / Wrist / Elbow` | دست جلو |

---

## ۵. حالت‌های تست اعتبارسنجی (Validation Poses)

هر ۸ حالت استاندارد در `Rig_Config/jamshid_rig_config.json` تعریف شده و در محیط Preview قابل آزمایش هستند:
1. حالت ایستاده طبیعی (`natural_standing`)
2. خم شدن به جلو (`forward_lean`)
3. خم شدن به عقب (`backward_lean`)
4. بالا بردن دست‌ها (`arms_raised`)
5. خم کردن آرنج‌ها (`elbows_bent`)
6. خم کردن زانوها (`knees_bent`)
7. حرکت مستقل دست و پا (`independent_limbs`)
8. چرخش کنترل‌شده تنه و سر (`torso_head_control`)

---

## ۶. آمادگی برای مرحله سوم (سوار شدن روی موتور و انیمیشن)

- استخوان `Pelvis` نقطه اتصال مستقیم به زین موتور خواهد بود.
- `Left_Wrist` و `Right_Wrist` آماده دریافت هدف معکوس (2-Bone IK) برای گرفتن فرمان موتور هستند.
- `Left_Ankle` و `Right_Ankle` آماده قفل شدن روی رکاب موتور هستند و محدودیت‌های زاویه‌ای مفاصل از خم شدن غیرطبیعی آرنج و زانو جلوگیری می‌کنند.
