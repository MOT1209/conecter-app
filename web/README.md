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
- **Consent.** Nothing is sent until the receiver accepts. Two devices per link.
- **Resume.** If the connection drops while both pages stay open, transfers
  continue from the last byte received.
- **Texts and links** go the same way and arrive without a prompt.
- **More to send:** folders (as a zip, up to 4 GB), camera photos and voice notes,
  with an option to shrink photos.
- **Arabic and English,** following the browser's language.
- **On the home screen.** The site installs like an app. On Android it then
  appears in the share menu of the gallery and other apps; iPhone does not let
  web apps do that.

## Limits

- Both pages must stay open until the transfer finishes.
- Some networks block direct connections. Those need a TURN server, which relays
  the (still encrypted) traffic; set it in `ICE_SERVERS`.
- Received files are held by the browser until saved, so very large files depend
  on the device's free memory and storage.
- It does not yet talk to the Wasl Android and Windows apps.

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

## Deploy

It needs a host that runs a long-lived Node process with WebSockets, as a single
instance (rooms live in memory). [`render.yaml`](../render.yaml) sets it up on
Render. The [`Dockerfile`](../Dockerfile) in the repository root works on Render
and elsewhere.

## Test

`npm test` covers encryption, the server and the transfer logic. `npm run test:e2e`
drives two real browsers and needs Playwright with Chromium.
