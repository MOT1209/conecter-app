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

3. تابع تبويب **Actions**. خلال ~10–15 دقيقة يظهر الإصدار على
   [صفحة Releases](../../releases) ومعه:
   - `DeviceLink-0.2.1.apk`
   - `DeviceLink-0.2.1_x64_en-US.msi`
   - `DeviceLink-0.2.1_x64-setup.exe`

   وسم يحوي `-` (مثل `v0.2.1-rc1`) يُنشر كـ **pre-release**.

## تجربة بدون وسم حقيقي

**Actions → Release → Run workflow**، وأدخل `tag = v0.0.0-test`. احذف الإصدار والوسم بعدها.

## ملاحظات

- مثبّتات Windows غير موقّعة Authenticode → تحذير SmartScreen عند الفتح
  («مزيد من المعلومات → تشغيل على أي حال»). توقيع الكود يحتاج شهادة مدفوعة.
- APK يحتاج تفعيل «تثبيت تطبيقات غير معروفة» على الهاتف.
- لا تحديث ذاتي داخل التطبيق — التحديث بتنزيل النسخة الأحدث من صفحة Releases.

</div>
