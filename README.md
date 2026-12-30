<div align="center">

<img src=".github/assets/logo.png" width="84" alt="Wasl">

# Wasl

Secure file transfer between your phone and PC — on your own network without internet,
or between any two devices anywhere. No account.

[![Release](https://github.com/MOT1209/conecter-app/actions/workflows/release.yml/badge.svg)](https://github.com/MOT1209/conecter-app/actions/workflows/release.yml)
[![Latest release](https://img.shields.io/github/v/release/MOT1209/conecter-app?include_prereleases&sort=semver)](https://github.com/MOT1209/conecter-app/releases/latest)
[![License: MIT](https://img.shields.io/github/license/MOT1209/conecter-app)](LICENSE)
![Platforms](https://img.shields.io/badge/platform-Android%20%7C%20Windows-informational)

**English** · [العربية](#arabic) · Web version: [Cloudflare](https://conecter-app.zwnt45602.workers.dev) | [Render](https://conecter-app.onrender.com)

[Download](#download) · [Quick start](#quick-start) · [How it works](#how-it-works) · [Security](#security) · [Protocol](shared/protocol.md)

</div>

---

> **Any device, any distance:** [`web/`](web/README.md) is a browser version that links two devices
> (phone to phone, iPhone, Mac, Linux…) over the internet with a link or QR code. The Android and
> Windows apps open it from their "over the internet" button.

## Features

| | |
|---|---|
| **File transfer** | Direct TCP stream over the LAN — no upload, no size limit, no wait |
| **Over the internet** | Any device with a browser, by link, QR code or four-digit code; encrypted, resumes where it stopped |
| **In-app updates** | Android downloads a newer release from inside the app; Windows tells you about it |
| **Clipboard sync** | Copy text on one device, it appears on the other |
| **Link sharing** | Open a URL from one device's browser on the other with one tap |
| **Auto-discovery** | mDNS finds devices on the network — no manual IP entry |
| **One-time pairing** | Scan a QR code, pin the certificate fingerprint, and the device is trusted |
| **Explicit consent** | No incoming file is written to disk before you accept it |

---

## Security

Version 2 of the protocol replaces the plaintext v1. Threat model: a LAN you don't
control (café, office, shared flat) where an attacker can read and inject traffic
and answer mDNS. It does not defend against code execution on the device itself.

| Layer | Detail |
|---|---|
| Encryption | **TLS** on both the control (`:50321`) and data (`:50322`) channels |
| Trust anchor | The phone pins the computer's **certificate fingerprint** and rejects any other certificate — blocks a man in the middle on the same Wi-Fi |
| Pairing | A new phone must prove it read the one-time code on the computer's screen (in the QR, or typed); unpaired devices get no session |
| Command auth | **Ed25519** signature on every control message before it is acted on |
| Consent gate | An approval dialog blocks any disk write; letting it time out is a rejection |
| Session | Automatic expiry after 60 minutes |
| Path safety | `canonicalPath` guard in `TcpReceiver` prevents path traversal |
| Scope | These connections stay on the local network — no external port. Sending over the internet is separate: see [`web/`](web/README.md) |

Full specification: [`shared/protocol.md`](shared/protocol.md).

---

## Tech stack

**Desktop** — Tauri 2 · Rust · React 19 · TypeScript · Vite · `tokio-tungstenite` · `mdns-sd`

**Android** — Kotlin · Jetpack Compose · Material 3 · Coroutines · StateFlow · CameraX · NSD/mDNS

**Web** — React 19 · TypeScript · Vite · WebRTC · Web Crypto · a Node server, or Cloudflare Workers

---

## Download

From the [**releases page**](https://github.com/MOT1209/conecter-app/releases/latest):

| Platform | File | Note |
|---|---|---|
| Android | `Wasl-<version>.apk` | Enable "Install unknown apps" for your browser / file manager |
| Windows | `Wasl-<version>_x64-setup.exe` or `…_x64_en-US.msi` | Not Authenticode-signed → SmartScreen: **More info → Run anyway** |

Files received from the computer are in **Downloads/Wasl** on the phone.

Updating: the Android app offers a newer release when you open it (or from its
settings). The Windows app says there is one and opens the download; installing it
by itself needs a [signing key](docs/RELEASING.md).

---

## Quick start

| Tool | Version | Check |
|---|---|---|
| Node.js | 18+ | `node --version` |
| Rust + Cargo | 1.70+ | `rustc --version` |
| Microsoft C++ Build Tools | — | required for Tauri on Windows |
| Android Studio | Iguana+ | to build the mobile app |

<details>
<summary>Install the prerequisites on Windows</summary>

```powershell
winget install OpenJS.NodeJS.LTS
winget install Rustlang.Rustup
winget install Microsoft.VisualStudio.2022.BuildTools `
  --override "--quiet --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended"
```

Close and reopen the terminal afterwards.
</details>

**Desktop**

```powershell
cd desktop
npm install
npm run tauri dev
```

**Android**

```powershell
cd android
.\gradlew.bat installDebug
```

Or open `android/` in Android Studio and press Run.

> The phone and the computer must be on the same Wi-Fi network. Pair by scanning
> the QR code on the pairing screen.

---

## How it works

```
Scan QR  →  mDNS discovery  →  TLS handshake + fingerprint pin  →  control :50321  →  data stream :50322
```

`TRANSFER_REQUEST` over the control channel:

```json
{
  "type":        "TRANSFER_REQUEST",
  "transfer_id": "550e8400-e29b-41d4-…",
  "file_name":   "design-system.pdf",
  "file_size":   4200000,
  "tcp_port":    50322
}
```

---

## Project layout

```
android/    Kotlin + Jetpack Compose
  app/src/main/java/com/alking/wasl/
    network/   WaslClient · TcpReceiver · SecureChannel
    theme/     Color · Theme · Type
    ui/        splash · onboarding · home · discovery · pairing · transfer · history · settings

desktop/    Tauri 2 + React + TypeScript
  src/
    screens/       Dashboard · History · Settings
    components/     DeviceCard · TransferCard · Toast · …
    lib/format.ts  shared display formatters
    tokens.css     design-system tokens
  src-tauri/src/
    network.rs             TLS control + data server
    connection_manager.rs  trusted / blocked devices
    clipboard_sync.rs
    transfer_optimizer.rs

web/        Browser version and its server (web/README.md)

shared/protocol.md   JSON message spec
docs/                design spec · UI/UX review · releasing
```

---

## Releasing

Push a `vX.Y.Z` tag and [the release workflow](.github/workflows/release.yml)
builds the signed APK and Windows installers and publishes them to a GitHub
Release. Details and required secrets: [`docs/RELEASING.md`](docs/RELEASING.md).

---

## Documentation

| Document | About |
|---|---|
| [`web/README.md`](web/README.md) | The browser version: how it works, running and deploying it |
| [`shared/protocol.md`](shared/protocol.md) | Wire protocol |
| [`docs/UI-UX-Design-Spec.md`](docs/UI-UX-Design-Spec.md) | Design system and screen map |
| [`docs/ui-ux-review.html`](docs/ui-ux-review.html) | UI/UX review |
| [`docs/ui-ux-fix-plan.md`](docs/ui-ux-fix-plan.md) | Remediation plan and log |
| [`docs/RELEASING.md`](docs/RELEASING.md) | How to cut a release |
| [`CONTRIBUTING.md`](CONTRIBUTING.md) | Dev setup, conventions, roadmap |

---

## License

[MIT](LICENSE) © 2026 Wasl contributors

---

<a id="arabic"></a>

<div dir="rtl">

## وصل — بالعربية

**نقل ملفات آمن بين هاتفك وحاسوبك على شبكتك دون إنترنت، أو بين أي جهازين في أي مكان. بلا حساب.**

افتح نسخة الويب: [Cloudflare](https://conecter-app.zwnt45602.workers.dev) · [Render](https://conecter-app.onrender.com)

[الإنجليزية ↑](#wasl)

### المميزات

| | |
|---|---|
| **نقل الملفات** | تدفّق TCP مباشر عبر الشبكة — بلا رفع، بلا حدود حجم، بلا انتظار |
| **عبر الإنترنت** | أي جهاز فيه متصفح، برابط أو رمز QR أو رقم من 4 خانات؛ مشفّر ويُكمل إن انقطع |
| **تحديث من داخل التطبيق** | أندرويد ينزّل الإصدار الأحدث من داخله؛ ويندوز يخبرك به |
| **مزامنة الحافظة** | انسخ نصاً على جهاز، يظهر فوراً على الآخر |
| **مشاركة الروابط** | افتح رابطاً من متصفح جهاز على الجهاز الآخر بنقرة |
| **اكتشاف تلقائي** | mDNS يجد الأجهزة على الشبكة — بلا إدخال IP يدوي |
| **اقتران مرة واحدة** | امسح QR وثبّت بصمة الشهادة، ثم يصبح الجهاز موثوقاً |
| **موافقة صريحة** | لا يُكتب أي ملف وارد إلى القرص قبل قبولك له |

### التنزيل

من [**صفحة الإصدارات**](https://github.com/MOT1209/conecter-app/releases/latest):

| المنصّة | الملف | ملاحظة |
|---|---|---|
| Android | `Wasl-<الإصدار>.apk` | فعّل «تثبيت تطبيقات غير معروفة» |
| Windows | `Wasl-<الإصدار>_x64-setup.exe` أو `…_x64_en-US.msi` | غير موقّع Authenticode → SmartScreen: «مزيد من المعلومات ← تشغيل على أي حال» |

الملفات القادمة من الكمبيوتر تجدها على الهاتف في **التنزيلات / Wasl**.

التحديث: تطبيق أندرويد يعرض الإصدار الأحدث عند فتحه (أو من الإعدادات). تطبيق ويندوز يخبرك به ويفتح التنزيل؛ وليثبّته وحده يحتاج [مفتاح توقيع](docs/RELEASING.md).

### البدء السريع

المتطلبات: Node.js 18+ · Rust 1.70+ · Microsoft C++ Build Tools (لـ Windows) ·
Android Studio (للهاتف).

```powershell
# سطح المكتب
cd desktop && npm install && npm run tauri dev

# أندرويد
cd android && .\gradlew.bat installDebug
```

> الهاتف والحاسوب على نفس شبكة Wi-Fi. الاقتران بمسح QR من شاشة الربط.

### الأمان (نسخة البروتوكول 2)

- **TLS** على قناتي التحكم (`:50321`) والبيانات (`:50322`).
- الهاتف يثبّت **بصمة شهادة** الحاسوب ويرفض أي شهادة أخرى — يمنع رجل في المنتصف.
- توقيع **Ed25519** على كل أمر تحكّم قبل تنفيذه.
- **بوابة قبول** توقف الكتابة على القرص؛ انتهاء المهلة = رفض.
- انتهاء صلاحية الجلسة تلقائياً بعد 60 دقيقة.
- اتصالات «على شبكتي» كلها داخل الشبكة المحلية، دون منفذ خارجي. الإرسال عبر الإنترنت منفصل: انظر [`web/`](web/README.md).

التفاصيل الكاملة، وهيكل المشروع، والبروتوكول: انظر [القسم الإنجليزي ↑](#wasl)
و[`shared/protocol.md`](shared/protocol.md).

</div>

---

<div align="center">

**Developer / المطوّر:** Rashid<br>
**Studio / الاستوديو:** Alkinggame STUDIO

</div>
