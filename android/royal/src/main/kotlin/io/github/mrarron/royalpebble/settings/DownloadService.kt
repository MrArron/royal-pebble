package io.github.mrarron.royalpebble.settings

import io.github.mrarron.royalpebble.royal.CatalogResult
import io.github.mrarron.royalpebble.royal.RoyalClient
import io.github.mrarron.royalpebble.royal.RoyalException
import io.github.mrarron.royalpebble.royal.RoyalParse
import io.github.mrarron.royalpebble.store.CruiseStore
import io.github.mrarron.royalpebble.store.SaveResult
import java.time.LocalDate
import java.time.ZoneId
import java.time.ZonedDateTime

/** How a download ended. Texts are fixed wording plus counts: safe to show and to log. */
sealed class DownloadOutcome {
    /** The sailing is saved. [mineError] says why the booking details are missing (a login download only). */
    data class Done(
        val summary: String,
        val withLogin: Boolean,
        val mineError: String?,
        val bookingSummary: String?,
        val saved: SaveResult,
        /** The Cruise Planner list, when it was asked for with the same sign-in (see [DownloadService.download]'s `withCatalog`). */
        val catalog: CatalogResult? = null,
        val catalogError: String? = null,
        /** Booked sailings this download added on its own (`HM 2027-03-06`), kept without switching what the app shows. */
        val added: List<String> = emptyList(),
        /** Booked sailings it tried to add but couldn't (`HM 2027-03-06: why`); tried again on the next download. */
        val addFailed: List<String> = emptyList(),
    ) : DownloadOutcome()

    data class Failed(val error: String) : DownloadOutcome()

    /**
     * Nothing was pulled: the same sailing was downloaded [minutesAgo] minutes ago and that copy is kept
     * ([PullRules.syncIsFresh]), so Royal isn't asked for the same data twice in a few minutes.
     */
    data class Fresh(val minutesAgo: Long) : DownloadOutcome()
}

/**
 * The Cruise screen's downloads (the settings page's Download and Advanced
 * download, `src/pkjs/index.js startDownload`): signs in when asked, downloads,
 * keeps the result in the [CruiseStore] and records a failure for the screen
 * to show until the next download works.
 *
 * The password is only passed on to [RoyalClient.login]; it is never stored,
 * logged or put into an outcome here. Calls block: run them off the main thread.
 */
class DownloadService(
    private val client: RoyalClient,
    private val store: CruiseStore,
    private val zone: ZoneId = ZoneId.systemDefault(),
    private val clock: () -> Long = System::currentTimeMillis,
) {
    /** Royal's ships: the saved list when it is under 30 days old, else a fresh one (saved for next time). */
    fun ships(forceRefresh: Boolean = false): List<RoyalParse.Ship> {
        if (!forceRefresh) {
            store.ships(clock())?.let { saved -> if (saved.isNotEmpty()) return saved.map { RoyalParse.Ship(it.first, it.second) } }
        }
        val fresh = client.fetchShips()
        if (fresh.isNotEmpty()) store.saveShips(fresh.map { it.code to it.name }, clock())
        return fresh
    }

    /** Sail dates from today on (yesterday's too, for a cruise under way), as `YYYY-MM-DD`. */
    fun sailDates(shipCode: String): List<String> {
        val from = LocalDate.now(zone).minusDays(14).toString()
        return client.fetchSailDates(shipCode, from)
    }

    /** The settings page's status time: `Nov 13, 5:24p`. */
    fun stamp(): String = formatStamp(clock(), zone)

    /**
     * Downloads [sailDate] for [ship]. With [login] it also signs in and adds the
     * booking details; with [withCatalog] too it also loads the Cruise Planner list on that same sign-in.
     * A failure is recorded in the store (status) and returned. With [makeActive] false (background refresh), a sailing
     * that isn't the active one is updated where it is kept and the app keeps following the active sailing.
     */
    fun download(ship: RoyalParse.Ship, sailDate: String, login: Login? = null, withCatalog: Boolean = false, makeActive: Boolean = true,
                 signIn: io.github.mrarron.royalpebble.royal.SignInCache? = null, addBooked: Boolean = false): DownloadOutcome {
        val at = stamp()
        return try {
            var got: io.github.mrarron.royalpebble.royal.LoginDownload? = null
            var auth: io.github.mrarron.royalpebble.royal.RoyalAuth? = null
            val (bundle, mineError) = if (login != null) {
                // With [signIn], a sign-in made a few minutes ago is reused (one sign-in per refresh).
                auth = signIn?.get(login.email, login.password) { client.login(login.email, login.password) }?.first
                    ?: client.login(login.email, login.password)
                client.downloadWithAuth(ship, sailDate, auth, withCatalog).let { got = it; it.bundle to it.mineError }
            } else {
                client.download(ship, sailDate) to null
            }
            val saved = store.saveDownload(bundle, at, mineError, makeActive = makeActive)
            val (added, addFailed) = if (addBooked && auth != null) addBooked(got?.booked, auth, at) else emptyList<String>() to emptyList()
            val mine = store.bundle()?.get("mine")
            DownloadOutcome.Done(
                summary = RoyalParse.scheduleSummary(bundle["schedule"]!!),
                withLogin = login != null,
                mineError = mineError,
                bookingSummary = if (login != null && mineError == null && mine != null) RoyalParse.mineSummary(mine) else null,
                saved = saved,
                catalog = got?.catalog,
                catalogError = got?.catalogError,
                added = added,
                addFailed = addFailed,
            )
        } catch (e: RoyalException) {
            fail(e.message ?: "The download failed.", at)
        } catch (e: Exception) {
            // Never e.message here: an unexpected error could quote a request.
            fail("The download failed unexpectedly (${e.javaClass.simpleName}). Try again.", at)
        }
    }

    /**
     * Keeps the account's other booked sailings that aren't on the phone yet ([CruiseStore.missingBooked]: not removed
     * by the user, not over), each downloaded once with the same sign-in, at most [MAX_ADDED] a time, without switching
     * what the app shows. A sailing that fails is skipped and named; nothing here fails the download itself.
     */
    private fun addBooked(booked: List<RoyalParse.BookedSailing>?, auth: io.github.mrarron.royalpebble.royal.RoyalAuth, at: String): Pair<List<String>, List<String>> {
        booked ?: return emptyList<String>() to emptyList()
        val missing = store.missingBooked(booked, LocalDate.now(zone).toString())
        if (missing.isEmpty()) return emptyList<String>() to emptyList()
        val names = runCatching { ships() }.getOrDefault(emptyList()).associate { it.code to it.name }
        val added = ArrayList<String>()
        val failed = ArrayList<String>()
        missing.take(MAX_ADDED).forEach { b ->
            val label = "${b.shipCode} ${b.sailDate}"
            try {
                val got = client.downloadWithAuth(RoyalParse.Ship(b.shipCode, names[b.shipCode] ?: b.shipCode), b.sailDate, auth)
                store.saveAdded(got.bundle, at, got.mineError)
                added += label
            } catch (e: RoyalException) {
                failed += "$label: ${e.message}"
            } catch (e: Exception) {
                failed += "$label: ${e.javaClass.simpleName}"
            }
        }
        missing.drop(MAX_ADDED).forEach { failed += "${it.shipCode} ${it.sailDate}: waits for the next download" }
        return added to failed
    }

    private fun fail(error: String, at: String): DownloadOutcome.Failed {
        store.recordFailure(error, at)
        return DownloadOutcome.Failed(error)
    }

    companion object {
        /** Booked sailings one download adds at most (each is a few requests to Royal). */
        const val MAX_ADDED = 2
    }

    /** Email and password for one sign-in. [toString] hides both so a stray log line can't leak them. */
    class Login(val email: String, val password: String) {
        override fun toString(): String = "Login(<private>)"
    }
}

private val MONTHS = listOf("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")

/** slice.js formatSync: `Nov 13, 5:24p`. */
fun formatStamp(ms: Long, zone: ZoneId): String {
    val t = ZonedDateTime.ofInstant(java.time.Instant.ofEpochMilli(ms), zone)
    val h12 = if (t.hour % 12 == 0) 12 else t.hour % 12
    return "${MONTHS[t.monthValue - 1]} ${t.dayOfMonth}, $h12:${t.minute.toString().padStart(2, '0')}${if (t.hour < 12) "a" else "p"}"
}
