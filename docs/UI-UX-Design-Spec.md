# DeviceLink — UI/UX Design Specification
## Phase 2: Complete Design System & Screen Map

> **Version:** 1.0  
> **Platform:** Android + Windows  
> **Stack:** Jetpack Compose (Android) · React + Tauri (Windows)  
> **Role:** Senior UI/UX Designer + Design System Architect

---

## تحليل المرحلة الأولى

### متطلبات MVP
| الوظيفة | الأولوية |
|---|---|
| اكتشاف الأجهزة عبر mDNS | ضرورية |
| اقتران QR / كود | ضرورية |
| إرسال واستقبال الملفات | ضرورية |
| Progress واضح أثناء النقل | ضرورية |
| إيقاف / استئناف / إلغاء النقل | ضرورية |
| سجل عمليات النقل | مهمة |
| إعدادات الأمان والأجهزة الموثوقة | مهمة |

### المستخدم المستهدف
- **مبتدئ:** يريد نقل ملف سريعاً بدون تعقيد.
- **متقدم:** يريد التحكم الكامل، الإعدادات، والأمان.
- **السياق:** الشبكة المحلية Wi-Fi، بدون إنترنت خارجي.

### القيود التقنية التي تؤثر على التصميم
1. **mDNS:** الاكتشاف قد يستغرق 2–5 ثوانٍ → يجب إظهار Loading واضح.
2. **TLS mTLS:** الاتصال الأول يحتاج تبادل مفاتيح → يجب شاشة قبول واضحة.
3. **TCP Chunks:** النقل يحدث في chunks → Progress يُحدَّث تدريجياً.
4. **Pause/Resume:** يجب أن يكون Pause/Resume ظاهراً دائماً أثناء النقل.
5. **لا خادم خارجي:** لا يوجد Login/Account، التعريف بالجهاز فقط.

### User Flows الأساسية
1. First Connection → Onboarding → Home → Add Device → QR/Scan → Accept → Connected
2. Send File → Pick Files → Choose Device → Confirm → Transfer → Done
3. Receive File → Notification → Accept → Transfer → Done
4. Failed Transfer → Error Screen → Retry / Cancel
5. Settings → Trusted Devices → Security

---

# 1. Design Direction

## الهوية البصرية

**الكلمات المفتاحية:** Swift · Secure · Simple · Seamless

**الأسلوب:**
- **Modern Minimal** — لا عناصر زائدة، كل شيء له غرض.
- **Tech-Forward** — يشعر المستخدم أنه يستخدم أداة احترافية.
- **Warm & Approachable** — ليس بارداً أو معقداً.
- **State-First Design** — كل شاشة تعبر بوضوح عن الحالة الحالية.

**المبدأ الأساسي:** المستخدم يجب أن يعرف في أي لحظة:
1. هل الجهاز متصل؟
2. ما الذي يحدث الآن؟
3. ما الخطوة التالية؟

---

# 2. Design System

## 2.1 Color System

### Palette الأساسي

```
Brand Blue:     #2563EB   (Primary)
Brand Dark:     #1D4ED8   (Primary Hover)
Brand Light:    #DBEAFE   (Primary Surface)

Teal Accent:    #0D9488   (Secondary)
Teal Light:     #CCFBF1   (Secondary Surface)
```

### Semantic Colors

| Token | Light Mode | Dark Mode | الاستخدام |
|---|---|---|---|
| `color-primary` | #2563EB | #3B82F6 | Buttons، Links، Active States |
| `color-primary-hover` | #1D4ED8 | #2563EB | Hover على Primary |
| `color-secondary` | #0D9488 | #14B8A6 | Secondary Actions، Tags |
| `color-bg` | #F8FAFC | #0F172A | خلفية الشاشة |
| `color-surface` | #FFFFFF | #1E293B | Cards، Dialogs، Modals |
| `color-surface-2` | #F1F5F9 | #334155 | Surface داخل Surface |
| `color-border` | #E2E8F0 | #334155 | Dividers، Outlines |
| `color-text-primary` | #0F172A | #F1F5F9 | النصوص الرئيسية |
| `color-text-secondary` | #64748B | #94A3B8 | النصوص الثانوية، التوضيحية |
| `color-text-disabled` | #CBD5E1 | #475569 | العناصر المعطلة |
| `color-success` | #16A34A | #22C55E | Completed، Connected |
| `color-success-bg` | #DCFCE7 | #14532D | خلفية Success |
| `color-warning` | #D97706 | #F59E0B | تحذيرات، Slow Connection |
| `color-warning-bg` | #FEF3C7 | #451A03 | خلفية Warning |
| `color-error` | #DC2626 | #EF4444 | Failed، Errors |
| `color-error-bg` | #FEE2E2 | #450A0A | خلفية Error |
| `color-info` | #0284C7 | #38BDF8 | معلومات عامة |
| `color-info-bg` | #E0F2FE | #0C4A6E | خلفية Info |

### Status Colors (للأجهزة والنقل)

```
Online:         color-success       #16A34A / #22C55E
Transferring:   color-primary       #2563EB / #3B82F6
Paused:         color-warning       #D97706 / #F59E0B
Offline:        color-text-disabled #CBD5E1 / #475569
Error:          color-error         #DC2626 / #EF4444
```

---

## 2.2 Typography

**Font Family الرئيسي:** `Inter` (Latin) + `IBM Plex Sans Arabic` (عربي)  
**سبب الاختيار:** Inter قابل للقراءة جداً على الشاشات الصغيرة، ومتوفر مجاناً وله دعم ممتاز في Compose وCSS.

### Type Scale

| Token | Size | Weight | Line Height | الاستخدام |
|---|---|---|---|---|
| `type-display` | 28sp/28px | 700 Bold | 1.25 | عناوين رئيسية كبيرة |
| `type-h1` | 24sp/24px | 700 Bold | 1.30 | Page Titles |
| `type-h2` | 20sp/20px | 600 SemiBold | 1.35 | Section Headers |
| `type-h3` | 16sp/16px | 600 SemiBold | 1.40 | Card Titles |
| `type-body-lg` | 16sp/16px | 400 Regular | 1.50 | Body رئيسي |
| `type-body` | 14sp/14px | 400 Regular | 1.50 | Body عادي |
| `type-body-sm` | 13sp/13px | 400 Regular | 1.45 | نصوص ثانوية |
| `type-label` | 12sp/12px | 500 Medium | 1.40 | Labels، Tags |
| `type-caption` | 11sp/11px | 400 Regular | 1.35 | Captions، Timestamps |
| `type-btn-lg` | 16sp/16px | 600 SemiBold | 1.25 | Large Buttons |
| `type-btn` | 14sp/14px | 600 SemiBold | 1.25 | Normal Buttons |
| `type-btn-sm` | 13sp/13px | 500 Medium | 1.25 | Small Buttons، Chips |
| `type-mono` | 14sp/14px | 400 Regular | 1.50 | Codes، IPs |

---

## 2.3 Spacing System

نظام **8px Base Grid**:

| Token | Value | الاستخدام |
|---|---|---|
| `space-1` | 4px | Minimal gaps |
| `space-2` | 8px | Tight spacing داخل Component |
| `space-3` | 12px | Between elements داخل Card |
| `space-4` | 16px | Standard padding |
| `space-5` | 20px | Medium gaps |
| `space-6` | 24px | Section spacing |
| `space-8` | 32px | Large gaps |
| `space-10` | 40px | Section headers |
| `space-12` | 48px | Page sections |
| `space-16` | 64px | Major spacing |

**قواعد:**
- Padding داخل Cards: `space-4` (16px)
- Padding الشاشات: `space-4` (16px) على الهاتف، `space-6` (24px) على Desktop
- Gap بين Cards: `space-3` (12px)
- Gap بين Sections: `space-6` (24px)

---

## 2.4 Corner Radius

| Token | Value | الاستخدام |
|---|---|---|
| `radius-sm` | 4px | Tags، Badges، Chips الصغيرة |
| `radius-md` | 8px | Buttons، Inputs |
| `radius-lg` | 12px | Cards، BottomSheets |
| `radius-xl` | 16px | Dialogs، Large Cards |
| `radius-2xl` | 24px | QR Container، Feature Cards |
| `radius-full` | 9999px | FABs، Avatars، Status Dots |

---

## 2.5 Shadows

```
shadow-sm:   0 1px 3px rgba(0,0,0,0.08), 0 1px 2px rgba(0,0,0,0.04)
shadow-md:   0 4px 6px rgba(0,0,0,0.07), 0 2px 4px rgba(0,0,0,0.04)
shadow-lg:   0 10px 15px rgba(0,0,0,0.08), 0 4px 6px rgba(0,0,0,0.04)
shadow-xl:   0 20px 25px rgba(0,0,0,0.08), 0 8px 10px rgba(0,0,0,0.04)
```

**قواعد الاستخدام:**
- Cards على Background: `shadow-sm`
- Dialogs / BottomSheets: `shadow-xl`
- Buttons في Hover: `shadow-md`
- Dark Mode: تقليل Opacity إلى النصف أو استخدام Border بدلاً من Shadow

---

## 2.6 Icons

**Library:** Lucide Icons  
**سبب الاختيار:** Consistent stroke width، مفتوحة المصدر، متوفرة لـ Compose وReact.

**قواعد الاستخدام:**

| الموضع | الحجم | Stroke Width |
|---|---|---|
| Navigation | 24dp/24px | 2px |
| داخل Buttons | 20dp/20px | 2px |
| في Cards | 20dp/20px | 1.5px |
| Status Indicators | 16dp/16px | 2px |
| Large Feature Icons | 48dp/48px | 1.5px |

**أيقونات أساسية للمشروع:**

```
wifi              → اتصال Wi-Fi
bluetooth         → اتصال Bluetooth
monitor           → جهاز Windows
smartphone        → جهاز Android
send              → إرسال
download          → استقبال
folder-open       → اختيار ملفات
file              → ملف عام
image             → صورة
video             → فيديو
music             → صوت
archive           → ضغط/أرشيف
code-2            → ملف كود
check-circle      → نجاح/مكتمل
x-circle          → فشل/خطأ
alert-triangle    → تحذير
clock             → قيد الانتظار/تاريخ
pause-circle      → إيقاف مؤقت
play-circle       → استئناف
x                 → إلغاء
qr-code           → QR
search            → بحث
settings          → إعدادات
shield            → أمان
plus              → إضافة جهاز
refresh-cw        → إعادة المحاولة
trash-2           → حذف
info              → معلومات
chevron-right     → سهم التنقل
```

---

# 3. Android UI — Screen Map

## 3.1 Splash Screen

```
┌─────────────────────────┐
│                         │
│                         │
│          ████           │
│         ██████          │
│        ████████         │  ← Logo: شكل هندسي مبسط يجمع بين
│         ██████          │    مربع وخطوط ربط (يمثل الأجهزة المرتبطة)
│          ████           │
│                         │
│      DeviceLink         │  ← type-h1, color-text-primary
│                         │
│       ── ●● ──          │  ← Dot Loading Indicator (3 نقاط متحركة)
│                         │
└─────────────────────────┘
bg: color-bg
Duration: 1.5s ثم Transition إلى Onboarding أو Home
```

**Behavior:**
- أول تشغيل → Onboarding
- تشغيل عادي → Home مباشرة (بعد 1.5s)
- الـ Logo يظهر بـ Fade + Scale In

---

## 3.2 Onboarding (3 شاشات)

### Onboarding 1 — Connect

```
┌─────────────────────────┐
│                         │
│    ┌───┐     ┌───┐      │
│    │ 📱│─────│ 💻│      │  ← Illustration: هاتف وكمبيوتر متصلان
│    └───┘     └───┘      │    بخط متحرك
│                         │
│   اربط أجهزتك          │  ← type-h2, center
│                         │
│  صل هاتفك بجهاز        │
│  الكمبيوتر عبر         │  ← type-body, color-text-secondary, center
│  شبكة Wi-Fi المحلية    │
│                         │
│  ● ○ ○                  │  ← Page Indicators
│                         │
│  ┌─────────────────┐    │
│  │      Next       │    │  ← Primary Button
│  └─────────────────┘    │
│                         │
│        Skip             │  ← Text Button, color-text-secondary
└─────────────────────────┘
```

### Onboarding 2 — Send

```
┌─────────────────────────┐
│                         │
│    ┌──────────────┐     │
│    │  📁 → → → 💻│     │  ← Animation: ملفات تتحرك
│    └──────────────┘     │
│                         │
│   أرسل الملفات          │
│   بسرعة                 │
│                         │
│  صور، فيديوهات،         │
│  مستندات — كل شيء       │
│  بضغطة واحدة           │
│                         │
│  ○ ● ○                  │
│                         │
│  ┌─────────────────┐    │
│  │      Next       │    │
│  └─────────────────┘    │
│        Skip             │
└─────────────────────────┘
```

### Onboarding 3 — Receive

```
┌─────────────────────────┐
│                         │
│    ┌──────────────┐     │
│    │  💻 → → → 📱│     │
│    └──────────────┘     │
│                         │
│  استقبل الملفات         │
│  بسهولة                 │
│                         │
│  اقبل أو ارفض أي ملف   │
│  قادم في أي وقت         │
│                         │
│  ○ ○ ●                  │
│                         │
│  ┌─────────────────┐    │
│  │   Get Started   │    │  ← Primary Button (أكثر إبرازاً)
│  └─────────────────┘    │
│                         │
└─────────────────────────┘
```

---

## 3.3 Home Screen (الشاشة الرئيسية)

```
┌─────────────────────────┐
│ DeviceLink       🔔  ⚙ │  ← TopBar: App Name + Icons
├─────────────────────────┤
│                         │
│  ┌─────────────────────┐│
│  │  ● متصل             ││  ← Connection Status Card
│  │                     ││    bg: color-success-bg
│  │  MOT-PC             ││    border-left: 4px color-success
│  │  Windows 11         ││
│  │  192.168.1.5        ││  ← IP مخفي بشكل افتراضي، يمكن إظهاره
│  └─────────────────────┘│
│                         │
│  ┌─────────┐ ┌─────────┐│
│  │  ↑      │ │  ↓      ││  ← Quick Action Buttons
│  │  إرسال  │ │استقبال  ││    FAB-style, كبيرة وواضحة
│  └─────────┘ └─────────┘│
│                         │
│  الأجهزة المتوفرة  ⊕   │  ← Section Title + Add Button
│                         │
│  ┌─────────────────────┐│
│  │ 💻 MOT-PC  ● Online ││  ← Device Card
│  │    Windows 11       ││
│  └─────────────────────┘│
│  ┌─────────────────────┐│
│  │ 📱 Galaxy S23 ○ Off ││
│  │    Android 14       ││
│  └─────────────────────┘│
│                         │
│  آخر عمليات النقل       │  ← Section Title
│                         │
│  📷 photos.zip    ✓     │  ← Transfer Row: Icon + Name + Status
│  🎬 video.mp4     ✓     │
│  📄 project.zip   ✗     │
│                         │
│  عرض الكل              │  ← Text Link
├─────────────────────────┤
│  🏠       📋      ⚙    │  ← Bottom Navigation
│ Home   History  Settings│
└─────────────────────────┘
```

**حالات Home:**

```
[لا يوجد اتصال]
┌─────────────────────────┐
│  ○ غير متصل             │  bg: color-surface-2
│                         │  border-left: 4px color-text-disabled
│  لا يوجد جهاز متصل     │
│  [ + إضافة جهاز ]       │
└─────────────────────────┘

[جاري البحث]
┌─────────────────────────┐
│  ⟳ جاري البحث...        │  Animated spinner
└─────────────────────────┘
```

---

## 3.4 Device Discovery

```
┌─────────────────────────┐
│ ←  إضافة جهاز          │  ← TopBar مع Back
├─────────────────────────┤
│                         │
│  [ 🔍 بحث عن أجهزة ]   │  ← SearchBar
│                         │
│  الأجهزة الموجودة       │
│  على الشبكة             │
│                         │
│  ┌─────────────────────┐│
│  │ 💻 MOT-PC           ││  ← Device Card
│  │    Windows 11       ││
│  │    ● متاح           ││
│  │                [ ← ]││  ← زر الاتصال
│  └─────────────────────┘│
│  ┌─────────────────────┐│
│  │ 💻 DESKTOP-XYZ      ││
│  │    Windows 10       ││
│  │    ○ غير متاح       ││
│  └─────────────────────┘│
│                         │
│  ┌─────────────────────┐│
│  │  ⊞  مسح QR Code     ││  ← Secondary Button
│  └─────────────────────┘│
│  ┌─────────────────────┐│
│  │  # إدخال كود يدوي   ││  ← Outlined Button
│  └─────────────────────┘│
│                         │
│  ⟳ البحث مرة أخرى      │  ← Text Button + Spinner
└─────────────────────────┘
```

**حالة Empty:**
```
┌─────────────────────────┐
│                         │
│       🔍                │  ← Large Icon
│                         │
│  لا توجد أجهزة         │
│                         │
│  تأكد أن الأجهزة       │
│  متصلة بنفس شبكة        │
│  Wi-Fi                  │
│                         │
│  ┌─────────────────┐    │
│  │   البحث مرة أخرى│    │
│  └─────────────────┘    │
│                         │
│  أو مسح QR Code         │
└─────────────────────────┘
```

---

## 3.5 QR Pairing Screen

### الجهاز المضيف (يعرض QR)

```
┌─────────────────────────┐
│ ←  ربط جهاز جديد       │
├─────────────────────────┤
│                         │
│  امسح هذا الكود         │
│  بالجهاز الآخر          │
│                         │
│  ┌─────────────────────┐│
│  │ ▓▓▓░░▓░▓▓░░░░▓░░▓▓ ││
│  │ ░▓░░▓░░░▓░▓▓░░▓░▓░ ││  ← QR Code
│  │ ▓░▓▓░░▓░░░▓░░▓▓░▓░ ││    radius-2xl Container
│  │ ░░░▓▓░▓░░▓░▓░▓░▓▓░ ││    bg: white دائماً
│  │ ▓▓░░░▓░▓▓░░░░▓░░▓▓ ││    padding: space-6
│  └─────────────────────┘│
│                         │
│         أو              │
│                         │
│  كود الاقتران:          │
│  ┌─────────────────────┐│
│  │   A3F7 - 9K2M       ││  ← Mono Font, type-h2, center
│  │                  📋 ││  ← Copy Button
│  └─────────────────────┘│
│                         │
│  ⟳ بانتظار الجهاز...   │  ← Subtle Spinner + Text
│                         │
│  ينتهي الصلاحية خلال    │
│  4:32                   │  ← Countdown Timer
│                         │
│  ┌─────────────────┐    │
│  │    تجديد الكود   │    │  ← Text Button
│  └─────────────────┘    │
└─────────────────────────┘
```

### الجهاز الضيف (يمسح QR)

```
┌─────────────────────────┐
│ ←  مسح QR Code          │
├─────────────────────────┤
│                         │
│  ┌─────────────────────┐│
│  │                     ││
│  │   [  CAMERA VIEW  ] ││  ← Camera Viewfinder
│  │                     ││
│  │     ┌─────────┐     ││  ← Scanning Frame
│  │     │         │     ││    Animated Corners
│  │     │         │     ││
│  │     └─────────┘     ││
│  │                     ││
│  └─────────────────────┘│
│                         │
│  وجّه الكاميرا نحو      │
│  QR Code في الجهاز      │  ← type-body, center
│  الآخر                  │
│                         │
│  ────── أو ──────       │
│                         │
│  [ إدخال الكود يدوياً ] │
└─────────────────────────┘
```

### شاشة قبول الاتصال

```
┌─────────────────────────┐
│                         │
│                         │
│  ┌─────────────────────┐│
│  │                     ││
│  │       طلب اتصال     ││  ← Dialog / BottomSheet
│  │                     ││
│  │    💻               ││
│  │    MOT-PC           ││  ← اسم الجهاز الطالب
│  │    Windows 11       ││
│  │                     ││
│  │  يريد الاتصال       ││
│  │  بجهازك             ││
│  │                     ││
│  │ ┌────────┐┌────────┐││
│  │ │ قبول  ││  رفض   │││  ← Success + Error Colors
│  │ └────────┘└────────┘││
│  │                     ││
│  │ ☑ ثق في هذا الجهاز  ││  ← Checkbox للأجهزة الموثوقة
│  └─────────────────────┘│
│                         │
└─────────────────────────┘
```

---

## 3.6 Connected Device Screen

```
┌─────────────────────────┐
│ ←  MOT-PC               │
├─────────────────────────┤
│                         │
│  ┌─────────────────────┐│
│  │ 💻                  ││
│  │ MOT-PC              ││  ← اسم الجهاز، type-h2
│  │ Windows 11          ││  ← type-body-sm, color-text-secondary
│  │                     ││
│  │ ● متصل              ││  ← Status Badge: Green
│  │ 28.4 MB/s           ││  ← Connection Speed
│  └─────────────────────┘│
│                         │
│  ┌─────────┐ ┌─────────┐│
│  │    ↑    │ │    ↓    ││
│  │  إرسال  │ │استقبال  ││  ← Primary Actions
│  └─────────┘ └─────────┘│
│                         │
│  ─────────────────────  │
│                         │
│  نقل جارٍ              │  ← Section (يظهر فقط إذا يوجد نقل)
│                         │
│  ┌─────────────────────┐│
│  │ video.mp4    82%    ││
│  │ ████████░░ 28MB/s   ││
│  └─────────────────────┘│
│                         │
│  ─────────────────────  │
│                         │
│  إعدادات الجهاز         │
│                         │
│  اسم الجهاز         ›  │
│  التشفير      مفعّل  ›  │
│  جهاز موثوق   نعم   ›  │
│                         │
│  ┌─────────────────────┐│
│  │  قطع الاتصال        ││  ← Destructive Button (Error Color)
│  └─────────────────────┘│
└─────────────────────────┘
```

---

## 3.7 File Picker

```
┌─────────────────────────┐
│ ×  اختر الملفات    إرسال│  ← TopBar: Cancel + Send (disabled حتى اختيار)
├─────────────────────────┤
│ [ 🔍 بحث في الملفات  ] │
├─────────────────────────┤
│                         │
│  النوع                  │
│ ┌────┐┌────┐┌────┐┌────┐│
│ │ كل ││صور ││فيديو││صوت ││  ← Filter Chips (Horizontal Scroll)
│ └────┘└────┘└────┘└────┘│
│  ┌────┐┌─────┐┌──────┐  │
│  │مستند││أرشيف││ كود  │  │
│  └────┘└─────┘└──────┘  │
├─────────────────────────┤
│                         │
│  الترتيب: الأحدث ▾      │  ← Sort Dropdown
│                         │
│  3 مختار               │  ← Selection Counter (يظهر عند الاختيار)
│                         │
│  ┌──┬─────────────────┐ │
│  │☑ │ 🖼 IMG_2045.jpg │ │  ← File Row
│  │  │ 3.2 MB · صورة   │ │
│  └──┴─────────────────┘ │
│  ┌──┬─────────────────┐ │
│  │☑ │ 🎬 video_01.mp4 │ │
│  │  │ 1.8 GB · فيديو  │ │
│  └──┴─────────────────┘ │
│  ┌──┬─────────────────┐ │
│  │☐ │ 📄 report.pdf   │ │
│  │  │ 450 KB · PDF    │ │
│  └──┴─────────────────┘ │
│                         │
└─────────────────────────┘
```

---

## 3.8 Send Flow — الشاشات المتسلسلة

### خطوة 1: الملفات المختارة

```
┌─────────────────────────┐
│ ←  الإرسال         التالي│
├─────────────────────────┤
│                         │
│  الملفات المختارة (2)   │
│                         │
│  ┌─────────────────────┐│
│  │ 🖼 IMG_2045.jpg   ×  ││  ← File Card + Remove Button
│  │    3.2 MB           ││
│  └─────────────────────┘│
│  ┌─────────────────────┐│
│  │ 🎬 video_01.mp4   ×  ││
│  │    1.8 GB           ││
│  └─────────────────────┘│
│                         │
│  الإجمالي: 1.8 GB       │  ← Total Size
│                         │
│  + إضافة ملفات          │  ← Text Button
│                         │
└─────────────────────────┘
```

### خطوة 2: اختيار الجهاز

```
┌─────────────────────────┐
│ ←  إرسال إلى           │
├─────────────────────────┤
│                         │
│  ┌─────────────────────┐│
│  │ 💻 MOT-PC    ● Online││  ← Device Card (Selectable)
│  │    Windows 11       ││
│  └─────────────────────┘│
│  ┌─────────────────────┐│
│  │ 📱 My Phone  ● Online││
│  │    Android 14       ││
│  └─────────────────────┘│
│                         │
└─────────────────────────┘
```

### خطوة 3: تأكيد الإرسال

```
┌─────────────────────────┐
│ ←  تأكيد الإرسال        │
├─────────────────────────┤
│                         │
│  إلى: MOT-PC            │  ← Summary
│                         │
│  الملفات:               │
│  • IMG_2045.jpg  3.2 MB │
│  • video_01.mp4  1.8 GB │
│                         │
│  الإجمالي:  1.8 GB      │
│                         │
│  ─────────────────────  │
│                         │
│  بانتظار القبول         │
│  من MOT-PC...           │  ← إذا كان الجهاز يحتاج موافقة
│                         │
│  ┌─────────────────┐    │
│  │    إرسال الآن   │    │  ← Primary Button
│  └─────────────────┘    │
│    إلغاء                │
│                         │
└─────────────────────────┘
```

---

## 3.9 Transfer Screen (أثناء الإرسال)

```
┌─────────────────────────┐
│ نقل الملفات             │  ← لا Back Button (لمنع الخروج الخاطئ)
├─────────────────────────┤
│                         │
│  جارٍ الإرسال           │  ← type-h2
│                         │
│  📱 ─────────────── 💻  │  ← Visual: من الهاتف إلى الكمبيوتر
│                         │
│  ┌─────────────────────┐│
│  │ 🎬 video_01.mp4     ││  ← الملف الحالي
│  │    1.8 GB           ││
│  │                     ││
│  │  ████████████░░ 82% ││  ← Progress Bar
│  │                     ││
│  │  1.47 GB / 1.8 GB   ││
│  │  28 MB/s · 12 ث     ││  ← Speed + Time Remaining
│  └─────────────────────┘│
│                         │
│  الملف 1 من 2           │  ← Queue Position
│                         │
│  ┌─────────────────────┐│
│  │ 🖼 IMG_2045.jpg      ││  ← الملف التالي في Queue
│  │    3.2 MB · في الانتظار││
│  └─────────────────────┘│
│                         │
│  ┌─────────┐ ┌─────────┐│
│  │   ⏸    │ │   ✕    ││  ← Pause + Cancel
│  │ إيقاف  │ │  إلغاء  ││
│  └─────────┘ └─────────┘│
└─────────────────────────┘
```

### حالة Paused

```
│  ██████████░░░░ 60%     │
│                         │
│   ⏸ مؤقف               │  ← Warning Color Badge
│                         │
│  ┌─────────┐ ┌─────────┐│
│  │   ▶    │ │   ✕    ││  ← Resume + Cancel
│  │استئناف │ │  إلغاء  ││
│  └─────────┘ └─────────┘│
```

### حالة Completed

```
┌─────────────────────────┐
│                         │
│                         │
│       ✓                 │  ← Large Success Icon (Animated)
│                         │
│    اكتمل النقل!         │  ← type-h2, color-success
│                         │
│   تم إرسال 2 ملف        │
│   إلى MOT-PC            │
│                         │
│  ┌─────────────────┐    │
│  │    العودة للرئيسية│   │
│  └─────────────────┘    │
│   عرض في السجل          │
│                         │
└─────────────────────────┘
```

### حالة Failed

```
┌─────────────────────────┐
│                         │
│       ✗                 │  ← Large Error Icon
│                         │
│   فشل النقل             │  ← type-h2, color-error
│                         │
│  انقطع الاتصال          │
│  بـ MOT-PC              │
│                         │
│  ┌─────────────────┐    │
│  │   إعادة المحاولة│    │  ← Primary Button
│  └─────────────────┘    │
│   إلغاء                 │
└─────────────────────────┘
```

---

## 3.10 Incoming Transfer (استقبال ملف)

### Notification Bar

```
┌─────────────────────────────────────┐
│ 📩 DeviceLink                        │
│ MOT-PC يريد إرسال: Project.zip (850MB)│
│                          [قبول] [رفض]│
└─────────────────────────────────────┘
```

### BottomSheet داخل التطبيق

```
┌─────────────────────────┐
│                         │
│                         │
│  ┌─────────────────────┐│
│  │ ─                   ││  ← Drag Handle
│  │                     ││
│  │   📩 ملف وارد        ││  ← type-h3
│  │                     ││
│  │   MOT-PC            ││
│  │   يريد إرسال:       ││
│  │                     ││
│  │  📦 Project.zip     ││
│  │     850 MB          ││
│  │                     ││
│  │  مساحة متاحة: 12 GB ││  ← Useful Info
│  │                     ││
│  │ ┌────────┐┌────────┐││
│  │ │  قبول  ││  رفض   │││
│  │ └────────┘└────────┘││
│  │                     ││
│  │ ☑ قبول تلقائي من    ││
│  │   هذا الجهاز        ││
│  └─────────────────────┘│
└─────────────────────────┘
```

---

## 3.11 Transfer History

```
┌─────────────────────────┐
│ سجل النقل          🔍  │
├─────────────────────────┤
│  [ مُرسل ] [ مستقبَل ]  │  ← Tab Selector
├─────────────────────────┤
│                         │
│  اليوم                  │  ← Date Header
│                         │
│  ┌─────────────────────┐│
│  │ ↑ 🎬 video_01.mp4   ││  ← Transfer Row
│  │   MOT-PC · 1.8 GB   ││
│  │   10:30 م ✓ مكتمل   ││
│  └─────────────────────┘│
│  ┌─────────────────────┐│
│  │ ↑ 🖼 photos.zip      ││
│  │   MOT-PC · 340 MB   ││
│  │   09:15 م ✗ فشل     ││  ← Error Color للحالة
│  └─────────────────────┘│
│                         │
│  أمس                    │
│                         │
│  ┌─────────────────────┐│
│  │ ↓ 📄 report.pdf      ││  ← مستقبَل
│  │   Galaxy S23 · 5 MB ││
│  │   أمس, 03:20 م ✓   ││
│  └─────────────────────┘│
│                         │
│  ─────────────────────  │
│  [ حذف السجل كله ]      │  ← Destructive, يحتاج تأكيداً
│                         │
└─────────────────────────┘
```

**Filter BottomSheet:**
```
الحالة: [ الكل ] [ مكتمل ] [ فشل ] [ ملغى ]
الجهاز: [ الكل ] [ MOT-PC ] [ Galaxy S23 ]
الفترة: [ اليوم ] [ الأسبوع ] [ الشهر ]
```

---

## 3.12 Settings

```
┌─────────────────────────┐
│ الإعدادات               │
├─────────────────────────┤
│                         │
│  عام                    │  ← Section Header
│                         │
│  اسم الجهاز          ›  │  → Input Dialog
│  Ahmed's Phone          │
│                         │
│  اللغة               ›  │  → Language Picker
│  العربية               │
│                         │
│  المظهر              ›  │  → Light / Dark / Auto
│  تلقائي                │
│                         │
│  ─────────────────────  │
│                         │
│  الاتصال                │
│                         │
│  الاكتشاف التلقائي   ⬛ │  ← Toggle ON
│  Wi-Fi               ⬛ │  ← Toggle ON
│  نقل عبر الإنترنت    ⬜ │  ← Toggle OFF (قيد التطوير)
│                         │
│  ─────────────────────  │
│                         │
│  النقل                  │
│                         │
│  مجلد الحفظ الافتراضي ›│
│  Downloads/DeviceLink  │
│                         │
│  قبول تلقائي         ⬜ │
│  السؤال قبل الاستقبال⬛ │
│  نقل متزامن (عدد)    ›  │
│  2                     │
│                         │
│  ─────────────────────  │
│                         │
│  الأمان                 │
│                         │
│  الأجهزة الموثوقة     › │  ← List of Trusted Devices
│  تأكيد قبل الاتصال   ⬛ │
│  التشفير               │
│  TLS 1.3 مفعّل   🔒    │  ← Read-only, Status Badge
│                         │
│  ─────────────────────  │
│                         │
│  حول التطبيق            │
│                         │
│  الإصدار            1.0 │
│  الخصوصية            ›  │
│  الشروط والأحكام     ›  │
│  مكتبات مفتوحة المصدر ›│
│                         │
└─────────────────────────┘
```

---

# 4. Windows UI — Screen Map

## 4.1 Window Layout

```
┌────────────────────────────────────────────────────────────────┐
│  ◻ ─  □  ×  │  DeviceLink                        ⚙  👤        │ ← Title Bar (Custom Tauri)
├─────────────────┬──────────────────────────────────────────────┤
│                 │                                              │
│  ●  DeviceLink  │                                              │
│                 │                                              │
│  ─────────────  │                                              │
│                 │                                              │
│  🏠 الرئيسية   │                                              │
│  📋 السجل      │                                              │
│  ⚙  الإعدادات  │                                              │
│                 │                                              │
│  ─────────────  │                                              │
│                 │                                              │
│  الأجهزة        │                                              │
│  💻 MOT-PC ●   │                                              │
│  📱 Galaxy ●   │                                              │
│                 │                                              │
│  ─────────────  │                                              │
│                 │                                              │
│  + إضافة جهاز  │                                              │
│                 │                                              │
└─────────────────┴──────────────────────────────────────────────┘
Width: 240px Sidebar | Content Area: الباقي
Min Window: 800 × 550px
```

## 4.2 Dashboard (الشاشة الرئيسية)

```
┌─────────────────┬──────────────────────────────────────────────┐
│  [Sidebar]      │  الرئيسية                                    │
│                 ├──────────────────────────────────────────────┤
│                 │                                              │
│                 │  ┌─────────────────────────────────────────┐ │
│                 │  │  ● متصل · MOT-PC · Windows 11           │ │ ← Connection Banner
│                 │  └─────────────────────────────────────────┘ │
│                 │                                              │
│                 │  ┌───────────────┐  ┌───────────────────────┐│
│                 │  │  ↑ إرسال      │  │  ↓ استقبال            ││ ← Quick Actions
│                 │  │  اختر ملفات   │  │  في انتظار الملفات    ││
│                 │  └───────────────┘  └───────────────────────┘│
│                 │                                              │
│                 │  ┌─────────────────────────────────────────┐ │
│                 │  │                                         │ │
│                 │  │   اسحب الملفات هنا                      │ │ ← Drop Zone
│                 │  │                                         │ │
│                 │  │        📁                               │ │
│                 │  │                                         │ │
│                 │  │   أو اضغط للاختيار                      │ │
│                 │  │                                         │ │
│                 │  └─────────────────────────────────────────┘ │
│                 │                                              │
│                 │  آخر عمليات النقل                           │
│                 │                                              │
│                 │  ┌─────┬──────────────┬────────┬───────────┐ │
│                 │  │ النوع│ الاسم        │ الحجم  │ الحالة   │ │ ← Table
│                 │  ├─────┼──────────────┼────────┼───────────┤ │
│                 │  │ 🎬  │ video_01.mp4 │ 1.8 GB │ ✓ مكتمل  │ │
│                 │  │ 🖼  │ photos.zip   │ 340 MB │ ✓ مكتمل  │ │
│                 │  │ 📄  │ report.pdf   │ 5 MB   │ ✗ فشل    │ │
│                 │  └─────┴──────────────┴────────┴───────────┘ │
└─────────────────┴──────────────────────────────────────────────┘
```

## 4.3 Drop Zone States

```
[Empty State]
┌─────────────────────────────────────┐
│                                     │
│         📁                          │
│                                     │
│    اسحب الملفات هنا                 │  color-text-secondary
│    أو اضغط للاختيار                 │  Border: 2px dashed color-border
│                                     │  bg: color-surface-2
└─────────────────────────────────────┘

[Hover State — ملف فوق المنطقة]
┌─────────────────────────────────────┐
│                                     │
│         📁 ←                        │  ← Animated
│                                     │
│    أفلت الملفات هنا                 │  color-primary
│                                     │  Border: 2px solid color-primary
│                                     │  bg: color-primary/5%
└─────────────────────────────────────┘

[File Added State]
┌─────────────────────────────────────┐
│  🎬 video_01.mp4    1.8 GB      ×  │  ← File Chips داخل الـ Zone
│  🖼  photos.zip     340 MB      ×  │
│                                     │
│  + إضافة المزيد                     │
│                                     │
│  إرسال إلى: [ اختر جهازاً ▾ ]      │
│                          [ إرسال ]  │
└─────────────────────────────────────┘

[Error State]
┌─────────────────────────────────────┐
│    ✗  نوع الملف غير مدعوم          │  color-error
│       أو الملف تالف                │  Border: color-error
│                                     │
│    [ إعادة المحاولة ]               │
└─────────────────────────────────────┘
```

## 4.4 Windows Transfer Screen

```
┌─────────────────┬──────────────────────────────────────────────┐
│  [Sidebar]      │  نقل الملفات                                 │
│                 ├──────────────────────────────────────────────┤
│                 │                                              │
│                 │  جارٍ الإرسال إلى Galaxy S23                 │
│                 │                                              │
│                 │  ┌─────────────────────────────────────────┐ │
│                 │  │  🎬 video_01.mp4                        │ │
│                 │  │     1.8 GB                              │ │
│                 │  │                                         │ │
│                 │  │  ████████████████░░░░  82%              │ │
│                 │  │                                         │ │
│                 │  │  1.47 GB / 1.8 GB · 28 MB/s · 12 ث     │ │
│                 │  └─────────────────────────────────────────┘ │
│                 │                                              │
│                 │  قائمة الانتظار                              │
│                 │  ┌─────────────────────────────────────────┐ │
│                 │  │  🖼  photos.zip  340 MB  في الانتظار   │ │
│                 │  └─────────────────────────────────────────┘ │
│                 │                                              │
│                 │  ┌──────────┐  ┌──────────┐                 │
│                 │  │  ⏸ إيقاف │  │  ✕ إلغاء │                 │
│                 │  └──────────┘  └──────────┘                 │
└─────────────────┴──────────────────────────────────────────────┘
```

---

# 5. Notification System

## Android Notifications

```
[اتصال جديد]
╔══════════════════════════════════════╗
║ 🔗 DeviceLink — جهاز متصل           ║
║ MOT-PC (Windows 11) متصل الآن       ║
╚══════════════════════════════════════╝

[نقل مكتمل]
╔══════════════════════════════════════╗
║ ✓ DeviceLink — نقل مكتمل            ║
║ video_01.mp4 وصل إلى MOT-PC         ║
╚══════════════════════════════════════╝

[نقل فاشل]
╔══════════════════════════════════════╗
║ ✗ DeviceLink — فشل النقل            ║
║ video_01.mp4 — انقطع الاتصال       ║
║ [إعادة المحاولة]                    ║
╚══════════════════════════════════════╝

[ملف وارد]
╔══════════════════════════════════════╗
║ 📩 DeviceLink — ملف وارد            ║
║ MOT-PC: Project.zip (850 MB)        ║
║ [قبول]            [رفض]             ║
╚══════════════════════════════════════╝

[مساحة غير كافية]
╔══════════════════════════════════════╗
║ ⚠ DeviceLink — مساحة غير كافية     ║
║ لا توجد مساحة لـ video.mp4          ║
║ أفرغ 2 GB على الأقل                ║
╚══════════════════════════════════════╝
```

## Windows System Tray Notifications

```
[Toast — Windows]
┌──────────────────────────────────┐
│ 🔗 DeviceLink                    │
│ Galaxy S23 متصل                  │
└──────────────────────────────────┘

[In-App Toast]
┌──────────────────────────────────┐
│ ✓  تم إرسال video.mp4 بنجاح     │  ← Bottom Right, 3s
└──────────────────────────────────┘
```

---

# 6. Error / Loading / Empty States

## Loading States

| الشاشة | Loading Pattern |
|---|---|
| Device Discovery | Skeleton Rows + Spinner |
| File Picker | Skeleton Grid |
| QR Code | Spinner في المربع |
| Transfer Init | Progress Bar تبدأ من 0 |
| History | Skeleton List |

## Empty States

| الشاشة | الأيقونة | الرسالة | الإجراء |
|---|---|---|---|
| لا أجهزة | wifi-off | "لا توجد أجهزة متاحة" | "البحث مرة أخرى" |
| لا ملفات في History | clock | "لا توجد عمليات نقل بعد" | "إرسال أول ملف" |
| مجلد فارغ | folder | "هذا المجلد فارغ" | — |
| لا نتائج بحث | search | "لا توجد نتائج" | "مسح البحث" |

## Error States

```
[انقطاع الشبكة]
     wifi-off  ← أيقونة كبيرة
   لا يوجد Wi-Fi
  تحقق من اتصالك
  [ إعادة المحاولة ]

[انتهاء صلاحية QR]
     clock  
   انتهت صلاحية الكود
   [ تجديد الكود ]

[رُفض الاتصال]
     shield-x
   رفض الجهاز الاتصال
   تواصل مع صاحب الجهاز
   [ حسناً ]

[خطأ في الملف]
     file-x
   لا يمكن قراءة الملف
   قد يكون تالفاً
   [ تخطي ] [ إلغاء ]
```

---

# 7. Components Library

## 7.1 Button

| Variant | الاستخدام | Style |
|---|---|---|
| `Primary` | الإجراء الرئيسي | bg: color-primary, text: white |
| `Secondary` | إجراء ثانوي | bg: color-surface-2, text: color-primary |
| `Outlined` | إجراء مكمل | border: color-primary, text: color-primary |
| `Destructive` | حذف / قطع اتصال | bg: color-error, text: white |
| `Ghost` | Text Link | bg: transparent, text: color-primary |
| `Disabled` | — | opacity: 40%, لا interaction |

**الأحجام:**
- `lg`: height 52dp/52px, padding H 24px, type-btn-lg
- `md`: height 44dp/44px, padding H 20px, type-btn (default)
- `sm`: height 36dp/36px, padding H 16px, type-btn-sm

**الحالات:** Default · Hover · Pressed · Loading (Spinner) · Disabled

---

## 7.2 DeviceCard

```
┌─────────────────────────────┐
│  [Icon]  [Name]             │
│          [OS]               │
│                    [Status] │
└─────────────────────────────┘
```

| Property | Value |
|---|---|
| Icon | monitor (Windows) / smartphone (Android) |
| Status | Badge: Online (green) / Offline (grey) |
| Padding | space-4 |
| Radius | radius-lg |
| Shadow | shadow-sm |
| Variants | Default · Selected · Disabled · Transferring |

**حالة Transferring:**
```
┌─────────────────────────────┐
│  [Icon]  [Name]             │
│          [OS]               │
│  ████░░░░  40%    [Status]  │  ← Progress Bar داخل الـ Card
└─────────────────────────────┘
```

---

## 7.3 TransferCard

```
┌─────────────────────────────┐
│  [FileIcon]  [FileName]     │
│              [Size]         │
│                             │
│  [████████░░]  82%          │
│  [Speed] · [TimeRemaining]  │
│                             │
│              [⏸] [✕]       │
└─────────────────────────────┘
```

**الحالات:** Pending · Transferring · Paused · Completed · Failed · Cancelled

---

## 7.4 ProgressBar

| Property | Value |
|---|---|
| Height | 8dp/8px |
| Radius | radius-full |
| bg Track | color-surface-2 |
| bg Fill | color-primary |
| Animated | نعم، Smooth Transition |
| Paused | color-warning |
| Error | color-error |

---

## 7.5 StatusBadge

```
● Online      → color-success-bg + color-success text
● Transferring→ color-info-bg + color-info text + Pulse animation
⏸ Paused     → color-warning-bg + color-warning text
○ Offline     → color-surface-2 + color-text-disabled text
✗ Failed      → color-error-bg + color-error text
```

Padding: 4px 8px | Radius: radius-sm | Font: type-label

---

## 7.6 FileCard (في File Picker)

```
┌──────────────────────────┐
│ [☐]  [FileIcon]  [Name]  │
│               [Type/Size] │
└──────────────────────────┘
```

Multi-select: Checkbox يظهر عند الضغط الطويل (Android) أو فوراً (Desktop)

---

## 7.7 QRScanner

- Container: radius-2xl، bg: black
- Overlay: زوايا متحركة على Frame الـ QR
- Light: Torch Toggle Button
- State: Scanning · Found · Error

---

## 7.8 SearchBar

```
┌──────────────────────────┐
│ 🔍  [placeholder text]   │  ← Icon يسار، X لمسح اليمين
└──────────────────────────┘
```

Height: 44dp | Radius: radius-full | bg: color-surface-2

---

## 7.9 BottomSheet (Android)

- Drag Handle: 4px × 32px، color-border، radius-full
- Peek Height: 56dp
- Expanded: 80% الشاشة
- Scrim: bg: black/40%
- Dismiss: Swipe Down أو Tap خارج الـ Sheet

---

## 7.10 Dialog

```
┌─────────────────────────┐
│                         │
│  [Title]                │  ← type-h3
│  [Message]              │  ← type-body
│                         │
│  [Cancel]  [Confirm]    │  ← Ghost + Primary (أو Destructive)
│                         │
└─────────────────────────┘
```

- Radius: radius-xl
- Shadow: shadow-xl
- Scrim: bg: black/40%
- الإجراءات الخطرة: Confirm = Destructive Button

---

## 7.11 Toast

```
┌─────────────────────────┐
│  [Icon]  [Message]      │  ← يظهر أسفل الشاشة
└─────────────────────────┘
```

- Duration: 3 ثوانٍ (Success/Info) | 5 ثوانٍ (Error)
- Position: Bottom Center (Android) | Bottom Right (Windows)
- Swipe to Dismiss: Android
- Variants: Success · Error · Warning · Info

---

## 7.12 EmptyState

```
        [Large Icon 64dp]
        [Title: type-h3]
        [Description: type-body, color-text-secondary]
        [Action Button: Optional]
```

---

## 7.13 Navigation

**Android — Bottom Navigation:**
- 3 Tabs: Home · History · Settings
- Active: color-primary icon + label
- Inactive: color-text-secondary icon، no label
- Height: 56dp + Safe Area

**Windows — Sidebar Navigation:**
- Width: 240px
- Active Item: bg: color-primary/10%, text: color-primary, left border: 3px color-primary
- Hover: bg: color-surface-2

---

# 8. User Flows (Prototype Specification)

## Flow 1: First Connection

```
Splash (1.5s)
    ↓
Onboarding 1 → Onboarding 2 → Onboarding 3
    ↓ Get Started
Home (لا أجهزة)
    ↓ + إضافة جهاز
Device Discovery (جاري البحث...)
    ↓ [إذا وجد جهاز] اضغط على الجهاز
     أو
    ↓ مسح QR
QR Pairing
    ↓ [على الجهاز الآخر] قبول
Connected Device Screen
    ↓ تلقائياً
Home (● متصل)
```

**Transitions:**
- Onboarding: Slide Left
- Home ↔ Discovery: Push
- Dialog/BottomSheet: Slide Up + Fade Scrim

---

## Flow 2: QR Pairing

```
Device Discovery
    ↓ "مسح QR Code"
QR Scanner (Camera)
    ↓ [Scan ناجح]
"جاري الاتصال..." (Brief Loading)
    ↓
BottomSheet: "طلب اتصال" على الجهاز الآخر
    ↓ قبول
Connected ✓
```

---

## Flow 3: Send File

```
Home أو Connected Device
    ↓ "إرسال"
File Picker
    ↓ اختر ملف/ملفات
Selected Files Review
    ↓ التالي
Choose Device (إذا لم يكن متصلاً بجهاز واحد)
    ↓ اختر جهاز
Confirm Transfer
    ↓ [الجهاز يحتاج موافقة] → BottomSheet على الجهاز الآخر → قبول
    ↓ [جهاز موثوق / قبول تلقائي]
Transfer Screen (Progress)
    ↓ 100%
Completed Screen
    ↓ العودة للرئيسية
```

---

## Flow 4: Receive File

```
[الجهاز في الخلفية]
System Notification: "MOT-PC يريد الإرسال"
    ↓ اضغط [قبول]
Transfer Screen (Progress — Receiving)
    ↓ 100%
Toast: "وصل Project.zip بنجاح"
    ↓
[الجهاز في المقدمة]
BottomSheet: "ملف وارد"
    ↓ قبول
Transfer Screen
    ↓ 100%
Completed
```

---

## Flow 5: Multiple Files

```
File Picker
    ↓ اختر ملفات متعددة (Multi-select)
Selected Files Review (عرض الكل + Total Size)
    ↓ إرسال
Transfer Screen:
    - File 1/3: [Progress]
    - Remaining في Queue
    ↓ File 1 Done → File 2 يبدأ تلقائياً
    ↓ جميع الملفات Done
Completed: "تم إرسال 3 ملفات"
```

---

## Flow 6: Failed Transfer

```
Transfer Screen
    ↓ [انقطاع اتصال]
Progress يتجمد
Toast: "انقطع الاتصال"
    ↓ 5 ثوانٍ
Failed Screen:
    "فشل نقل video_01.mp4"
    [إعادة المحاولة] [إلغاء]
    ↓ إعادة المحاولة
[إذا الجهاز لا يزال متاحاً]
    Resume من آخر Chunk
[إذا الجهاز غير متاح]
    Device Discovery → Reconnect → Resume
```

---

## Flow 7: Reconnect

```
Home (○ غير متصل)
    ↓ اضغط على الجهاز في القائمة
"جاري إعادة الاتصال..."
    ↓ [ناجح]
Home (● متصل)
Toast: "MOT-PC متصل مرة أخرى"
    ↓ [إذا كان هناك نقل متوقف]
Dialog: "يوجد نقل لم يكتمل، هل تريد الاستئناف؟"
    ↓ نعم
Transfer Screen (Resume من آخر نقطة)
```

---

# 9. Interaction Rules

| الإجراء | Feedback |
|---|---|
| ضغط Button | Ripple (Android) / Hover Scale (Desktop) |
| اتصال ناجح | Toast + Sound (اختياري) + Connection Badge يتغير |
| بدء النقل | Progress يبدأ من 0 فوراً |
| اكتمال النقل | Animation Checkmark + Toast |
| فشل | Shake Animation + Error Badge + Toast |
| حذف | Confirmation Dialog دائماً |
| Swipe to Delete (History) | Swipe Left → Delete Chip يظهر |
| Long Press (File Picker) | تفعيل Multi-select mode |

---

# 10. Responsive Rules

## Android

| الوضع | التعديل |
|---|---|
| Portrait (عمودي) | Default Layout |
| Landscape (أفقي) | BottomSheet → Side Sheet، ProgressBar أوسع |
| Small Screen < 360dp | تصغير type-h1 إلى type-h2 |
| Large Screen Tablet | Two-pane Layout: القائمة يسار، التفاصيل يمين |

## Windows

| حجم النافذة | التعديل |
|---|---|
| < 800px width | Sidebar تتحول إلى Icon-only (48px) |
| 800–1200px | Standard Layout |
| > 1200px | Sidebar 280px، Content أوسع |
| < 550px height | Transfer في Bottom Bar |

---

# 11. Accessibility Rules

| المعيار | التطبيق |
|---|---|
| Touch Targets | 48dp × 48dp minimum على Android |
| Click Targets | 32px × 32px minimum على Desktop |
| Color Contrast | AA: 4.5:1 للنصوص العادية، 3:1 للكبيرة |
| Focus States | Border 2px solid color-primary على Desktop |
| Screen Reader | كل Icon لها contentDescription/aria-label |
| Large Text | Layout لا ينهار عند font scale 1.5× |
| High Contrast | يرث من System Settings |
| Keyboard Navigation | Tab Order منطقي، Enter/Space للأزرار |
| Animation | احترام prefers-reduced-motion |
| Status Changes | يُعلن عبر Accessibility Announcements |

---

# 12. Design Review — Checklist

> ⚠️ **تحديث 2026-09-03:** هذا القسم كان يصف النية لا التنفيذ. انظر `docs/ui-ux-review.html`
> و`docs/ui-ux-fix-plan.md` لحالة كل بند فعلياً. جدول الحالة الحيّ أدناه هو المرجع.
>
> | البند | سطح المكتب | Android |
> |---|---|---|
> | RTL + خط عربي | ✅ منفّذ | ⏭️ مخطط |
> | تحكم النقل (إيقاف/استئناف/إلغاء) | ✅ منفّذ | ⏭️ جزئي |
> | حالات Loading/Empty/Error لكل شاشة | 🔄 جزئي (skeleton مبدئي) | ⏭️ جزئي |
> | Color System (Light/Dark) | ✅ | 🔄 ثوابت light مسرّبة |
> | إمكانية الوصول (تركيز/تسميات/أهداف لمس) | 🔄 محسّن | ⏭️ مخطط |
> | مصدر رموز موحّد | ⬜ مخطط (`design/tokens.json`) | ⬜ |
> | شاشات Discovery/Onboarding/QR-Pairing المفصّلة | ⬜ غير منفّذة | 🔄 جزئية |

## المراجعة الأصلية (نية التصميم — ليست حالة تنفيذ)

- [x] لا تكرار في Components (Button، Card، Badge — كل واحد له تعريف واحد)
- [x] كل شاشة لها حالة Loading + Empty + Error
- [x] Color System يدعم Light/Dark Mode
- [x] Typography Scale منطقي ومتسق
- [x] Spacing يتبع 8px Grid
- [x] Touch Targets ≥ 48dp
- [x] الإجراءات الخطرة تحتاج تأكيداً
- [x] Progress واضح في كل لحظة خلال النقل
- [x] Error Messages تشرح المشكلة والحل
- [x] لا خطوات زائدة في User Flows الأساسية
- [x] Notification System يغطي جميع الأحداث
- [x] Responsive Rules محددة لكل breakpoint

## ملاحظات لمرحلة التطوير

1. **الـ QR Code** يتجدد كل 5 دقائق تلقائياً.
2. **السرعة** تُعرض بوحدة MB/s وتُحدَّث كل ثانية.
3. **Resume** يعمل فقط مع نفس الجهاز وخلال جلسة اتصال واحدة.
4. **Dark Mode** يتبع System Setting تلقائياً (قابل للتغيير يدوياً).
5. **اللغة العربية:** جميع النصوص RTL، الأيقونات تعكس اتجاهها عند الحاجة.
6. **اسم الجهاز الافتراضي:** يُقرأ من Device Name في النظام.

---

# 13. المخرجات النهائية — ملخص

| المخرج | الحالة |
|---|---|
| Design System (Colors, Typography, Spacing, Radius, Shadows, Icons) | ✅ |
| Color System — Light + Dark | ✅ |
| Typography Scale | ✅ |
| Component Library (14 Component) | ✅ |
| Android Screen Map (12 شاشة + حالاتها) | ✅ |
| Windows Screen Map (4 تخطيطات + Drop Zone States) | ✅ |
| User Flows (7 Flows) | ✅ |
| Interaction Rules | ✅ |
| Responsive Rules | ✅ |
| Accessibility Rules | ✅ |
| Error/Loading/Empty States | ✅ |
| Prototype Specification | ✅ |
| Notification System | ✅ |

---

*وثيقة تصميم مرجعية — للحالة الفعلية للتنفيذ راجع `docs/ui-ux-fix-plan.md`.*
