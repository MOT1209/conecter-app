# Wasl Protocol v2

Version 2 replaces the plaintext v1 protocol. Both channels are TLS, every
control message is authenticated, and no file is ever written without the
receiving user's explicit consent.

## Threat model

Everything runs on a LAN the user does not control — a café, an office, a
shared flat. The protocol assumes an attacker who can read and inject traffic
on that network, and who can answer mDNS queries. It does **not** defend
against an attacker with code execution on either device.

## 1. Pairing (out of band)

mDNS is unauthenticated, so it never carries anything a peer must trust. It
advertises only:

| TXT key | Value                                       |
|---------|---------------------------------------------|
| `v`     | `2`                                         |
| `fp`    | first 16 hex chars of the TLS fingerprint   |
| `tls`   | `1`                                         |

The instance name is `dl-<opaque id>`. The user's device name is **not**
broadcast — it is exchanged only after the channel is authenticated.

Trust is bootstrapped by the QR code the desktop displays, which encodes:

```json
{
  "version": 2,
  "ip": "192.168.1.20",
  "control_port": 50321,
  "data_port": 50322,
  "device_id": "win_pc_ab12cd34ef56",
  "device_name": "AIHMO-PC",
  "tls_fingerprint": "<64 hex chars, SHA-256 of the DER certificate>",
  "public_key": "<64 hex chars, Ed25519>",
  "pairing_code": "7K3M9QXV2B4D"
}
```

(On the wire the QR uses short keys: `v ip cp dp id fp pc`.)

`pairing_code` is 12 random Crockford base32 symbols (60 bits), valid for 5
minutes and for enrolling **one** phone. It proves to the desktop that the phone
was in front of its screen. A phone that cannot scan types the code instead; it
then sends `PAIR_CODE_VERIFY { nonce }` (32 random bytes, hex) and accepts the
certificate it saw only if the desktop answers with

    HMAC-SHA256(code, "wasl-pair-desktop:<nonce>:<tls_fingerprint>")

Anyone on the network can request that value and guess the code offline, so its
length is the security margin: it must not be shortened.

The phone stores the fingerprint and pins it. A certificate that does not match
is rejected — this is what makes a self-signed certificate safe here, and it is
why a device that has not been paired by QR cannot be connected to at all.

## 2. Control channel — `wss://<ip>:50321/control`

TLS, with the phone pinning the desktop's certificate.

### Handshake

```
desktop → phone   AUTH_CHALLENGE { challenge, server_public_key }
phone   → desktop AUTH_RESPONSE  { device_id, device_name, platform,
                                   public_key, signature, tcp_port,
                                   data_fingerprint, pairing_proof? }
desktop → phone   AUTH_OK        { session_id, session_token, expires_at }
                  ...or AUTH_FAILED { reason? }, and the connection closes
```

`signature` is Ed25519 over the ASCII bytes of `"<challenge>:<device_id>"`.
Binding the device id into the signed payload means a captured signature cannot
be replayed under a different identity.

The desktop then checks:

1. The signature verifies against the presented `public_key`.
2. The device is not blocked.
3. The device is paired. Either `pairing_proof` is valid, which binds
   `public_key` to `device_id`, marks it trusted and uses up the code; or the
   device is already trusted and presents the same key it paired with.

`pairing_proof` is sent only on the first connection after pairing:

    HMAC-SHA256(code, "wasl-pair-phone:<challenge>:<device_id>:<public_key>:<tls_fingerprint>")

A device is **not** trusted merely by connecting: with neither, it gets
`AUTH_FAILED { reason: "PAIRING_REQUIRED" }` and no session. Phones paired before
this rule existed must pair once more.

`data_fingerprint` is the phone's own certificate fingerprint, used to pin the
desktop→phone data channel. It is only believed because it arrives inside this
already-authenticated exchange.

### Authenticated messages

Every message after `AUTH_OK` must carry `session_token`. A message with a
missing, wrong, or expired token closes the connection.

| Type               | Direction | Purpose                                |
|--------------------|-----------|----------------------------------------|
| `TRANSFER_REQUEST` | both      | offer a file, awaiting consent         |
| `TRANSFER_RESPONSE`| both      | `{ transfer_id, accepted, confirms }`  |
| `TRANSFER_CONTROL` | both      | `PAUSE` / `RESUME` / `CANCEL`          |
| `HEARTBEAT`        | phone     | liveness; answered by `HEARTBEAT_ACK`  |
| `CLIPBOARD_SYNC`   | both      | clipboard text                         |
| `LINK_SHARE`       | both      | a URL to open on the other device      |

`CLIPBOARD_SYNC` is applied only when the receiver has clipboard sync enabled.
The desktop also mirrors its own clipboard to connected phones (1.5 s poll) while
both "sync" and "auto-sync" are on. `LINK_SHARE` currently flows phone → desktop
only — the desktop has no share-link UI yet. The receiver opens `http(s)` URLs and
ignores every other scheme.

## 3. Consent

`TRANSFER_REQUEST` never auto-accepts. The receiving side raises a dialog and
waits up to **30 seconds**; a timeout is a rejection. Only on acceptance is the
`transfer_id` registered with the data channel.

## 4. Data channel — TLS on port 50322

The receiver's certificate is pinned: by QR fingerprint for phone→desktop, by
`data_fingerprint` for desktop→phone.

### Preamble

| Direction        | Preamble                                            |
|------------------|-----------------------------------------------------|
| phone → desktop  | `transfer_id` (36 B ASCII) + `session_token` (36 B) |
| desktop → phone  | `transfer_id` (36 B ASCII)                          |

The desktop verifies both that the `transfer_id` was approved **and** that the
session token matches the session that requested it, so a second device on the
network cannot ride an approval it did not earn.

### Frames

```
[ chunk_index : u32 big-endian ]
[ data_len    : u32 big-endian ]   0 < data_len <= 4 MiB
[ data        : data_len bytes ]
[ sha256      : 32 bytes        ]
```

A chunk whose SHA-256 does not match aborts the transfer and deletes the
partial file. `data_len` outside the valid range aborts immediately — it would
otherwise be an allocation the sender controls.

The stream ends when the connection closes.

### Receipt

A receiver that answered with `confirms: true` reads exactly the declared size,
and once the file is verified and saved sends one byte, `0x01`, back on the same
connection. The sender reports success only when that byte arrives (it waits up
to 120 s). On any failure the receiver just closes. Peers up to 0.5.1 send no
`confirms`, and for them the sender does not wait.

## 5. Storage and progress

Received files land in `Downloads/Wasl` (desktop) or the app-private
`Wasl` folder (phone). Filenames are stripped of path separators and the
resolved path is verified to stay inside that directory.

Progress is persisted at most every 500 ms, or on a 10% jump. Writing once per
chunk previously capped throughput around 5 MB/s and wore down flash storage;
the UI updates from memory and is unaffected.

## 6. Key storage

| Material                 | Desktop                                    | Phone                          |
|--------------------------|--------------------------------------------|--------------------------------|
| TLS certificate + key    | `%LOCALAPPDATA%\Wasl\security\`      | PKCS#12 in app-private storage |
| Ed25519 identity         | `identity.pk8`, same folder                | raw seed in app-private storage|
| Paired peers             | `devices` table in `wasl_desktop.db`       | `SharedPreferences`            |

Both identities persist across restarts, so a fingerprint a peer pinned stays
valid.
