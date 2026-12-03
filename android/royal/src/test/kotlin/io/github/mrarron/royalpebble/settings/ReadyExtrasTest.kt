package io.github.mrarron.royalpebble.settings

import io.github.mrarron.royalpebble.settings.Readiness.ReadyExtras
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant
import java.time.LocalDateTime
import java.time.ZoneId

class ReadyExtrasTest {
    private val utc = ZoneId.of("UTC")
    private val now = Instant.parse("2026-06-06T18:00:00Z").toEpochMilli()
    private val base = DemoBundle.make(LocalDateTime.of(2027, 3, 8, 12, 0)).bundle
    private val sail = (base["sailDate"] as JsonPrimitive).content
    private val generated = Instant.parse("2026-06-06T12:00:00Z").toEpochMilli()
    private val bundle = JsonObject(base + ("generated" to JsonPrimitive("2026-06-06T12:00:00.000Z")))

    private fun rows(x: ReadyExtras) =
        Readiness.checks(bundle, JsonObject(emptyMap()), emptyMap(), "9999", x.copy(nowMs = now, zone = utc)).drop(3)
    private fun row(x: ReadyExtras, title: String) = rows(x).firstOrNull { it.title == title }

    @Test
    fun withoutExtrasThereAreStillThreeChecks() {
        assertEquals(3, Readiness.checks(bundle, JsonObject(emptyMap()), emptyMap(), "9999").size)
    }

    @Test
    fun diningRoom() {
        assertEquals("Main Dining Room", row(ReadyExtras(dining = " Main Dining Room "), "Dining room set")!!.text)
        val none = row(ReadyExtras(), "Dining room not set")!!
        assertFalse(none.ok)
        assertTrue(none.text.contains("Cabin screen"))
    }

    @Test
    fun shipClock() {
        val ok = row(ReadyExtras(clockNote = "Ship stays on Eastern time", clock = ClockWatch.Seen(-300)), "Ship clock confirmed")!!
        assertTrue(ok.ok)
        assertEquals("Ship stays on Eastern time (phone on UTC-05:00)", ok.text)
        assertFalse(row(ReadyExtras(), "Ship clock not confirmed")!!.ok)
        // A move within 24 h wins over a note.
        val moved = ClockWatch.Seen(-240, -300, now - 3_600_000)
        val c = row(ReadyExtras(clockNote = "Eastern", clock = moved), "Phone clock changed")!!
        assertFalse(c.ok)
        assertEquals("The phone moved from UTC-05:00 to UTC-04:00 at 5:00 PM. Confirm ship time against a ship clock.", c.text)
        // An older move no longer counts.
        val old = ClockWatch.Seen(-240, -300, now - 25 * 3_600_000)
        assertNotNull(row(ReadyExtras(clockNote = "Eastern", clock = old), "Ship clock confirmed"))
    }

    @Test
    fun watchReceipt() {
        val saved = WatchSeen.Saved(now - 60_000, sail, WatchSeen.NO_TIME, 5120, 60000)
        val ok = row(ReadyExtras(saved = saved), "Watch has this data")!!
        assertTrue(ok.ok)
        assertEquals("Saved 5120 of 60000 bytes at Dec 5, 5:59 PM, nothing dropped", ok.text)
        assertFalse(row(ReadyExtras(), "Watch hasn't confirmed this data")!!.ok)
        // Saved before this download, or for another sailing: not confirmed.
        assertNotNull(row(ReadyExtras(saved = saved.copy(atMs = generated - 1)), "Watch hasn't confirmed this data"))
        assertNotNull(row(ReadyExtras(saved = saved.copy(sailDate = "2020-01-01")), "Watch hasn't confirmed this data"))
        // No sail date recorded: accepted.
        assertNotNull(row(ReadyExtras(saved = saved.copy(sailDate = null)), "Watch has this data"))
        val full = row(ReadyExtras(saved = saved.copy(cutoff = 5400)), "Watch ran out of room")!!
        assertFalse(full.ok)
        assertTrue(full.text.contains("FULL from cruise minute 5400"))
    }

    @Test
    fun alertsTested() {
        val a = row(ReadyExtras(alert = WatchSeen.Alert(now - 120_000, 3, true)), "Alerts tested")!!
        assertTrue(a.ok)
        assertEquals("Last alert fired Dec 5, 5:58 PM, 3 s late, opened the app: yes", a.text)
        assertFalse(row(ReadyExtras(), "Alerts not tested yet")!!.ok)
    }

    @Test
    fun usageLog() {
        assertEquals("42 lines kept for the test log", row(ReadyExtras(logLines = 42), "Usage log on")!!.text)
        assertFalse(row(ReadyExtras(logOn = false), "Usage log off")!!.ok)
    }

    @Test
    fun backup() {
        assertFalse(row(ReadyExtras(), "No backup yet")!!.ok)
        val rec = BackupKit.Record(now - 3_600_000, listOf(BackupKit.DATA to 20_000L, BackupKit.APK to 40_000_000L))
        val ok = row(ReadyExtras(backup = rec), "Backup saved")!!
        assertTrue(ok.ok)
        assertEquals("Dec 5, 5:00 PM: 2 files, 38.2 MB", ok.text)
        assertFalse(row(ReadyExtras(backup = rec.copy(atMs = generated - 1)), "Backup out of date")!!.ok)
    }

    @Test
    fun androidOnlyRowsAreOptional() {
        assertNull(row(ReadyExtras(), "Notifications allowed"))
        assertNull(row(ReadyExtras(), "Runs in the background"))
        assertTrue(row(ReadyExtras(notificationsOk = true), "Notifications allowed")!!.ok)
        assertFalse(row(ReadyExtras(notificationsOk = false), "Notifications blocked")!!.ok)
        assertTrue(row(ReadyExtras(backgroundOk = true), "Runs in the background")!!.ok)
        assertFalse(row(ReadyExtras(backgroundOk = false), "Background use is restricted")!!.ok)
        assertEquals(6, rows(ReadyExtras()).size)
        assertEquals(8, rows(ReadyExtras(notificationsOk = true, backgroundOk = true)).size)
    }
}

class WatchSeenTest {
    private fun entry(at: Int, code: Int, x: Int, a: Int, b: Int, c: Int): ByteArray {
        val bb = java.nio.ByteBuffer.allocate(16).order(java.nio.ByteOrder.LITTLE_ENDIAN)
        bb.putInt(at).put(code.toByte()).put(x.toByte()).putShort(a.toShort()).putInt(b).putInt(c)
        return bb.array()
    }

    @Test
    fun parsesLogEntries() {
        val bytes = entry(1_800_000_000, 1, 1, 80, 90000, 3) + entry(1_800_000_100, 6, 2, -4, 5000, 1) + byteArrayOf(1, 2, 3)
        val list = WatchSeen.entries(bytes)
        assertEquals(2, list.size)
        assertEquals(WatchSeen.Entry(1_800_000_100, 6, 2, -4, 5000, 1), list[1])
    }

    @Test
    fun findsTheNewestAlertAndCountsThem() {
        val bytes = entry(1_800_000_000, 6, 1, 7, 100, 0) + entry(1_800_000_050, 3, 1, 0, 0, 0) + entry(1_800_000_100, 6, 2, 12, 200, 1)
        val a = WatchSeen.alertFrom(bytes, WatchSeen.Alert(1, 0, false, 2))!!
        assertEquals(WatchSeen.Alert(1_800_000_100_000L, 12, true, 4), a)
        assertNull(WatchSeen.alertFrom(entry(1, 3, 0, 0, 0, 0), null))
    }

    @Test
    fun recordsRoundTrip() {
        val s = WatchSeen.Saved(1000, "2026-06-13", -1, 5120, 60000)
        assertEquals(s, WatchSeen.Saved.decode(s.encode()))
        assertEquals(s.copy(sailDate = null), WatchSeen.Saved.decode(s.copy(sailDate = null).encode()))
        assertNull(WatchSeen.Saved.decode("junk"))
        assertEquals("saved 5120 of 60000 bytes, nothing dropped", s.describe())
        assertEquals("saved 5120 of 60000 bytes, FULL from cruise minute 300", s.copy(cutoff = 300).describe())
        val a = WatchSeen.Alert(5, 3, true, 2)
        assertEquals(a, WatchSeen.Alert.decode(a.encode()))
        assertNull(WatchSeen.Alert.decode(null))
    }

    @Test
    fun logsOnChangeOrEveryTenMinutes() {
        val a = WatchSeen.Saved(0, null, -1, 100, 600)
        assertTrue(WatchSeen.worthLogging(null, a, 0))
        assertFalse(WatchSeen.worthLogging(a, a.copy(atMs = 60_000), 0))
        assertTrue(WatchSeen.worthLogging(a, a.copy(atMs = 60_000, bytes = 101), 0))
        assertTrue(WatchSeen.worthLogging(a, a.copy(atMs = 600_000), 0))
    }
}

class ClockAndKitTest {
    @Test
    fun offsets() {
        assertEquals("UTC-05:00", ClockWatch.format(-300))
        assertEquals("UTC+05:30", ClockWatch.format(330))
        assertEquals("UTC+00:00", ClockWatch.format(0))
    }

    @Test
    fun observeRecordsAMove() {
        val first = ClockWatch.observe(null, -300, 10)
        assertNull(first.changedAtMs)
        assertEquals(first, ClockWatch.observe(first, -300, 20))
        val moved = ClockWatch.observe(first, -240, 30)
        assertEquals(ClockWatch.Seen(-240, -300, 30), moved)
        assertEquals(moved, ClockWatch.Seen.decode(moved.encode()))
        assertEquals(first, ClockWatch.Seen.decode(first.encode()))
        assertTrue(ClockWatch.movedRecently(moved, 30 + 3_600_000))
        assertFalse(ClockWatch.movedRecently(moved, 30 + 25 * 3_600_000L))
        assertFalse(ClockWatch.movedRecently(first, 100))
    }

    @Test
    fun kitRecordAndNote() {
        val r = BackupKit.Record(123, listOf(BackupKit.DATA to 2048L, BackupKit.APK to 41_943_040L))
        assertEquals(r, BackupKit.Record.decode(r.encode()))
        assertNull(BackupKit.Record.decode("x"))
        assertEquals(listOf("royal-pebble-cruise-data.json (2 KB)", "royal-pebble-app.apk (40.0 MB)"), BackupKit.manifestLines(r.files))
        assertEquals("saved reinstall kit: 2 files, 40.0 MB to Downloads/Royal Pebble reinstall kit",
            BackupKit.logLine(r, "Downloads/" + BackupKit.FOLDER))
        val without = BackupKit.readme("1.6.36", "Dec 5", "Harmony", listOf(BackupKit.DATA), false)
        assertTrue(without.contains("KEEP THIS FOLDER PRIVATE"))
        assertTrue(without.contains("no watch app file"))
        assertTrue(BackupKit.readme("1.6.36", "Dec 5", "Harmony", listOf(BackupKit.PBW), true).contains("Tap ${BackupKit.PBW}"))
    }
}
