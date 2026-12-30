# Wasl web

Send files between any two devices with a modern browser: phone to phone, phone
to computer, on the same Wi-Fi or across the internet. One side shares a link or
QR code, the other opens it. No install, no account.

## How it works

- **Files go directly between the browsers** over WebRTC, encrypted (DTLS). The
  server only introduces the two sides and never receives file contents.
- **The link is the key.** Its `#fragment` holds a random 128-bit secret that
  browsers never send to a server. The introduction messages are encrypted with
  a key derived from it, so the server cannot insert itself in between.
- **A four-digit code** can replace the link. It only lets a device ask to connect:
  it works once, for ten minutes, guessing is limited, and the person showing it
  must approve. The secret is then passed on encrypted (ECDH), but here, unlike
  with a link, you trust the server not to tamper with that exchange.
- **Saved devices** connect with one tap. Both sides agree to save each other and
  share a secret that stays on the two devices. Wasl has to be open on both.
- **Several devices.** A group link lets up to eight devices connect to the sender,
  who sends each its own copy, sharing the upload speed. Each connection has its own
  secret derived from the link, so anyone holding the link is trusted. Members do
  not see each other.
- **Consent.** Nothing is sent until the receiver accepts. Other links connect
  exactly two devices.
- **Resume.** Received files over 1 MB are written to the browser's private storage
  as they arrive. A transfer continues after a lost connection, after the receiver
  closed the page, or when the sender picks the same file again. What is left there
  is deleted after a week, or an hour after saving.
- **Speed.** Bytes travel over eight parallel connections, because a single WebRTC
  channel is slow on distant or lossy networks.
- **Texts and links** go the same way and arrive without a prompt.
- **More to send:** folders (as a zip, up to 4 GB), camera photos and voice notes,
  with an option to shrink photos.
- **Knowing who is there.** Both screens show the same four pictures, derived from
  the connection's own keys. A link can also be made to work only once.
- **Notifications and history.** Both stay on the device.
- **Arabic and English, light and dark,** following the device until changed.
- **The apps' download section** links to `/download/android` and
  `/download/windows`, which lead to the newest release on GitHub.
- **On the home screen.** The site installs like an app. On Android it then
  appears in the share menu of the gallery and other apps; iPhone does not let
  web apps do that.
- **In the Wasl apps.** The Android and Windows apps open this site from their
  "over the internet" button. A change here reaches them without a new release;
  what the page asks of the Android app is in `src/lib/native.ts`.

## Limits

- Bytes only move while both pages are open.
- Some networks block direct connections. Then the server passes the bytes on,
  encrypted so that it cannot read them: up to 1 GB per connection and
  `RELAY_DAILY_GB` a day in total. The receiver confirms what arrived, so the
  sender never runs far ahead of it. A TURN server in `ICE_SERVERS` avoids that.
- Saving a received file copies it, so for a moment it takes twice its size. In
  private windows without storage, files have to fit in memory (up to 1 GB).

## Run

Needs Node 22.18+. In `web/`:

```bash
npm install
```

```bash
npm run build
```

```bash
npm start
```

Then open <http://localhost:8080>. Other devices need **HTTPS**: browsers disable
the encryption API on plain `http://` addresses other than localhost.

For development run `npm start` and, in a second terminal, `npm run dev`.

| Variable      | Default            | Purpose                                 |
|---------------|--------------------|-----------------------------------------|
| `PORT`        | `8080`             | HTTP and WebSocket port                 |
| `ICE_SERVERS` | public STUN servers| JSON array of `RTCIceServer`, e.g. TURN |
| `RELAY_DAILY_GB` | `3`            | Traffic the server may relay a day; `0` turns it off |

## Deploy

The server runs two ways from the same code.

**Node** — a long-lived process with WebSockets, as a single instance (rooms live
in memory). [`render.yaml`](../render.yaml) sets it up on Render; the
[`Dockerfile`](../Dockerfile) in the repository root works there and elsewhere.

**Cloudflare Workers** — [`wrangler.jsonc`](wrangler.jsonc): the built files are
served as static assets and one Durable Object holds the connections. To deploy
from the Cloudflare dashboard, under *Workers & Pages* import this repository with:

| Setting        | Value                 |
|----------------|-----------------------|
| Project name   | `wasl`                |
| Root directory | `web`                 |
| Build command  | `npm run build`       |
| Deploy command | `npx wrangler deploy` |

`ICE_SERVERS` and `RELAY_DAILY_GB` are set as variables of the Worker. Cloudflare
does not tell the server when a device vanished without closing its connection,
so a saved device can look present for a while after it lost its network.

Moving to another address loses what browsers kept for the old one (saved devices
and history), and the apps carry the address inside them: `siteUrl` in
`android/app/build.gradle.kts`, `SITE` in `desktop/src-tauri/src/internet.rs` and
`desktop/src/lib/updater.ts`, and `connect-src` in `tauri.conf.json`.

## Test

`npm test` covers encryption, the server and the transfer logic. `npm run test:e2e`
drives two real browsers and needs Playwright with Chromium; with
`SERVER=cloudflare` it drives them against Cloudflare's runtime on this computer.

## Credits

Developer: Rashid · Alkinggame STUDIO
