package io.github.mrarron.royalpricecheck

import android.Manifest
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp

/**
 * Settings > Phone alerts: for someone without a Pebble watch. Event reminders, all-aboard warnings and the evening
 * to-reserve alert come to the phone as notifications ([PhoneReminderScheduler]). Price alerts, price watches,
 * check-in changes and Schedule is up always come to the phone already, with the alert hours and Mute.
 */
@Composable
internal fun PhoneAlertsPage() {
    val c = LocalContext.current
    var on by remember { mutableStateOf(Prefs.phoneReminders(c)) }
    var status by remember { mutableStateOf(PhoneReminderScheduler.waitingText(c)) }
    var note by remember { mutableStateOf<String?>(null) }
    var allowed by remember { mutableStateOf(Notifier.allowed(c)) }
    val ask = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { allowed = Notifier.allowed(c) }

    Column(Modifier.fillMaxSize().padding(16.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Switch(on, { v ->
                on = v
                Prefs.setPhoneReminders(c, v)
                if (v && !Notifier.allowed(c) && Build.VERSION.SDK_INT >= 33) ask.launch(Manifest.permission.POST_NOTIFICATIONS)
                Thread { PhoneReminderScheduler.reschedule(c, if (v) "switch on" else "switch off") }.start()
                // The plan is rebuilt on a background thread: show the count a moment later.
                status = if (v) "On. Planning..." else "Off"
            })
            Text("Event reminders on this phone (no watch)")
        }
        if (on) {
            androidx.compose.runtime.LaunchedEffect(on) {
                kotlinx.coroutines.delay(800)
                status = PhoneReminderScheduler.waitingText(c)
            }
        }
        Text(status)
        if (!allowed) {
            Text("Notifications are not allowed for Royal Pebble yet.", color = MaterialTheme.colorScheme.error)
            OutlinedButton({
                if (Build.VERSION.SDK_INT >= 33) ask.launch(Manifest.permission.POST_NOTIFICATIONS)
                else c.startActivity(Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, c.packageName).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            }) { Text("Allow notifications") }
        }
        Text(
            "Turn this on if you don't wear a Pebble watch. It sends the same alerts the watch buzzes for: a reminder before each " +
                "starred event and personal entry (5, 15 or 30 minutes, set in Cabin > Me), all-aboard warnings on port days, and an " +
                "evening alert for tomorrow's starred events that need a reservation. Times follow the phone's clock, so on board set " +
                "the phone to ship time. If you wear a watch, leave this off: the watch already buzzes for these.",
            style = MaterialTheme.typography.bodySmall,
        )
        Text(
            "Price drops, price watches, check-in changes and \"Schedule is up\" always come to the phone, within the alert hours and " +
                "with Mute (Prices > Checks). Reminders ignore the alert hours, because an event can't wait for them.",
            style = MaterialTheme.typography.bodySmall,
        )
        Text(
            "Android may deliver a reminder a few minutes late when the phone has been idle (battery saving). For the most reliable " +
                "reminders, allow Royal Pebble to run without battery restrictions.",
            style = MaterialTheme.typography.bodySmall,
        )
        OutlinedButton({
            val at = PhoneReminderScheduler.scheduleTest(c)
            note = "Test reminder set for ${PhoneReminderScheduler.clock(at)}. Lock the phone and wait."
        }) { Text("Send a test reminder in 1 minute") }
        note?.let { Text(it) }
        OutlinedButton({
            c.startActivity(Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, c.packageName).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        }) { Text("Notification settings") }
    }
}
