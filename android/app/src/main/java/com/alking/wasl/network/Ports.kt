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

/** Length of the numeric code shown for typed pairing. */
const val PAIRING_CODE_LENGTH = 8
