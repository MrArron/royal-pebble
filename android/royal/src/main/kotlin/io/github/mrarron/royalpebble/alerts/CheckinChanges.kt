package io.github.mrarron.royalpebble.alerts

/**
 * Check-in label changes worth a phone alert. The price script labels a booking "TBD" (or leaves
 * it blank) whenever its check-in lookup fails or times out, so a label is only trusted when it is
 * a real one. Each booking's last real label is remembered; a change is only a new real label that
 * differs from the last real one (for example `Opens Dec 10 08:00 AM` to `Open now`). A failed or
 * partial run never alerts, and never becomes the thing the next run is compared with.
 */
object CheckinChanges {
    data class Change(val reservationId: String, val old: String, val new: String)

    data class Result(val changes: List<Change>, val known: Map<String, String>)

    fun isReal(label: String?): Boolean {
        val t = label?.trim().orEmpty()
        return t.isNotEmpty() && !t.equals("TBD", ignoreCase = true)
    }

    private val NUMERIC = Regex("""(\d{1,2})/(\d{1,2})/(\d{2,4}) (\d{1,2}):(\d{2}) ([AaPp][Mm])""")
    private val NAMED = Regex("""([A-Z][a-z]{2}) (\d{1,2}) (\d{1,2}):(\d{2}) ([AaPp][Mm])""")
    private val MONTHS = listOf("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")

    private fun hour24(h: Int, ampm: String) = (h % 12) + if (ampm.equals("pm", ignoreCase = true)) 12 else 0
    private fun hour12(h: Int) = if (h % 12 == 0) 12 else h % 12

    /**
     * The same label with every time in it moved by [deltaMin] minutes, in the label's own format. A zone change
     * (the ship moving to Atlantic time, the phone following it) moves how the label reads, not when check-in opens,
     * so an old label shifted by the zone change should equal the new one.
     */
    fun shift(label: String, deltaMin: Int): String {
        var out = NUMERIC.replace(label) { m ->
            val yy = m.groupValues[3]
            val year = if (yy.length == 2) 2000 + yy.toInt() else yy.toInt()
            val t = runCatching { java.time.LocalDateTime.of(year, m.groupValues[1].toInt(), m.groupValues[2].toInt(), hour24(m.groupValues[4].toInt(), m.groupValues[6]), m.groupValues[5].toInt()).plusMinutes(deltaMin.toLong()) }.getOrNull()
                ?: return@replace m.value
            "%02d/%02d/%s %02d:%02d %s".format(t.monthValue, t.dayOfMonth, if (yy.length == 2) "%02d".format(t.year % 100) else t.year.toString(),
                hour12(t.hour), t.minute, if (t.hour < 12) "AM" else "PM")
        }
        out = NAMED.replace(out) { m ->
            val mon = MONTHS.indexOf(m.groupValues[1]) + 1
            if (mon == 0) return@replace m.value
            val t = runCatching { java.time.LocalDateTime.of(2000, mon, m.groupValues[2].toInt(), hour24(m.groupValues[3].toInt(), m.groupValues[5]), m.groupValues[4].toInt()).plusMinutes(deltaMin.toLong()) }.getOrNull()
                ?: return@replace m.value
            "${MONTHS[t.monthValue - 1]} ${t.dayOfMonth} %02d:%02d %s".format(hour12(t.hour), t.minute, if (t.hour < 12) "AM" else "PM")
        }
        return out
    }

    /**
     * [known]: last real label per reservation. [current]: this run's label per reservation. [zoneShiftMin] is how far
     * the phone's clock moved since [known] was saved: an old label that only reads differently by that much is the
     * same moment, not a change.
     */
    fun diff(known: Map<String, String>, current: Map<String, String>, zoneShiftMin: Int = 0): Result {
        val changes = ArrayList<Change>()
        val next = HashMap(known)
        for ((id, label) in current) {
            if (!isReal(label)) continue
            val old = known[id]
            if (old != null && old != label && !(zoneShiftMin != 0 && shift(old, zoneShiftMin) == label)) changes.add(Change(id, old, label))
            next[id] = label
        }
        return Result(changes, next)
    }
}
