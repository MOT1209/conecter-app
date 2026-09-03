# خطة إصلاح واجهة DeviceLink

مرجع البنود: `docs/ui-ux-review.html`. الحالة: ⬜ لم يبدأ · 🔄 جارٍ · ✅ منجز · ⏭️ يحتاج تحقق على جهاز/بيئة الفريق.

---

## الدفعة 1 — أساس سطح المكتب (RTL + الخط + الوسوم)

| # | البند | ملفات | الحالة |
|---|-------|-------|--------|
| 1.1 | `index.html`: `lang="ar" dir="rtl"`، عنوان DeviceLink، وصف، خلفية أولية | `desktop/index.html` | ✅ |
| 1.2 | خطوط offline (IBM Plex Sans Arabic + Inter + IBM Plex Mono) عبر `@fontsource`، حذف `@import` من Google | `desktop/package.json` · `src/main.tsx` · `src/index.css` · `src/tokens.css` | ✅ |
| 1.3 | تحديث CSP لإسقاط نطاقات Google، وعنوان نافذة Tauri | `desktop/src-tauri/tauri.conf.json` | ✅ |
| 1.4 | استبدال الخصائص الفيزيائية بمنطقية (`*-inline-start` …) + عكس الشيفرون | `src/App.css` · `src/index.css` · `src/screens/HistoryScreen.tsx` · `src/components/DeviceCard.tsx` | ✅ |

## الدفعة 2 — تجربة الاستخدام وإمكانية الوصول (سطح المكتب)

| # | البند | ملفات | الحالة |
|---|-------|-------|--------|
| 2.1 | تمرير `onPause/onResume/onCancel` إلى `TransferCard` + أوامر Tauri | `src/App.tsx` · `src/screens/Dashboard.tsx` | ✅ |
| 2.2 | تحويل `toggle` إلى `<button role="switch" aria-checked>` | `src/screens/SettingsScreen.tsx` · `src/screens/Dashboard.tsx` · `src/App.css` | ✅ |
| 2.3 | `toast-container` → `role="status" aria-live`، حدّ 3، زر إغلاق 32px | `src/components/Toast.tsx` · `src/index.css` | ✅ |
| 2.4 | منطقة الإفلات: ربط `onDragDropEvent` من Tauri أو إزالة الـ affordance الكاذبة | `src/screens/Dashboard.tsx` | ✅ |
| 2.5 | حالات تحميل صريحة + skeleton، إزالة الـ `catch{}` الصامت | `src/App.tsx` · `src/screens/Dashboard.tsx` | ✅ |
| 2.6 | اسم الجهاز الحقيقي + حساب ETA، توحيد `speedMBps`، «—» بدل «0ث» | `src/App.tsx` · `src/components/TransferCard.tsx` | ✅ |

## الدفعة 3 — تنظيف سطح المكتب

| # | البند | ملفات | الحالة |
|---|-------|-------|--------|
| 3.1 | `src/lib/format.ts` موحّد (حجم/سرعة/مدة) | جديد + 3 ملفات | ✅ |
| 3.2 | إعادة تسمية `--color-primary-10` → `--color-primary-soft`، توحيد hover المدمّر | `src/tokens.css` · `src/App.css` · `src/index.css` | ✅ |
| 3.3 | مظهر «قيد التطوير» صريح للميزات غير المنفّذة (بلوتوث، النقل عبر الإنترنت) | `src/screens/SettingsScreen.tsx` | ✅ |
| 3.4 | توحيد تسمية «بصمة التحقق» في Dashboard + Settings | `src/screens/Dashboard.tsx` · `src/screens/SettingsScreen.tsx` | ✅ |

## الدفعة 4 — Android (Jetpack Compose)

| # | البند | ملفات | الحالة |
|---|-------|-------|--------|
| 4.1 | استخراج كل السلاسل إلى `strings.xml` + `values-en` | `res/values/strings.xml` · `res/values-en/strings.xml` · `ui/**` | ⏭️ |
| 4.2 | منصّة/حالة الجهاز الحقيقية بدل «Windows»/`online=true` | `ui/home/HomeScreen.kt` | ⏭️ |
| 4.3 | `TransferRecord` مُنمذج + `HomeUiState` sealed من الـ VM | `ui/main/*` · `ui/home/HomeScreen.kt` | ⏭️ |
| 4.4 | `key=` لكل `items()` + نقل الاشتقاق خارج جسم الـ composable | `ui/home/HomeScreen.kt` | ✅ |
| 4.5 | تمرير الألوان عبر `MaterialTheme.colorScheme` بدل ثوابت light | `theme/*` · `ui/home/HomeScreen.kt` | ⏭️ |
| 4.6 | `Icons.AutoMirrored` + `contentDescription` ذو معنى | `ui/**` | ⏭️ |
| 4.7 | 3 حالات اتصال + حالة «لا أجهزة» مع إعادة بحث | `ui/home/HomeScreen.kt` · VM | ⏭️ |
| 4.8 | ربط/إخفاء الأزرار المعطّلة، استبدال «⇄» | `ui/home/HomeScreen.kt` | ⏭️ |
| 4.9 | `NavigationBar` سفلي (3 تبويبات) | `Navigation.kt` · `ui/**` | ⏭️ |
| 4.10 | `FontFamily` مخصّص يدعم العربية | `theme/Type.kt` · `res/font/` | ⏭️ |

## الدفعة 5 — المنظومة والوثائق

| # | البند | ملفات | الحالة |
|---|-------|-------|--------|
| 5.1 | `design/tokens.json` + سكربت توليد `tokens.css` و`Color.kt`/`Type.kt` | جديد | ⬜ |
| 5.2 | تحويل §12/§13 في الوثيقة إلى جدول حالة (منفّذ/جزئي/مخطط) | `docs/UI-UX-Design-Spec.md` | ✅ |
| 5.3 | ملاحظة إعادة تسمية حزمة Android من `com.example` + مجلد `conecter` | README / issue | ⬜ |
| 5.4 | `@Preview` (فاتح/داكن/RTL) + لقطات Playwright | جديد | ⬜ |

---

## سجل التنفيذ

### 2026-09-03 — الدفعة 1 ✅
RTL (`dir=rtl` + خصائص منطقية + عكس الشيفرون)، خطوط عربية offline عبر @fontsource (بناء ناجح، لا Google)، CSP نظيف، وسوم `index.html`، عنوان نافذة + حد أدنى للمقاس.

### 2026-09-03 — الدفعتان 2 و3 ✅ (سطح المكتب)
- **2.1** أمر `control_transfer` (PAUSE/RESUME/CANCEL) في Rust؛ حلقتا الإرسال والاستقبال تحترمانه؛ الأزرار موصولة في `TransferCard`.
- **2.2** كل `toggle` صار `<button role="switch" aria-checked>` + دعم `disabled`.
- **2.3** `toast-container` = `role="status" aria-live`، حدّ 3 إشعارات، زر إغلاق 32px بعنوان.
- **2.4** السحب والإفلات موصول عبر `getCurrentWebview().onDragDropEvent` (مسارات حقيقية)، وأُزيلت الرسالة المضلِّلة؛ منطقة الإفلات صارت `role="button"` بلوحة مفاتيح.
- **2.5** حالة `booted` + صفوف skeleton بدل وميض «لا عمليات»، و`console.warn` بدل `catch{}` صامت.
- **2.6** `speed_mbps` صار MB/s فعلياً (كان megabit)، حساب ETA حقيقي، «—» بدل «0ث» واسم جهاز وهمي.
- **3.1** `src/lib/format.ts` موحّد يستخدمه Dashboard/History/TransferCard.
- **3.2** `--color-primary-10` → `--color-primary-soft`؛ `--color-error-hover` بدل `opacity:.88`.
- **3.3** «بلوتوث» و«النقل عبر الإنترنت» صارا شارة «قيد التطوير» بدل toggle كاذب.
- **3.4** «بصمة التحقق» موحّدة في Dashboard + Settings.

تحقق: `tsc` ✅ · `vite build` ✅ · `cargo check` ✅ (تحذيرات قديمة فقط). لم يُشغَّل التطبيق فعلياً — يحتاج تجربة يدوية للنقل والـ RTL البصري.

### 2026-09-03 — الدفعة 4 (جزئي) + الدفعة 5 (جزئي)
- **4.4 ✅** `items(discoveredDevices, key = { it.id })` و`items(count=…, key=…)` للسجل مع اشتقاق `asReversed()` خارج المسار الساخن.
- **5.2 ✅** وثيقة `UI-UX-Design-Spec.md`: جدول حالة حيّ بدل ادعاء «جاهز، لا تخمين».
- **متبقٍّ (Android):** 4.1/4.2/4.3/4.5/4.6/4.7/4.8/4.9/4.10 — تحتاج بيئة Gradle/Android SDK للبناء والتحقق. لم تُنفَّذ لتجنّب دفع Kotlin غير مُختبَر عبر 12 ملف واجهة. تُنفَّذ في PR منفصل على جهاز به Android Studio.
- **متبقٍّ (منظومة):** 5.1 مولّد `design/tokens.json` · 5.3 إعادة تسمية حزمة `com.example` · 5.4 معاينات/لقطات.
