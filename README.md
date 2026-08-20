# DeviceLink

تطبيق متعدد المنصات (Cross-Platform) لربط الهاتف بجهاز الكمبيوتر ومشاركة الملفات والبيانات بسرعة فائقة وبشكل آمن تماماً عبر الشبكة المحلية (Wi-Fi Local Network) دون وسيط خارجي.

## هيكل المشروع (Project Structure)
```text
DeviceLink/
├── android/                  # مشروع تطبيق Android (Kotlin + Jetpack Compose)
├── desktop/                  # مشروع تطبيق Windows Desktop (Tauri + Rust + React)
├── shared/                   # مواصفات بروتوكول الاتصال والمفاتيح المشتركة
│   └── protocol.md           # بروتوكول الرسائل المتبادلة (JSON messages)
├── docs/                     # مخططات المعمارية والتوثيق الفني
└── README.md                 # دليل البدء والتشغيل الرئيسي
```

## التكنولوجيات المستخدمة
* **الهاتف (Android):** Kotlin, Jetpack Compose, Ktor Client/Server, Coroutines.
* **سطح المكتب (Windows):** Tauri (Rust Engine + React + TypeScript + Vite).
* **الأمان:** TLS 1.3 مع توثيق متبادل (mTLS) باستخدام زوج مفاتيح Ed25519 لكل جهاز.
* **الاكتشاف:** Multicast DNS (mDNS) للتعرف التلقائي على الأجهزة بالشبكة المحلية.

## متمتطلبات التشغيل والتطوير (Prerequisites)
لتطوير وتشغيل المشروع محلياً، يجب توفر البرامج التالية:
1. **Node.js** (إصدار v18 أو أحدث) لإدارة واجهة سطح المكتب.
2. **Rust & Cargo** (إصدار 1.70 أو أحدث) لبناء نواة تطبيق سطح المكتب.
3. **Android Studio** (إصدار Iguana أو أحدث) مع **Android SDK** لتطوير تطبيق الهاتف.

---
لمزيد من التفاصيل حول بروتوكول الاتصال والرسائل المتبادلة بين الأجهزة، يرجى قراءة ملف [shared/protocol.md](file:///c:/Users/aihmo/alle%20folder%20von%20code/conecter-app/shared/protocol.md).
