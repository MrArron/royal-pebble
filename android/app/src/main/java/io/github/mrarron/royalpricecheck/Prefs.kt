package io.github.mrarron.royalpricecheck

import android.content.Context
import io.github.mrarron.royalpebble.alerts.AlertMutes
import io.github.mrarron.royalpebble.alerts.Muted
import io.github.mrarron.royalpebble.alerts.PriceWatch
import io.github.mrarron.royalpebble.alerts.PriceWatches
import io.github.mrarron.royalpebble.alerts.QuietHours
import java.io.File

object Prefs {
    private const val NAME = "settings"
    private fun sp(c: Context) = c.getSharedPreferences(NAME, Context.MODE_PRIVATE)

    /** config.yaml in app-private storage, in exactly the upstream format. */
    fun configFile(c: Context): File = File(PythonBridge.workDir(c), "config.yaml")

    fun readConfig(c: Context): String =
        configFile(c).takeIf { it.exists() }?.readText()
            ?: c.assets.open("SAMPLE-SIMPLE-config.yaml").bufferedReader().use { it.readText() }

    fun writeConfig(c: Context, yaml: String) = configFile(c).writeText(yaml)

    /**
     * Save config.yaml with passwords swapped for placeholders (see [ConfigPasswords]); the real
     * ones go to [PasswordVault]. Returns the text as stored.
     */
    fun saveConfigScrubbed(c: Context, yaml: String): String {
        val ex = ConfigPasswords.extract(yaml, PasswordVault.all(c).keys)
        PasswordVault.remember(ex.passwords)
        PasswordVault.retain(c, ex.indices)
        writeConfig(c, ex.yaml)
        if (autoCheckHours(c) > 0) PasswordVault.saveEncrypted(c)
        return ex.yaml
    }

    /** A config written by an earlier build may hold a plain password; move it into the vault. */
    fun migratePlainPasswords(c: Context) {
        val f = configFile(c)
        if (f.exists()) saveConfigScrubbed(c, f.readText())
    }

    fun hasConfig(c: Context) = configFile(c).exists()

    /** Build a minimal config.yaml from the quick-setup form. */
    fun simpleConfig(username: String, password: String, cruiseLine: String): String {
        fun q(s: String) = "'" + s.replace("'", "''") + "'"   // YAML single-quoted scalar
        return buildString {
            appendLine(RoyalAccount.SIMPLE_HEADER + " Your password is kept out of this file. Full options:")
            appendLine("# https://github.com/jdeath/CheckRoyalCaribbeanPrice/blob/main/docs/config.md")
            appendLine("accountInfo:")
            appendLine("  - username: ${q(username.trim())}")
            appendLine("    password: ${q(password)}")
            appendLine("    cruiseLine: ${q(cruiseLine)}")
        }
    }

    fun useLatestScript(c: Context) = sp(c).getBoolean("use_latest_script", true)
    fun setUseLatestScript(c: Context, v: Boolean) = sp(c).edit().putBoolean("use_latest_script", v).apply()

    /** Advanced: take jdeath's main branch directly instead of the copy Royal Pebble verified. */
    fun followUpstream(c: Context) = sp(c).getBoolean("follow_upstream", false)
    fun setFollowUpstream(c: Context, v: Boolean) = sp(c).edit().putBoolean("follow_upstream", v).apply()

    fun autoCheckHours(c: Context) = sp(c).getInt("auto_check_hours", 0) // 0 = off
    fun setAutoCheckHours(c: Context, v: Int) = sp(c).edit().putInt("auto_check_hours", v).apply()

    /** Send new price drops, price watch hits, check-in changes and payment reminders to the watch (on unless turned off). */
    fun watchAlerts(c: Context) = sp(c).getBoolean("watch_alerts", true)
    fun setWatchAlerts(c: Context, v: Boolean) = sp(c).edit().putBoolean("watch_alerts", v).apply()

    /** Settings > Phone alerts: event reminders, all-aboard and to-reserve alerts on the phone, for someone without a watch (off unless turned on). */
    fun phoneReminders(c: Context) = sp(c).getBoolean("phone_reminders", false)
    fun setPhoneReminders(c: Context, v: Boolean) = sp(c).edit().putBoolean("phone_reminders", v).apply()
    fun phoneReminderCodes(c: Context): Set<String> = sp(c).getStringSet("phone_reminder_codes", emptySet()) ?: emptySet()
    fun setPhoneReminderCodes(c: Context, v: Set<String>) = sp(c).edit().putStringSet("phone_reminder_codes", v).apply()

    /** Settings > Map check: the answers saved for one ship's open map questions (`MapCheck.notesToJson`). */
    fun mapNotes(c: Context, ship: String): String? = sp(c).getString("map_notes_$ship", null)
    fun setMapNotes(c: Context, ship: String, json: String) = sp(c).edit().putString("map_notes_$ship", json).apply()

    /** Settings > About: look for a newer release when the app opens, at most once a day (on unless turned off). */
    fun updateCheckAuto(c: Context) = sp(c).getBoolean("update_check_auto", true)
    fun setUpdateCheckAuto(c: Context, v: Boolean) = sp(c).edit().putBoolean("update_check_auto", v).apply()
    fun updateCheckedAt(c: Context) = sp(c).getLong("update_checked_at", 0)
    fun setUpdateCheckedAt(c: Context, at: Long) = sp(c).edit().putLong("update_checked_at", at).apply()

    /** Keys of the alerts the watch has acknowledged, so each is sent once. */
    fun watchAlertKeys(c: Context): Set<String> = sp(c).getStringSet("watch_alert_sent", emptySet()) ?: emptySet()
    fun setWatchAlertKeys(c: Context, keys: Set<String>) = sp(c).edit().putStringSet("watch_alert_sent", keys).apply()

    /** Prices > Watches: watches on Cruise Planner items not bought yet. */
    fun priceWatches(c: Context): List<PriceWatch> = PriceWatches.decode(sp(c).getString("price_watches", null))
    fun setPriceWatches(c: Context, list: List<PriceWatch>) = sp(c).edit().putString("price_watches", PriceWatches.encode(list)).apply()

    /**
     * Prices > Watches: the Cruise Planner's drinks, internet, dining, activities and spa for one sailing
     * ([sailingKey], SailingView.key), loaded from Royal (public listing data, no personal data). Each sailing keeps
     * its own list: ships and cruise lengths list different products.
     */
    fun catalogItems(c: Context, sailingKey: String): List<io.github.mrarron.royalpebble.royal.CatalogItem> =
        io.github.mrarron.royalpebble.royal.RoyalCatalog.decode(sp(c).getString("planner_catalog|$sailingKey", null))
    fun setCatalogItems(c: Context, sailingKey: String, list: List<io.github.mrarron.royalpebble.royal.CatalogItem>) =
        sp(c).edit().putString("planner_catalog|$sailingKey", io.github.mrarron.royalpebble.royal.RoyalCatalog.encode(list)).apply()

    /** The one list earlier builds kept (for whichever sailing was downloaded last), or null once moved. */
    fun legacyCatalog(c: Context): String? = sp(c).getString("planner_catalog", null)
    fun dropLegacyCatalog(c: Context) = sp(c).edit().remove("planner_catalog").apply()

    /** Muted alerts (a booked item's price alert or a watch), shown with Unmute in Prices > Watches. */
    fun mutes(c: Context): List<Muted> = AlertMutes.decode(sp(c).getString("alert_mutes", null))
    fun setMutes(c: Context, list: List<Muted>) = sp(c).edit().putString("alert_mutes", AlertMutes.encode(list)).apply()
    /** The sailing the screens are limited to (Prices > sailing picker); "" is all sailings. Checks never use it. */
    fun selectedSailing(c: Context): String = sp(c).getString("selected_sailing", "") ?: ""
    fun setSelectedSailing(c: Context, key: String) = sp(c).edit().putString("selected_sailing", key).apply()
    fun mutedKeys(c: Context): Set<String> = mutes(c).mapTo(HashSet()) { it.key }

    /** When background-check alerts may arrive (Prices > Checks > Alert hours). */
    fun quietHours(c: Context): QuietHours =
        QuietHours.of(sp(c).getInt("alert_from", QuietHours.DEFAULT_FROM), sp(c).getInt("alert_until", QuietHours.DEFAULT_UNTIL))
    fun setQuietHours(c: Context, q: QuietHours) = sp(c).edit().putInt("alert_from", q.fromMinute).putInt("alert_until", q.untilMinute).apply()

    /** Phone notifications held for quiet hours (JSON array, [AlertDelivery.PhoneNotice]). */
    fun heldNotices(c: Context): String = sp(c).getString("held_notices", "[]") ?: "[]"
    fun setHeldNotices(c: Context, json: String) = sp(c).edit().putString("held_notices", json).apply()
    /** The time held alerts go out (epoch ms), 0 when nothing waits. */
    fun heldUntil(c: Context) = sp(c).getLong("held_until", 0)
    fun setHeldUntil(c: Context, at: Long) = sp(c).edit().putLong("held_until", at).apply()

    /** Last real check-in label per reservation (null before the first run with this feature). */
    fun checkinLabels(c: Context): Map<String, String>? = sp(c).getString("checkin_labels", null)?.let { t ->
        runCatching { org.json.JSONObject(t).let { o -> o.keys().asSequence().associateWith { o.getString(it) } } }.getOrNull()
    }
    fun setCheckinLabels(c: Context, m: Map<String, String>) =
        sp(c).edit().putString("checkin_labels", org.json.JSONObject(m).toString()).apply()

    /** The phone's UTC offset (minutes) when the check-in labels were saved: a label reads in the phone's zone at that time. */
    fun checkinOffsetMin(c: Context): Int? = sp(c).takeIf { it.contains("checkin_offset") }?.getInt("checkin_offset", 0)
    fun setCheckinOffsetMin(c: Context, m: Int) = sp(c).edit().putInt("checkin_offset", m).apply()

    fun notifiedKeys(c: Context): Set<String> = sp(c).getStringSet("notified", emptySet()) ?: emptySet()
    fun setNotifiedKeys(c: Context, keys: Set<String>) = sp(c).edit().putStringSet("notified", keys).apply()

    // Last run, kept on disk so the summary survives restarts and background runs.
    private fun lastResultFile(c: Context) = File(PythonBridge.workDir(c), "last_result.json")
    private fun lastLogFile(c: Context) = File(PythonBridge.workDir(c), "last_run.log")

    fun saveLast(c: Context, result: RunResult, log: List<String>) {
        lastResultFile(c).writeText(result.raw)
        lastLogFile(c).writeText(log.joinToString("\n"))
    }

    fun loadLastResult(c: Context): RunResult? = runCatching {
        lastResultFile(c).takeIf { it.exists() }?.let { RunResult.parse(it.readText(), it.lastModified()) }
    }.getOrNull()

    fun loadLastLog(c: Context): List<String> =
        lastLogFile(c).takeIf { it.exists() }?.readLines() ?: emptyList()
}
