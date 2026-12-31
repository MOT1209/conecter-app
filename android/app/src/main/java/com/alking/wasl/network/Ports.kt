package com.alking.wasl.network

/**
 * The fixed ports the desktop listens on. These are wire constants shared with
 * the desktop (`CONTROL_PORT` / `DATA_PORT` in `desktop/src-tauri/src/lib.rs`) —
 * changing one means changing both.
 */
object WaslPorts {
    /** WebSocket control channel (pairing, auth, transfer negotiation). */
    const val CONTROL = 50321

    /** TLS data channel the file bytes stream over. */
    const val DATA = 50322
}

/** Length of the pairing code; matches PAIRING_CODE_LEN in the desktop's security.rs. */
const val PAIRING_CODE_LENGTH = 12

/**
 * Clean up a typed code. The alphabet is Crockford base32, which has no I, L, O
 * or U, so the look-alikes can be mapped back; separators are dropped.
 */
fun normalizePairingCode(input: String): String =
    input.uppercase(java.util.Locale.ROOT)
        .replace('O', '0').replace('I', '1').replace('L', '1')
        .filter { it in "0123456789ABCDEFGHJKMNPQRSTVWXYZ" }
        .take(PAIRING_CODE_LENGTH)

/**
 * The last thing on a data channel, from the side that received: the file is
 * verified and saved. Only sent to, and expected from, a peer that said it does.
 */
internal const val RECEIPT_SAVED = 1
