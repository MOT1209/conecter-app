# Contributing to Wasl

## Development setup

**Prerequisites:** Node.js 18+, Rust 1.70+ (`rustup`), the Microsoft C++ Build
Tools (Windows, for Tauri), and Android Studio (Iguana+) for the mobile app.

### Desktop (`desktop/`)

```bash
cd desktop
npm install
npm run tauri dev          # run the app
npx tsc --noEmit           # type-check the frontend
(cd src-tauri && cargo check)
```

### Android (`android/`)

```bash
cd android
./gradlew installDebug     # build + install a debug build
./gradlew test             # unit tests
```

Or open `android/` in Android Studio and press Run.

> Phone and computer must be on the same Wi-Fi network. Pair by scanning the QR
> code on the pairing screen.

## Commit and PR conventions

- [Conventional Commits](https://www.conventionalcommits.org/): `feat(desktop): …`,
  `fix(android/ui): …`, `docs: …`, `ci: …`, `chore: …`.
- Branch off `main`; keep PRs focused; describe what changed and why.
- Run the type-check / `cargo check` / lint for whatever you touched before opening
  the PR.

## Releasing

Pushing a `vX.Y.Z` tag triggers `.github/workflows/release.yml`, which builds the
signed Android APK and Windows installers and publishes a GitHub Release. See
[`docs/RELEASING.md`](docs/RELEASING.md).

## Roadmap — before 1.0

- [ ] Change the Android application id from `com.example.devicelink` to an owned
      namespace (desktop already uses `com.wasl.app`), and with it rename the
      Kotlin package plus the leftover `DeviceLink*` internal identifiers
      (`DeviceLinkClient`, `DeviceLinkTheme`, the `_devicelink._tcp` mDNS service
      type, the `devicelink*.db` / `devicelink_pairings` storage keys). These are
      wire/storage identifiers, so desktop and Android must change together.
- [ ] Finish RTL support and bundle an Arabic font on Android (done on desktop).
- [ ] Generate the design tokens from one source (`design/tokens.json`) so
      `desktop/src/tokens.css` and `android/.../theme/Color.kt` can't drift.
- [ ] Apply the Wasl teal mark to the Android launcher icon (currently the
      Android Studio template robot).
- [ ] Rename the repository `conecter-app` → `wasl`.
- [ ] Sign the Windows installers (Authenticode) to drop the SmartScreen warning.

## Notes

`docs/UI-UX-Design-Spec.md` §2.1 still lists an outdated blue palette. The shipped
brand color is teal — `#009E89` (light) / `#00BFA5` (dark); the source of truth is
`desktop/src/tokens.css` and `android/app/src/main/java/com/example/devicelink/theme/Color.kt`.
