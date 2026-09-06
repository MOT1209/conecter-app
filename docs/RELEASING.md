<div dir="rtl">

# إصدار نسخة جديدة

الوركفلو [`​.github/workflows/release.yml`](../.github/workflows/release.yml) يبني APK
موقّعاً ومثبّتات Windows وينشرها في GitHub Release **عند دفع وسم `v*`**.

## مرة واحدة — إعداد الأسرار

في المستودع على GitHub → **Settings → Secrets and variables → Actions → New repository secret**:

| السرّ | القيمة |
|---|---|
| `ANDROID_KEYSTORE_BASE64` | ناتج ترميز keystore الإصدار بـ base64 (انظر أدناه) |
| `ANDROID_KEYSTORE_PASSWORD` | كلمة مرور الـ store (من `android/keystore.properties` المحلي) |
| `ANDROID_KEY_PASSWORD` | كلمة مرور المفتاح |
| `ANDROID_KEY_ALIAS` | `devicelink` |
| `TAURI_SIGNING_PRIVATE_KEY` | مفتاح minisign الخاص لتوقيع حِزَم التحديث (`npx tauri signer generate`)؛ المفتاح العام مثبَّت في `desktop/src-tauri/tauri.conf.json` تحت `plugins.updater.pubkey` |
| `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | كلمة مرور مفتاح minisign أعلاه |
| `RELEASES_REPO_TOKEN` | توكن يملك صلاحية `contents:write` على مستودع النشر العام `MOT1209/wasl-releases` |

ترميز الـ keystore:

```powershell
# Windows PowerShell
[Convert]::ToBase64String([IO.File]::ReadAllBytes("$HOME\.devicelink\devicelink-release.jks")) | Set-Clipboard
```

```bash
# Git Bash / Linux / macOS
base64 -w0 ~/.devicelink/devicelink-release.jks
```

`GITHUB_TOKEN` متوفّر تلقائياً — لا يُضاف.

## كل إصدار

1. حدّث رقم الإصدار في **4 أماكن** (أو استخدم `node scripts/bump-version.mjs 0.2.1`):

   | ملف | الحقل |
   |---|---|
   | `desktop/src-tauri/tauri.conf.json` | `version` |
   | `desktop/src-tauri/Cargo.toml` | `package.version` (ثم `cargo update -p desktop` لتحديث `Cargo.lock`) |
   | `desktop/package.json` | `version` |
   | `android/app/build.gradle.kts` | `versionName` + رفع `versionCode` بمقدار 1 |

2. الالتزام والدفع مع الوسم:

   ```bash
   git commit -am "release: v0.2.1"
   git tag v0.2.1
   git push origin main v0.2.1
   ```

3. تابع تبويب **Actions**. خلال ~10–15 دقيقة يظهر الإصدار على صفحة Releases
   الخاصة بمستودع النشر العام
   [`MOT1209/wasl-releases`](https://github.com/MOT1209/wasl-releases/releases)
   (المستودع المصدري خاص، وروابط التحديث الذاتي يجب أن تكون بلا توكن) ومعه:
   - `Wasl-0.2.1.apk`
   - `Wasl-0.2.1_x64_en-US.msi`
   - `Wasl-0.2.1_x64-setup.exe`
   - `Wasl-0.2.1_x64-setup.exe.sig` + `latest.json` — يقرؤهما محدِّث سطح المكتب

   وسم يحوي `-` (مثل `v0.2.1-rc1`) يُنشر كـ **pre-release**. الـ pre-release
   يُثبَّت يدوياً فقط ولا يُحدِّث نفسه ذاتياً: نقطة المحدِّث هي
   `releases/latest` وGitHub لا يجعل الـ pre-release هو `latest` أبداً.

## تجربة بدون وسم حقيقي

**Actions → Release → Run workflow**، وأدخل `tag = v0.0.0-test`. احذف الإصدار والوسم بعدها.

## ملاحظات

- مثبّتات Windows غير موقّعة Authenticode → تحذير SmartScreen عند الفتح
  («مزيد من المعلومات → تشغيل على أي حال»). توقيع الكود يحتاج شهادة مدفوعة.
- APK يحتاج تفعيل «تثبيت تطبيقات غير معروفة» على الهاتف.
- **التحديث الذاتي مفعّل**: سطح المكتب عبر `tauri-plugin-updater` (يقرأ `latest.json`
  الموقّع بـ minisign)، وأندرويد يفحص أحدث إصدار على `wasl-releases` وينزّل
  الـ APK الجديد ثم يسلّمه لمثبّت النظام (يجب أن يحمل نفس مفتاح التوقيع).
- `GITHUB_TOKEN` التلقائي يكفي لقراءة المستودع؛ النشر إلى `wasl-releases`
  يستخدم `RELEASES_REPO_TOKEN`.

</div>
