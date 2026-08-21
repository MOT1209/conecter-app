# DeviceLink

ربط هاتفك بجهازك بضغطة واحدة — نقل ملفات، مزامنة حافظة، ومشاركة روابط بسرعة فائقة عبر الشبكة المحلية، بدون سحابة ولا خوادم خارجية.

---

## المميزات

| الميزة | الوصف |
|--------|-------|
| 📁 نقل الملفات | TCP مباشر — بدون رفع، بدون انتظار، بدون حدود |
| 📋 مزامنة الحافظة | نسخ نص على الهاتف → يظهر فوراً على الكمبيوتر |
| 🔗 مشاركة الروابط | URL من المتصفح إلى الجهاز الآخر بنقرة |
| 📡 اكتشاف تلقائي | mDNS يجد الأجهزة بلا إدخال IP يدوي |
| 🔐 اقتران بـ QR | Ed25519 key pairs — مرة واحدة ثم موثوق |
| ⚡ بدون إنترنت | Wi-Fi محلي فقط — لا سحابة، لا privacy concerns |

---

## هيكل المشروع

```
conecter-app/
├── android/                    # Kotlin + Jetpack Compose
│   └── app/src/main/java/
│       └── com.example.devicelink/
│           ├── network/        # DeviceLinkClient · TcpReceiver
│           ├── theme/          # Color · Theme · Typography
│           └── ui/             # 9 Screens (Compose)
│
├── desktop/                    # Tauri v2 + React + TypeScript
│   ├── src/
│   │   ├── screens/            # Dashboard · History · Settings
│   │   ├── components/         # DeviceCard · TransferCard · Toast
│   │   ├── tokens.css          # Design System tokens
│   │   └── App.css             # Component styles
│   └── src-tauri/src/
│       ├── network.rs          # WebSocket + TCP server
│       ├── connection_manager.rs
│       ├── clipboard_sync.rs
│       └── transfer_optimizer.rs
│
├── shared/
│   └── protocol.md             # JSON message spec
└── docs/                       # Architecture diagrams
```

---

## التقنيات

**Android:** Kotlin · Jetpack Compose · Material 3 · Ktor · Coroutines · StateFlow · CameraX · mDNS

**Desktop:** Tauri v2 · Rust · React 18 · TypeScript · Vite · tokio-tungstenite · mdns-sd

---

## بروتوكول الاتصال

```
QR Scan (Ed25519)  →  mDNS Discovery  →  WebSocket :50321  →  TCP Stream :50322
```

رسالة `TRANSFER_REQUEST` عبر WebSocket:
```json
{
  "type":        "TRANSFER_REQUEST",
  "transfer_id": "550e8400-e29b-41d4...",
  "file_name":   "design-system.pdf",
  "file_size":   4200000,
  "tcp_port":    50322
}
```

---

## المتطلبات

| البرنامج | الإصدار | التحقق |
|---------|---------|-------|
| Node.js | v18+ | `node --version` |
| Rust + Cargo | 1.70+ | `rustc --version` |
| Android Studio | Iguana+ | — |
| Microsoft C++ Build Tools | — | مطلوب لـ Tauri على Windows |

---

## التثبيت والتشغيل

### 1. تثبيت المتطلبات (Windows)

```powershell
winget install OpenJS.NodeJS.LTS
winget install Rustlang.Rustup
winget install Microsoft.VisualStudio.2022.BuildTools --override "--quiet --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended"
```

أغلق Terminal وأعد فتحه بعد الانتهاء.

### 2. تشغيل Desktop

```powershell
cd desktop
npm install
npm run tauri dev
```

### 3. تشغيل Android

```powershell
cd android
.\gradlew.bat installDebug    # Windows
./gradlew installDebug        # Mac/Linux
```

أو افتح مجلد `android/` في Android Studio واضغط ▶

> **مهم:** الهاتف والكمبيوتر يجب أن يكونا على **نفس شبكة Wi-Fi** — امسح QR Code من شاشة الربط في التطبيق.

---

## الأمان

- لا secrets داخل Git
- لا Hardcoded IPs
- لا بيانات حساسة عبر اتصال غير محمي
- Path traversal guard عبر `canonicalPath` في TcpReceiver
- كل الاتصالات تبقى داخل الشبكة المحلية

---

## التوثيق

- [بروتوكول الاتصال](shared/protocol.md)
- [المعمارية التفصيلية](docs/)
