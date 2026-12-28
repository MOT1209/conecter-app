package com.alking.wasl.ui.history

/**
 * Transfer-history ordering shared by the home and history screens.
 *
 * `DatabaseHelper.getTransferHistory()` already returns rows newest-first
 * (`ORDER BY created_at DESC`). Sorting here as well keeps both screens
 * correct if that query ever changes, and stops the "recent transfers" slice
 * from accidentally picking the oldest rows.
 */

/** [history] ordered by `created_at`, newest first. Rows without a timestamp go last. */
fun sortedTransfers(history: List<Map<String, Any>>): List<Map<String, Any>> =
    history.sortedByDescending { (it["created_at"] as? Long) ?: Long.MIN_VALUE }

/** The [limit] most recent transfers, newest first. */
fun recentTransfers(history: List<Map<String, Any>>, limit: Int = 5): List<Map<String, Any>> =
    sortedTransfers(history).take(limit)
