package com.alking.wasl.internet

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class SavedFileTest {
    @get:Rule val folder = TemporaryFolder()

    @Test fun `names cannot leave the folder`() {
        assertEquals("_.._etc_passwd", SavedFile.safeName("/../etc/passwd"))
        assertEquals("_x", SavedFile.safeName("../x".removePrefix("..")))
        assertEquals("file", SavedFile.safeName(".."))
        assertEquals("صورة العائلة.png", SavedFile.safeName("صورة العائلة.png"))
    }

    @Test fun `long names keep their extension`() {
        val name = SavedFile.safeName("ا".repeat(300) + ".mp4")
        assertEquals(150, name.length)
        assertTrue(name.endsWith(".mp4"))
    }

    @Test fun `an existing file is not replaced`() {
        folder.newFile("a.txt")
        folder.newFile("a (1).txt")
        assertEquals("a (2).txt", SavedFile.freeName(folder.root, "a.txt").name)
    }
}
