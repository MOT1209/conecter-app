package com.alking.wasl.ui.history

import org.junit.Assert.assertEquals
import org.junit.Test

class TransferOrderingTest {

    private fun row(id: String, createdAt: Long) = mapOf<String, Any>("id" to id, "created_at" to createdAt)

    @Test
    fun `recentTransfers keeps the newest five in newest-first order`() {
        val history = listOf(
            row("c", 30),
            row("a", 10),
            row("e", 50),
            row("b", 20),
            row("d", 40),
            row("f", 60),
        )

        assertEquals(
            listOf("f", "e", "d", "c", "b"),
            recentTransfers(history).map { it["id"] },
        )
    }

    @Test
    fun `sortedTransfers tolerates a missing timestamp`() {
        val history = listOf(
            row("old", 10),
            mapOf<String, Any>("id" to "unknown"),
            row("new", 20),
        )

        assertEquals(
            listOf("new", "old", "unknown"),
            sortedTransfers(history).map { it["id"] },
        )
    }
}
