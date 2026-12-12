package io.github.mrarron.royalpricecheck

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import io.github.mrarron.royalpebble.settings.PhoneReminders
import io.github.mrarron.royalpricecheck.cruise.CruiseHome
import io.github.mrarron.royalpricecheck.watch.WatchHost
import java.time.ZoneId

/**
 * Phone reminders (Settings > Phone alerts): schedules [PhoneReminders]' plan (the next 48 hours of event reminders,
 * all-aboard warnings and the to-reserve alert) as alarms that post a notification, for someone without a watch.
 * Re-planned whenever stars or settings change, the app starts, the phone restarts or a reminder fires.
 * Alarms are not exact on Android 12 and later (Android keeps exact alarms for apps with a special permission, which
 * Royal Pebble doesn't ask for), so a reminder can come a few minutes late in Doze. Log lines (kind `reminders`):
 *
 * - `reminders  planned: 4 in the next 48 h (2 reminder, 1 allaboard, 1 reserve), next 9:45 AM`
 * - `reminders  fired: reminder for 9:45 AM, 2 s late`
 * - `reminders  off: 0 planned` (switch turned off, alarms cancelled)
 */
object PhoneReminderScheduler {
    private const val ACTION = "io.github.mrarron.royalpricecheck.PHONE_REMINDER"
    private fun log(c: Context, detail: String) = WatchHost.logApp(c, "reminders", detail)

    private fun pending(c: Context, code: Int, extras: Intent.() -> Unit = {}, flags: Int = PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT): PendingIntent? =
        PendingIntent.getBroadcast(c, code, Intent(c, ReminderReceiver::class.java).setAction(ACTION).apply(extras), flags)

    private fun cancelAll(c: Context, am: AlarmManager) {
        Prefs.phoneReminderCodes(c).forEach { code ->
            code.toIntOrNull()?.let { n -> pending(c, n, flags = PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_NO_CREATE)?.let { am.cancel(it); it.cancel() } }
        }
        Prefs.setPhoneReminderCodes(c, emptySet())
    }

    private fun set(c: Context, am: AlarmManager, atMs: Long, code: Int, r: PhoneReminders.Reminder) {
        val pi = pending(c, code, {
            putExtra("id", r.id); putExtra("kind", r.kind); putExtra("title", r.title); putExtra("text", r.text); putExtra("at", atMs)
        }) ?: return
        if (Build.VERSION.SDK_INT < 31) am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, atMs, pi)
        else am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, atMs, pi)
    }

    /** Plans again and replaces the alarms (or cancels them when the switch is off). Safe to call often; never throws. */
    fun reschedule(c: Context, why: String) {
        runCatching {
            val app = c.applicationContext
            val am = app.getSystemService(AlarmManager::class.java) ?: return
            cancelAll(app, am)
            if (!Prefs.phoneReminders(app)) { if (why == "switch off") log(app, "off: 0 planned"); return }
            val store = CruiseHome.store(app as android.app.Application)
            val plan = PhoneReminders.plan(store.bundle(), store.stars(), store.settings(), System.currentTimeMillis(), ZoneId.systemDefault())
            val codes = HashSet<String>()
            plan.forEach { r -> val code = r.id.hashCode(); codes.add(code.toString()); set(app, am, r.atMs, code, r) }
            Prefs.setPhoneReminderCodes(app, codes)
            val kinds = plan.groupingBy { it.kind }.eachCount().entries.sortedBy { it.key }.joinToString(", ") { "${it.value} ${it.key}" }
            log(app, "planned ($why): ${plan.size} in the next 48 h" + (if (plan.isEmpty()) "" else " ($kinds), next " + clock(plan.first().atMs)))
        }.onFailure { log(c, "plan failed: ${it::class.java.simpleName}") }
    }

    /** A test reminder in about a minute, through the same alarm path (Settings > Phone alerts > Test). */
    fun scheduleTest(c: Context, delayMs: Long = 60_000): Long {
        val app = c.applicationContext
        val am = app.getSystemService(AlarmManager::class.java) ?: return 0
        val at = System.currentTimeMillis() + delayMs
        set(app, am, at, 0x7E57, PhoneReminders.Reminder(at, "test", PhoneReminders.KIND_REMINDER, "Test reminder", "This is a Royal Pebble phone reminder test. If you see it, event reminders will reach this phone."))
        log(app, "test reminder set for ${clock(at)}")
        return at
    }

    /** How many reminders are waiting, and when the first is, for the settings page. */
    fun waitingText(c: Context): String {
        if (!Prefs.phoneReminders(c)) return "Off"
        val store = CruiseHome.store(c.applicationContext as android.app.Application)
        val plan = PhoneReminders.plan(store.bundle(), store.stars(), store.settings(), System.currentTimeMillis(), ZoneId.systemDefault())
        return if (plan.isEmpty()) "On. Nothing in the next 48 hours (star events in Plan to get reminders)."
        else "On. ${plan.size} coming in the next 48 hours, the next at ${clock(plan.first().atMs)}."
    }

    internal fun clock(ms: Long): String = java.time.Instant.ofEpochMilli(ms).atZone(ZoneId.systemDefault()).toLocalTime().let {
        io.github.mrarron.royalpebble.settings.CruiseData.clock(it.hour * 60 + it.minute)
    }

    internal fun fire(c: Context, i: Intent) {
        val title = i.getStringExtra("title") ?: return
        val text = i.getStringExtra("text") ?: ""
        val id = i.getStringExtra("id") ?: title
        val kind = i.getStringExtra("kind") ?: "reminder"
        val at = i.getLongExtra("at", 0)
        val posted = Notifier.post(c, PhoneNotice(Notifier.CH_REMINDER, PhoneNotice.idFor("rem|$id"), title, text, kind = "reminder"))
        val late = if (at > 0) (System.currentTimeMillis() - at) / 1000 else 0
        log(c, "fired: $kind${if (id == "test") " (test)" else ""} for ${if (at > 0) clock(at) else "?"}, $late s late" + if (posted) "" else " (notifications not allowed)")
    }
}

/** Alarm, reboot and app-update events for [PhoneReminderScheduler]. */
class ReminderReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val app = context.applicationContext
        val pending = goAsync()
        Thread {
            try {
                if (intent.action == "io.github.mrarron.royalpricecheck.PHONE_REMINDER") {
                    if (Prefs.phoneReminders(app) || intent.getStringExtra("id") == "test") PhoneReminderScheduler.fire(app, intent)
                    PhoneReminderScheduler.reschedule(app, "after a reminder")
                } else {
                    PhoneReminderScheduler.reschedule(app, "restart")
                }
            } finally { pending.finish() }
        }.start()
    }
}
