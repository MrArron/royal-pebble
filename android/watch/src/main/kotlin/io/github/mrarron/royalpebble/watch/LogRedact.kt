package io.github.mrarron.royalpebble.watch

/**
 * Settings > Watch and logs > Share without personal details: the test log with emails, guest names and
 * loyalty, booking and stateroom numbers replaced, so a log can be posted in a bug report. The app hands
 * over what it knows ([Secrets]: the login's email, the names and numbers from the last price check and
 * the kept bookings); on top of that every email address, every labelled loyalty number and every
 * 9-digit number (a Crown & Anchor number's length) is replaced whether known or not.
 */
object LogRedact {
    data class Secrets(
        val emails: Set<String> = emptySet(),
        /** Guest and booking names ("Jane Doe"); each part of three letters or more is replaced too. */
        val names: Set<String> = emptySet(),
        /** Booking ids, stateroom and loyalty numbers. */
        val numbers: Set<String> = emptySet(),
    )

    const val EMAIL = "[email]"
    const val NAME = "[name]"
    const val NUMBER = "[number]"

    /** The first line of a shared redacted log. */
    const val NOTE = "Redacted: emails, guest names, and loyalty, booking and stateroom numbers are replaced."

    private val EMAIL_RE = Regex("""[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}""")
    private val LOYALTY_RE = Regex("""(?i)\b(loyalty|crown\s*(?:&|and)\s*anchor|c&a|captain'?s\s+club|club\s+royale)((?:\s+(?:number|no\.?|id|#))?\s*[:#=]?\s*)\d{4,12}\b""")
    private val NINE_DIGITS = Regex("""(?<![\d.])\d{9}(?![\d.])""")

    fun redact(text: String, secrets: Secrets): String {
        var out = EMAIL_RE.replace(text, EMAIL)
        for (e in secrets.emails.filter { it.isNotBlank() }.sortedByDescending { it.length }) {
            out = out.replace(e.trim(), EMAIL, ignoreCase = true)
        }
        out = LOYALTY_RE.replace(out) { m -> m.groupValues[1] + m.groupValues[2] + NUMBER }
        // Longest first, so a full name goes before its parts.
        val names = secrets.names.flatMap { n ->
            val full = n.trim()
            listOf(full) + full.split(Regex("""[\s,]+""")).filter { it.length >= 3 }
        }.filter { it.length >= 2 }.distinct().sortedByDescending { it.length }
        for (n in names) out = Regex("""(?i)(?<![\p{L}\d])""" + Regex.escape(n) + """(?![\p{L}\d])""").replace(out, NAME)
        for (n in secrets.numbers.map { it.trim() }.filter { it.length >= 3 }.distinct().sortedByDescending { it.length }) {
            out = Regex("""(?<![\p{L}\d])""" + Regex.escape(n) + """(?![\p{L}\d])""").replace(out, NUMBER)
        }
        return NINE_DIGITS.replace(out, NUMBER)
    }
}
