package io.github.mrarron.royalpebble.settings

/**
 * What the Android app sees of the watch's own messages (docs/WATCH_PROTOCOL.md,
 * Watch → phone) while PebbleKit JS answers them: the app's own, redundant check
 * that the watch really saved the data. Plain Kotlin; the app side only passes
 * the message's numbers and bytes in and keeps the records in SharedPreferences.
 */
object WatchSeen {
    /** SAVED's `saved_cutoff` when everything fit. */
    const val NO_TIME = -1
    const val MSG_SAVED = 14
    const val MSG_LOG = 18
    const val CODE_ALERT_FIRED = 6
    const val ENTRY_BYTES = 16

    /** The last SAVED message: when the app saw it, for which sailing, and what it said. */
    data class Saved(val atMs: Long, val sailDate: String?, val cutoff: Int, val bytes: Int, val max: Int) {
        val full: Boolean get() = cutoff != NO_TIME

        fun encode(): String = listOf(atMs, sailDate ?: "", cutoff, bytes, max).joinToString("|")

        /** The log line, no cruise text: `saved 5120 of 60000 bytes, nothing dropped`. */
        fun describe(): String = "saved $bytes of $max bytes, " +
            (if (full) "FULL from cruise minute $cutoff" else "nothing dropped")

        companion object {
            fun decode(s: String?): Saved? {
                val p = s?.split("|") ?: return null
                if (p.size != 5) return null
                return Saved(p[0].toLongOrNull() ?: return null, p[1].ifEmpty { null }, p[2].toIntOrNull() ?: return null,
                    p[3].toIntOrNull() ?: return null, p[4].toIntOrNull() ?: return null)
            }
        }
    }

    /** The last alert the watch reported firing (a LOG entry, code 6). [late] is seconds after its time. */
    data class Alert(val atMs: Long, val late: Int, val opened: Boolean, val count: Int = 1) {
        fun encode(): String = listOf(atMs, late, if (opened) 1 else 0, count).joinToString("|")

        companion object {
            fun decode(s: String?): Alert? {
                val p = s?.split("|") ?: return null
                if (p.size != 4) return null
                return Alert(p[0].toLongOrNull() ?: return null, p[1].toIntOrNull() ?: return null, p[2] == "1",
                    p[3].toIntOrNull() ?: return null)
            }
        }
    }

    /** One 16-byte usage log record: `at` seconds since 1970, the code, and its x, a, b, c. */
    data class Entry(val at: Long, val code: Int, val x: Int, val a: Int, val b: Int, val c: Int)

    private fun i16(b: ByteArray, i: Int): Int = ((b[i].toInt() and 0xFF) or (b[i + 1].toInt() shl 8))  // signed
    private fun i32(b: ByteArray, i: Int): Int = (b[i].toInt() and 0xFF) or ((b[i + 1].toInt() and 0xFF) shl 8) or
        ((b[i + 2].toInt() and 0xFF) shl 16) or (b[i + 3].toInt() shl 24)

    /** The records in a LOG message's `log_entries`, little-endian, 16 bytes each (a short tail is ignored). */
    fun entries(bytes: ByteArray): List<Entry> {
        val out = ArrayList<Entry>()
        var i = 0
        while (i + ENTRY_BYTES <= bytes.size) {
            out += Entry(i32(bytes, i).toLong() and 0xFFFFFFFFL, bytes[i + 4].toInt() and 0xFF, bytes[i + 5].toInt() and 0xFF,
                i16(bytes, i + 6), i32(bytes, i + 8), i32(bytes, i + 12))
            i += ENTRY_BYTES
        }
        return out
    }

    /** The newest alert-fired entry in a LOG message, folded into [prev]; null when it holds none. */
    fun alertFrom(bytes: ByteArray, prev: Alert?): Alert? {
        val fired = entries(bytes).filter { it.code == CODE_ALERT_FIRED }
        if (fired.isEmpty()) return null
        val last = fired.last()
        // The entry's own time is when it fired on the watch.
        return Alert(last.at * 1000, last.a, last.c == 1, (prev?.count ?: 0) + fired.size)
    }

    /** Whether SAVED is worth a log line: it differs from the one before, or the last line was 10 minutes ago. */
    fun worthLogging(prev: Saved?, now: Saved, lastLoggedMs: Long): Boolean =
        prev == null || prev.cutoff != now.cutoff || prev.bytes != now.bytes || prev.max != now.max ||
            now.atMs - lastLoggedMs >= 10 * 60_000
}
