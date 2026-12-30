package com.alking.wasl.update

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class UpdateCheckerTest {

    @Test
    fun higherPatchIsNewer() {
        assertTrue(isNewerVersion("0.2.1", "0.2.0"))
        assertFalse(isNewerVersion("0.2.0", "0.2.1"))
    }

    @Test
    fun sameVersionIsNotNewer() {
        assertFalse(isNewerVersion("1.0.0", "1.0.0"))
    }

    @Test
    fun tenComparesAboveNine() {
        assertTrue(isNewerVersion("0.10.0", "0.9.0"))
    }

    @Test
    fun preReleaseIsOlderThanItsRelease() {
        // The bug this guards: "1.2.0-rc1" must not outrank "1.2.0".
        assertFalse(isNewerVersion("1.2.0-rc1", "1.2.0"))
        assertTrue(isNewerVersion("1.2.0", "1.2.0-rc1"))
    }

    @Test
    fun laterPreReleaseIsNewer() {
        assertTrue(isNewerVersion("1.2.0-rc2", "1.2.0-rc1"))
    }

    @Test
    fun vPrefixAndWhitespaceTolerated() {
        assertTrue(isNewerVersion(" v0.3.0 ", "0.2.9"))
    }

    @Test
    fun releaseNotesAreShownAsPlainText() {
        assertEquals(
            "وصل 0.5.0\n\nالجديد\n- شكل جديد",
            plainNotes("<div dir=\"rtl\">\r\n\r\n## وصل 0.5.0\r\n\r\n### الجديد\r\n- **شكل جديد**\r\n\r\n</div>"),
        )
    }
}
