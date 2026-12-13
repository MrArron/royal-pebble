package io.github.mrarron.royalpebble.settings

import io.github.mrarron.royalpebble.royal.parseJson
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import java.time.Instant
import java.time.OffsetDateTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

/** The Cruise screen's backup paste and its Ready to sail checks (`bundle.js`, `config.js readyChecks`). */
object Readiness {
    const val MAX_EVENTS = 160  // what the watch keeps per day (slice.js MAX_EVENTS)

    /** bundle.js validate: null when the bundle is usable, else a short reason. */
    fun validate(bundle: JsonObject?): String? {
        if (bundle == null || bundle["format"].str() != "cruise-watch") return "Not a cruise data bundle"
        val v = bundle["v"].num()
        if (v != 1.0) return "Unsupported bundle version ${v?.toInt() ?: "undefined"}"
        if (!isIsoDate(bundle["sailDate"].str())) return "Missing sail date"
        if ((bundle["itinerary"] as? JsonArray).orEmpty().isEmpty()) return "Missing itinerary"
        val sched = bundle["schedule"] as? JsonObject
        if (sched == null || sched["events"] !is JsonArray || sched["fields"] !is JsonArray) return "Missing schedule"
        val fields = (sched["fields"] as JsonArray).mapNotNull { it.str() }
        for (n in listOf("title", "venue", "cat", "date", "time", "minutes", "featured", "reservation")) {
            if (n !in fields) return "Schedule is missing \"$n\""
        }
        return null
    }

    /** Parses pasted bundle text: the bundle, or the reason it can't be used. */
    fun parse(text: String): Pair<JsonObject?, String?> {
        val b = try { parseJson(text.trim()) as? JsonObject } catch (e: Exception) { null }
            ?: return null to "That text is not valid cruise data"
        return validate(b).let { if (it == null) b to null else null to it }
    }

    data class Check(val ok: Boolean, val title: String, val text: String)

    /** Events one cruise day sends the watch before the trim: what no filter hides, plus starred, personal and booked. */
    fun dayLoad(bundle: JsonObject, settings: JsonObject, stars: Map<String, Boolean>): Map<String, Int> {
        val events = CruiseData.events(bundle)
        val personal = SettingsRules.personal(settings)
        val booked = ((bundle["mine"] as? JsonObject)?.get("orders") as? JsonArray).orEmpty().mapNotNull { (it as? JsonObject)?.get("date").str() }
        return CruiseData.itinerary(bundle).associate { day ->
            var n = 0
            for (e in events) {
                if (e.date != day.date) continue
                val starred = stars[e.key] == true
                if (starred) n++
                else if (!e.paid && !CruiseData.hiddenByFilters(e, settings)) n++
            }
            n += personal.count { it.date == day.date }
            n += booked.count { it == day.date }
            day.date to n
        }
    }

    /**
     * What the app knows beyond the saved cruise, for the extra checks (same titles as the settings page's
     * Ready to sail). Null or absent fields make that row "not yet"; the two Android-only booleans omit the row when null.
     */
    data class ReadyExtras(
        val dining: String? = null,
        val clockNote: String? = null,
        val clock: ClockWatch.Seen? = null,
        val nowMs: Long = System.currentTimeMillis(),
        val zone: ZoneId = ZoneId.systemDefault(),
        val saved: WatchSeen.Saved? = null,
        val alert: WatchSeen.Alert? = null,
        val logOn: Boolean = true,
        val logLines: Int = 0,
        val backup: BackupKit.Record? = null,
        val notificationsOk: Boolean? = null,
        val backgroundOk: Boolean? = null,
    )

    private fun whenText(ms: Long, zone: ZoneId): String =
        DateTimeFormatter.ofPattern("MMM d, h:mm a", Locale.US).withZone(zone).format(Instant.ofEpochMilli(ms))

    private fun clockOnly(ms: Long, zone: ZoneId): String =
        DateTimeFormatter.ofPattern("h:mm a", Locale.US).withZone(zone).format(Instant.ofEpochMilli(ms))

    private fun generatedMs(bundle: JsonObject): Long? =
        bundle["generated"].str()?.let { g ->
            runCatching { Instant.parse(g).toEpochMilli() }.getOrNull()
                ?: runCatching { OffsetDateTime.parse(g).toInstant().toEpochMilli() }.getOrNull()
        }

    /** The extra rows (six, plus two Android-only ones) after the three basic ones. */
    private fun extraChecks(bundle: JsonObject, x: ReadyExtras): List<Check> {
        val list = ArrayList<Check>()
        list += if (!x.dining.isNullOrBlank()) Check(true, "Dining room set", x.dining.trim())
        else Check(false, "Dining room not set", "The watch shows it on My info. Set it on the Cabin screen.")
        val moved = ClockWatch.movedRecently(x.clock, x.nowMs)
        list += when {
            moved -> Check(false, "Phone clock changed", "The phone moved from ${ClockWatch.format(x.clock!!.changedFromMin!!)} to " +
                "${ClockWatch.format(x.clock.offsetMin)} at ${clockOnly(x.clock.changedAtMs!!, x.zone)}. Confirm ship time against a ship clock.")
            !x.clockNote.isNullOrBlank() -> Check(true, "Ship clock confirmed",
                x.clockNote.trim() + (x.clock?.let { " (phone on ${ClockWatch.format(it.offsetMin)})" } ?: ""))
            else -> Check(false, "Ship clock not confirmed", "Alerts and the all-aboard countdown follow the phone's clock. " +
                "Turn off automatic time and time zone on the phone, set it to ship time, and add a ship clock note on the Cabin screen.")
        }
        val sail = bundle["sailDate"].str()
        val gen = generatedMs(bundle)
        val s = x.saved
        list += when {
            s == null || (s.sailDate != null && s.sailDate != sail) || (gen != null && s.atMs < gen) ->
                Check(false, "Watch hasn't confirmed this data", "Open Royal Pebble on the watch with this phone nearby.")
            s.full -> Check(false, "Watch ran out of room", "Saved ${s.bytes} of ${s.max} bytes at ${whenText(s.atMs, x.zone)}, " +
                "FULL from cruise minute ${s.cutoff}. Hide categories on the Filters screen.")
            else -> Check(true, "Watch has this data", "Saved ${s.bytes} of ${s.max} bytes at ${whenText(s.atMs, x.zone)}, nothing dropped")
        }
        val a = x.alert
        list += if (a != null) Check(true, "Alerts tested", "Last alert fired ${whenText(a.atMs, x.zone)}, ${a.late} s late, " +
            "opened the app: ${if (a.opened) "yes" else "no"}")
        else Check(false, "Alerts not tested yet", "Settings > Watch > Test alerts, then close Royal Pebble on the watch and wait.")
        list += if (x.logOn) Check(true, "Usage log on", "${x.logLines} lines kept for the test log")
        else Check(false, "Usage log off", "Turn it on, so a problem at sea can be read afterwards.")
        val b = x.backup
        val stale = b != null && gen != null && b.atMs < gen
        list += when {
            b == null -> Check(false, "No backup yet", "Settings > Watch and logs > Save reinstall kit.")
            stale -> Check(false, "Backup out of date", "Saved ${whenText(b.atMs, x.zone)}, before the last download. Save the reinstall kit again.")
            else -> Check(true, "Backup saved", "${whenText(b.atMs, x.zone)}: ${b.files.size} files, ${BackupKit.megabytes(b.totalBytes)}")
        }
        x.notificationsOk?.let {
            list += if (it) Check(true, "Notifications allowed", "Alerts and price drops can show on the phone")
            else Check(false, "Notifications blocked", "Allow notifications for Royal Pebble in the phone's app settings.")
        }
        x.backgroundOk?.let {
            list += if (it) Check(true, "Runs in the background", "Battery use isn't restricted for Royal Pebble")
            else Check(false, "Background use is restricted", "Set Royal Pebble's battery use to Unrestricted, so checks and alerts keep working.")
        }
        return list
    }

    fun checks(bundle: JsonObject, settings: JsonObject, stars: Map<String, Boolean>, stateroom: String?,
               extras: ReadyExtras? = null): List<Check> {
        val days = CruiseData.itinerary(bundle)
        val events = CruiseData.events(bundle)
        val published = CruiseData.schedulePublished(bundle)
        val dated = events.map { it.date }.toSet()
        val saved = days.count { it.type == "DEBARK" || it.date in dated }
        val list = ArrayList<Check>()
        list += if (published && saved >= days.size) Check(true, "Every day downloaded", "${days.size} of ${days.size} days, schedule published")
        else Check(false, if (published) "Some days have no events yet" else "Schedule not published yet",
            if (published) "Royal lists events for $saved of ${days.size} days so far."
            else "Royal usually publishes it about two weeks before sailing.")
        list += if (!stateroom.isNullOrBlank()) Check(true, "Stateroom set", stateroom.trim())
        else Check(false, "Stateroom not set", "The watch needs it for directions from your cabin. Set it on the Me screen.")
        val busiest = dayLoad(bundle, settings, stars).maxByOrNull { it.value }
        list += if (busiest != null && busiest.value > MAX_EVENTS) Check(false, "Too many events on ${busiest.key}",
            "${busiest.value} events; the watch keeps $MAX_EVENTS and drops the earliest. Hide categories on the Filters screen.")
        else Check(true, "Fits on the watch", if (busiest != null) "Busiest day ${busiest.value} of $MAX_EVENTS events" else "No events yet")
        if (extras != null) list += extraChecks(bundle, extras)
        return list
    }
}
