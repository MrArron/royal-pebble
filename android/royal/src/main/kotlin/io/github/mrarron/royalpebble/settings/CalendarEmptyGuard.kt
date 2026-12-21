package io.github.mrarron.royalpebble.settings

/**
 * An empty Royal calendar must never replace a calendar that had entries. A reply with no entries during a
 * Royal outage (seen at sea: six in a row, each answered in under 2 s) is not the guest clearing their plan.
 * The first empty reply after a non-empty one is ignored; a second one in a row is believed.
 */
object CalendarEmptyGuard {
    /** What to do with a read of [size] entries, given the last non-empty size and how many empty replies came since. */
    fun ignore(size: Int, lastNonEmpty: Int, emptyStreak: Int): Boolean = size == 0 && lastNonEmpty > 0 && emptyStreak < 1

    fun note(lastNonEmpty: Int): String = "empty reply ignored (the last good read had $lastNonEmpty entries, kept)"
}
