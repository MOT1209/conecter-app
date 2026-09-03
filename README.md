<div align="center">

# 🔗 DeviceLink

**اربط هاتفك بحاسوبك عبر شبكتك المحلية — نقل ملفات، مزامنة حافظة، ومشاركة روابط.
بلا سحابة، بلا خوادم، بلا إنترنت.**

<br>

![Platform](https://img.shields.io/badge/platform-Android%20%2B%20Windows-2DD4BF?style=flat-square)
![Desktop](https://img.shields.io/badge/desktop-Tauri%202%20·%20Rust%20·%20React%2019-131D30?style=flat-square)
![Mobile](https://img.shields.io/badge/mobile-Kotlin%20·%20Compose%20·%20Material%203-131D30?style=flat-square)
![Version](https://img.shields.io/badge/version-0.2.0-2DD4BF?style=flat-square)
![Transport](https://img.shields.io/badge/transport-LAN%20only-16A34A?style=flat-square)

<br>

### [⬇️ تنزيل أحدث نسخة](../../releases/latest)

</div>

---

<div dir="rtl">

## ⬇️ التنزيل

من [**صفحة الإصدارات**](../../releases/latest):

| المنصّة | الملف | ملاحظة |
|---|---|---|
| Android | `DeviceLink-<الإصدار>.apk` | فعّل «تثبيت تطبيقات غير معروفة» للمصدر |
| Windows | `DeviceLink-<الإصدار>_x64-setup.exe` أو `…_x64_en-US.msi` | غير موقّع Authenticode → SmartScreen: «مزيد من المعلومات ← تشغيل على أي حال» |

التحديث = تنزيل النسخة الأحدث (لا تحديث ذاتي داخل التطبيق).

---

## لماذا DeviceLink؟

| | |
|---|---|
| 📁 **نقل الملفات** | تدفّق TCP مباشر عبر الشبكة — بلا رفع، بلا حدود حجم، بلا انتظار |
| 📋 **مزامنة الحافظة** | انسخ نصاً على جهاز، يظهر فوراً على الآخر |
| 🔗 **مشاركة الروابط** | افتح رابطاً من متصفح جهاز على الجهاز الآخر بنقرة |
| 📡 **اكتشاف تلقائي** | mDNS يجد الأجهزة على الشبكة — بلا إدخال IP يدوي |
| 🔐 **اقتران مرة واحدة** | مسح QR + تثبيت بصمة الشهادة، ثم الجهاز موثوق |
| 🛡️ **موافقة صريحة** | لا يُكتب أي ملف وارد إلى القرص قبل قبولك له |

---

## الأمان — الإصدار 0.2.0

| الطبقة | التفاصيل |
|---|---|
| التشفير | **TLS** على قناتي التحكم (`:50321`) والبيانات (`:50322`) |
| ربط الثقة | الهاتف يثبّت **بصمة شهادة** الحاسوب ويرفض أي شهادة أخرى — يمنع رجل في المنتصف على نفس الـ Wi-Fi |
| مصادقة الأوامر | توقيع **Ed25519** على كل أمر قبل تنفيذه |
| بوابة القبول | حوار موافقة يوقف الكتابة على القرص؛ انتهاء المهلة = رفض |
| مدة الجلسة | انتهاء صلاحية تلقائي بعد 60 دقيقة |
| حماية المسار | `canonicalPath` في `TcpReceiver` يمنع Path Traversal |
| النطاق | كل الاتصالات تبقى داخل الشبكة المحلية — لا منفذ خارجي |

---

## التقنيات

**سطح المكتب** &nbsp;·&nbsp; Tauri 2 · Rust · React 19 · TypeScript · Vite · `tokio-tungstenite` · `mdns-sd`

**Android** &nbsp;·&nbsp; Kotlin · Jetpack Compose · Material 3 · Coroutines · StateFlow · CameraX · NSD/mDNS

---

## البدء السريع

### 1 · المتطلبات

| الأداة | الإصدار | التحقق |
|---|---|---|
| Node.js | 18+ | `node --version` |
| Rust + Cargo | 1.70+ | `rustc --version` |
| Microsoft C++ Build Tools | — | مطلوب لـ Tauri على Windows |
| Android Studio | Iguana+ | لبناء تطبيق الهاتف |

<details>
<summary>تثبيت المتطلبات على Windows بأمر واحد</summary>

```powershell
winget install OpenJS.NodeJS.LTS
winget install Rustlang.Rustup
winget install Microsoft.VisualStudio.2022.BuildTools `
  --override "--quiet --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended"
```

أغلق الطرفية وأعد فتحها بعد الانتهاء.
</details>

### 2 · تشغيل سطح المكتب

```powershell
cd desktop
npm install
npm run tauri dev
```

### 3 · تشغيل Android

```powershell
cd android
.\gradlew.bat installDebug
```

أو افتح مجلد `android/` في Android Studio واضغط **▶**.

> **الشرط الوحيد:** الجهازان على نفس شبكة Wi-Fi. امسح QR من شاشة الربط في التطبيق.

---

## كيف يعمل الاتصال

```
مسح QR  →  اكتشاف mDNS  →  مصافحة TLS + تثبيت البصمة  →  قناة تحكم :50321  →  تدفّق بيانات :50322
```

رسالة `TRANSFER_REQUEST` عبر قناة التحكم:

```json
{
  "type":        "TRANSFER_REQUEST",
  "transfer_id": "550e8400-e29b-41d4-…",
  "file_name":   "design-system.pdf",
  "file_size":   4200000,
  "tcp_port":    50322
}
```

المواصفة الكاملة: [`shared/protocol.md`](shared/protocol.md)

---

## هيكل المشروع

```
conecter-app/
├─ android/                         Kotlin + Jetpack Compose
│  └─ app/src/main/java/com/example/devicelink/
│     ├─ network/                   DeviceLinkClient · TcpReceiver · SecureChannel
│     ├─ theme/                     Color · Theme · Type
│     └─ ui/                        splash · onboarding · home · discovery ·
│                                   pairing · transfer · history · settings
│
├─ desktop/                         Tauri 2 + React + TypeScript
│  ├─ src/
│  │  ├─ screens/                   Dashboard · History · Settings
│  │  ├─ components/                DeviceCard · TransferCard · Toast · …
│  │  ├─ lib/format.ts              مُنسّقات العرض المشتركة
│  │  └─ tokens.css                 رموز نظام التصميم
│  └─ src-tauri/src/
│     ├─ network.rs                 خادم TLS للتحكم + البيانات
│     ├─ connection_manager.rs      الأجهزة الموثوقة والمحظورة
│     ├─ clipboard_sync.rs
│     └─ transfer_optimizer.rs
│
├─ shared/protocol.md               مواصفة رسائل JSON
└─ docs/                            مواصفة التصميم · مراجعة UI/UX · خطة الإصلاح
```

---

## التوثيق

| المستند | الوصف |
|---|---|
| [`shared/protocol.md`](shared/protocol.md) | بروتوكول الاتصال |
| [`docs/UI-UX-Design-Spec.md`](docs/UI-UX-Design-Spec.md) | نظام التصميم وخريطة الشاشات |
| [`docs/ui-ux-review.html`](docs/ui-ux-review.html) | مراجعة واجهة الاستخدام |
| [`docs/ui-ux-fix-plan.md`](docs/ui-ux-fix-plan.md) | خطة الإصلاح وسجل التنفيذ |
| [`docs/RELEASING.md`](docs/RELEASING.md) | كيفية قصّ إصدار جديد (وسم `v*` → بناء ونشر تلقائي) |

---

## إصدار نسخة جديدة

ادفع وسماً `vX.Y.Z` فيبني [الوركفلو](.github/workflows/release.yml) APK ومثبّتات
Windows وينشرها في Release تلقائياً. التفاصيل والأسرار المطلوبة: [`docs/RELEASING.md`](docs/RELEASING.md).

---

## قبل الإصدار

- [ ] تغيير معرّف حزمة Android من `com.example.devicelink` إلى نطاق مملوك
- [ ] استكمال دعم RTL والخط العربي على Android
- [ ] توليد رموز التصميم من مصدر واحد (`design/tokens.json`)
- [ ] إضافة ملف `LICENSE`

</div>
