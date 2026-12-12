package io.github.mrarron.royalpricecheck.watch

import android.content.Intent
import android.provider.Settings
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Card
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.core.content.FileProvider
import kotlinx.coroutines.delay

/** Settings > Watch: "App serves the watch", the test log and the watch message log. */
@Composable
fun WatchCard() {
    val c = LocalContext.current
    var serves by remember { mutableStateOf(WatchPrefs.serves(c)) }
    var wire by remember { mutableStateOf(WatchPrefs.wireLog(c)) }
    var status by remember { mutableStateOf(WatchHost.status(c)) }
    var exported by remember { mutableStateOf<String?>(null) }
    var kitNote by remember { mutableStateOf<String?>(null) }
    var kit by remember { mutableStateOf(BackupKitSaver.record(c)) }
    var pbw by remember { mutableStateOf(BackupKitSaver.pbwText(c)) }
    val pickPbw = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) {
            kitNote = BackupKitSaver.addPbw(c, uri)
            pbw = BackupKitSaver.pbwText(c)
        }
    }
    var redact by remember { mutableStateOf(WatchPrefs.redactLog(c)) }
    LaunchedEffect(serves) {
        while (true) {
            status = WatchHost.status(c)
            delay(2_000)
        }
    }
    Card(Modifier.fillMaxWidth()) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text("Watch", style = MaterialTheme.typography.titleMedium)
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Switch(serves, { v ->
                    serves = v
                    WatchPrefs.setServes(c, v)
                    WatchHost.servesChanged(c, v)
                })
                Text("App serves the watch")
            }
            Text(
                "This app sends Royal Pebble its schedule and answers the watch (directory, routes, voice, " +
                    "stars) instead of the Pebble app's own phone side. Turn on \"Android app serves the watch\" " +
                    "on Royal Pebble's settings page (Me > Help) too, so the two don't both answer. " +
                    "The watch then uses this app's cruise data: until you download a cruise here, it shows " +
                    "NO CRUISE YET.",
                style = MaterialTheme.typography.bodySmall,
            )
            Text(status, style = MaterialTheme.typography.bodySmall)
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Switch(wire, { v ->
                    wire = v
                    WatchPrefs.setWireLog(c, v)
                    WatchHost.logApp(c, "switch", "watch message log: " + if (v) "off -> on" else "on -> off")
                })
                Text("Log every message to and from the watch")
            }
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Switch(redact, { v ->
                    redact = v
                    WatchPrefs.setRedactLog(c, v)
                    WatchHost.logApp(c, "switch", "hide personal details in the shared log: " + if (v) "off -> on" else "on -> off")
                })
                Text("Hide personal details (emails, guest names, loyalty, booking and stateroom numbers) in the log file")
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedButton(onClick = {
                    exported = runCatching {
                        val f = WatchHost.testLogFile(c)
                        val uri = FileProvider.getUriForFile(c, c.packageName + ".logs", f)
                        val send = Intent(Intent.ACTION_SEND).setType("text/plain")
                            .putExtra(Intent.EXTRA_STREAM, uri)
                            .putExtra(Intent.EXTRA_SUBJECT, f.name)
                            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                        c.startActivity(Intent.createChooser(send, "Share the test log file"))
                        "Shared ${f.name} (${f.length() / 1024} KB)"
                    }.getOrElse { "Couldn't share the log: ${it.message}" }
                }) { Text("Share log file") }
                OutlinedButton(onClick = {
                    exported = runCatching { "Saved to " + WatchHost.saveTestLogToDownloads(c) }
                        .getOrElse { "Couldn't save the log: ${it.message}" }
                }) { Text("Save to Downloads") }
            }
            exported?.let { Text(it, style = MaterialTheme.typography.bodySmall) }
            OutlinedButton(onClick = {
                WatchHost.testAlerts(c)
                exported = "Test alerts: a reminder in 2 minutes, all-aboard in 3, to-reserve in 4 (Royal Pebble must be open on the watch now)"
            }) { Text("Test alerts") }
            Text("Voice at sea", style = MaterialTheme.typography.titleSmall)
            Text("Speaking to the watch is turned into text by speech recognition. If the Pebble app's speech " +
                "recognition is set to cloud only, ship Wi-Fi that is connected but has no internet makes it slow or " +
                "fail. In the Pebble app, choose \"Local with cloud backup\" for speech recognition so it works at sea. " +
                "The test log shows how long each voice turn took.", style = MaterialTheme.typography.bodySmall)
            OutlinedButton(onClick = {
                exported = runCatching {
                    c.startActivity(Intent(Settings.ACTION_VOICE_INPUT_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                    "Opened the phone's voice settings (the Pebble app's own speech setting is in the Pebble app)"
                }.getOrElse {
                    runCatching { c.startActivity(Intent(Settings.ACTION_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
                    "Open the Pebble app's speech recognition setting and choose Local with cloud backup"
                }
            }) { Text("Open phone voice settings") }
            Text("Reinstall kit", style = MaterialTheme.typography.titleSmall)
            Text("Saves the cruise data, your plan, a copy of this app and the watch app file to Downloads, so " +
                "everything can be put back with no internet. It holds your stateroom number: keep it private.",
                style = MaterialTheme.typography.bodySmall)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedButton(onClick = {
                    kitNote = BackupKitSaver.save(c)
                    kit = BackupKitSaver.record(c)
                }) { Text("Save reinstall kit") }
                OutlinedButton(onClick = { pickPbw.launch(arrayOf("*/*")) }) { Text("Add the watch app file (.pbw)") }
            }
            Text(pbw?.let { "Watch app file in the kit: $it" } ?: "No watch app file added yet.", style = MaterialTheme.typography.bodySmall)
            kit?.let { r ->
                Text("Last saved " + java.text.DateFormat.getDateTimeInstance(java.text.DateFormat.MEDIUM, java.text.DateFormat.SHORT)
                    .format(java.util.Date(r.atMs)) + ": " + io.github.mrarron.royalpebble.settings.BackupKit.manifestLines(r.files).joinToString(", "),
                    style = MaterialTheme.typography.bodySmall)
            }
            kitNote?.let { Text(it, style = MaterialTheme.typography.bodySmall) }
            OutlinedButton(onClick = {
                WatchHost.clearWireLog(c)
                WatchHost.clearAppLog(c)
                exported = "Cleared the app lines and watch messages (the usage log is cleared on the Me tab)"
            }) { Text("Clear") }
            Text("The test log file says which build and switches served the watch, then the app's lines, " +
                "the usage log (the watch's own entries included)" +
                (if (wire) " and every watch message" else "") + ". " +
                (if (redact) "Emails, guest names and loyalty, booking and stateroom numbers are replaced, so it is safer to share; it still names your ship, dates and events."
                else "It holds your cruise's titles and cabin details. Keep it private."),
                style = MaterialTheme.typography.bodySmall)
        }
    }
}
