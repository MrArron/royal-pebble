package io.github.mrarron.royalpebble.royal

/**
 * The two addresses that answer Royal's calendar request. On shore both work. On a ship's Wi-Fi the usual
 * one ([API]) can answer 401 to every request, while [AWS] answers 200 to the same sign-in, so the calendar
 * reads fall back to [AWS] when [API] refuses, remember the one that worked, and ask the other again now and
 * then ([RETRY_MS]) in case the first one has recovered.
 */
object CalendarHosts {
    const val API = "https://api.rccl.com/en/royal/mobile/graphql"
    const val AWS = "https://aws-prd.api.rccl.com/en/royal/mobile/graphql"

    /**
     * How long the app stays on [AWS] before it asks [API] first again. A day: at sea [API] answered 401 all 13 times it was
     * asked every 6 hours. A change of network (ship Wi-Fi to cellular, say) asks it again at once, see [askAgain].
     */
    const val RETRY_MS = 24L * 60 * 60 * 1000

    /** Where the choice is kept between reads (the app keeps it in its settings; tests in memory). */
    interface Store {
        /** The address that worked last, null when none has been tried. */
        var url: String?
        /** When [API] was last put first although [AWS] was the one that worked. */
        var defaultTriedAt: Long
    }

    class MemoryStore(override var url: String? = null, override var defaultTriedAt: Long = 0) : Store

    /** The statuses that make the other address worth a try. */
    fun refused(status: Int): Boolean = status == 401 || status == 403

    /** The addresses to try, in order. May note that [API] is being asked again. */
    fun order(store: Store?, now: Long): List<String> {
        val pref = store?.url
        if (pref == null || pref != AWS) return listOf(API, AWS)
        if (now - (store.defaultTriedAt) >= RETRY_MS) {
            store.defaultTriedAt = now
            return listOf(API, AWS)
        }
        return listOf(AWS, API)
    }

    /** The network changed: [API] is asked first once more (on shore it answers, on a ship it may not). */
    fun askAgain(store: Store?) { store?.defaultTriedAt = 0 }

    /** [url] answered: it goes first from now on. */
    fun worked(store: Store?, url: String, now: Long) {
        if (store == null) return
        if (url == AWS && store.url != AWS) store.defaultTriedAt = now
        store.url = url
    }

    /** The address's host name, for logs and screens. */
    fun label(url: String): String = url.removePrefix("https://").substringBefore('/')

    fun at(r: HttpRequest, url: String): HttpRequest = HttpRequest(r.method, url, r.headers, r.body, r.followRedirects)
}
