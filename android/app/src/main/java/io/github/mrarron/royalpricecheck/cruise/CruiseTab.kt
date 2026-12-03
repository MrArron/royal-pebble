package io.github.mrarron.royalpricecheck.cruise

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Button
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import io.github.mrarron.royalpebble.settings.CruiseData
import android.content.Context
import android.content.Intent
import androidx.compose.ui.platform.LocalContext
import io.github.mrarron.royalpebble.settings.Readiness
import io.github.mrarron.royalpricecheck.watch.BackupKitSaver
import io.github.mrarron.royalpricecheck.watch.WatchHost
import io.github.mrarron.royalpricecheck.watch.WatchSeenStore
import kotlinx.serialization.json.JsonPrimitive

/**
 * The Trip screen's cruise part (docs/DESIGN.md §12.2): download, download with login,
 * ready to sail, backup paste. [header] goes first (the Trip screen's countdown and
 * price cards); [onCabin] and [onFilters] open those screens from Ready to sail.
 */
@Composable
fun CruiseTab(vm: CruiseViewModel, onCabin: () -> Unit, onFilters: () -> Unit, header: @Composable () -> Unit = {}) {
    LaunchedEffect(Unit) { vm.loadShips() }
    val sailing = vm.read { store.sailing() }
    val status = vm.read { store.status() }
    val demo = vm.read { isDemo }
    Page {
        header()
        if (demo) {
            Section("Demo mode") {
                Text("You're looking at a made-up cruise, so every screen has something to try. Download your sailing below to replace it. Settings you save now are kept.")
            }
        }
        val all = vm.sailings()
        val marks = vm.marks()
        // Sailings that ended go to Past sailings (SailingUpkeep); the one showing stays up top even if it ended.
        val (past, kept) = all.partition { !it.active && vm.key(it.sailing) in marks.archived }
        @Composable
        fun SailingRow(k: io.github.mrarron.royalpebble.store.CruiseStore.StoredSailing) {
            val sl = k.sailing
            var confirm by remember(sl.shipCode, sl.sailDate) { mutableStateOf(false) }
            Column {
                Text("${sl.shipName} · sails ${CruiseData.sailText(sl.sailDate)}" + if (k.active) "  (showing)" else "", style = MaterialTheme.typography.titleSmall)
                if (vm.key(sl) in marks.auto && !sl.hasBooking) Note("Added from your bookings. Booking details come with the next download of it.")
                else if (vm.key(sl) in marks.auto) Note("Added from your bookings.")
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    if (!k.active) OutlinedButton({ vm.useSailing(sl.shipCode, sl.sailDate)}) { Text("Show this sailing") }
                    if (confirm) {
                        Button({ vm.removeSailing(sl.shipCode, sl.sailDate)}) { Text("Remove for sure") }
                        TextButton({ confirm = false }) { Text("Keep") }
                    } else TextButton({ confirm = true }) { Text("Remove") }
                }
            }
        }
        if (kept.isNotEmpty()) {
            Section("Your sailings") {
                kept.forEach { SailingRow(it) }
                Note("Trip, Days, Events, Filters and the watch follow the sailing marked showing. Price checks, schedule refreshes and alerts cover every booking and every sailing here. " +
                    "Download with your login adds your other booked sailings here on its own; one you remove stays removed.")
            }
        }
        if (past.isNotEmpty()) {
            var open by rememberSaveable { mutableStateOf(false) }
            Section("Past sailings (${past.size})") {
                if (open) past.forEach { SailingRow(it) }
                TextButton({ open = !open }) { Text(if (open) "Hide past sailings" else "Show past sailings") }
            }
        }
        if (sailing != null) {
            Section(if (kept.size > 1) "Showing" else "Your sailing") {
                Text("${sailing.shipName} · sails ${CruiseData.sailText(sailing.sailDate)}", style = MaterialTheme.typography.titleSmall)
                Text("${sailing.days} days, ${sailing.events} events" + if (sailing.events == 0) " (schedule not published yet)" else "")
                Text(if (sailing.hasBooking) "Booking details saved on this phone." else "No booking details. Use Download with your Royal login for stateroom, excursions and port times.")
            }
        }
        val statusError = (status["error"] as? JsonPrimitive)?.content
        if (statusError != null) {
            Section((status["title"] as? JsonPrimitive)?.content ?: "Last download failed") {
                ErrorText(statusError)
                (status["at"] as? JsonPrimitive)?.content?.let { Note(it) }
            }
        }
        DownloadCard(vm)
        if (sailing != null) ReadyCard(vm, onCabin, onFilters)
        BackupCard(vm)
    }
}

@Composable
private fun DownloadCard(vm: CruiseViewModel) {
    var shipMenu by remember { mutableStateOf(false) }
    var dateMenu by remember { mutableStateOf(false) }
    var loginOpen by rememberSaveable { mutableStateOf(false) }
    var email by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var keepLogin by rememberSaveable { mutableStateOf(false) }
    // The one Royal login, shared with the Account tab (RoyalAccount).
    val account = remember(vm.version) { vm.account() }

    Section(if (vm.sailings().isEmpty()) "Download your sailing" else "Add a sailing") {
        vm.shipsError?.let { ErrorText(it) }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Column(Modifier.weight(1f)) {
                OutlinedButton(onClick = { shipMenu = true }, modifier = Modifier.fillMaxWidth(), enabled = vm.ships.isNotEmpty()) {
                    Text(vm.selectedShip?.name ?: if (vm.ships.isEmpty()) "Loading ships…" else "Choose a ship")
                }
                DropdownMenu(shipMenu, { shipMenu = false }) {
                    vm.ships.forEach { s -> DropdownMenuItem(text = { Text(s.name) }, onClick = { shipMenu = false; vm.selectShip(s) }) }
                }
            }
            if (vm.shipsError != null) TextButton({ vm.loadShips(true) }) { Text("Retry") }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Column(Modifier.weight(1f)) {
                OutlinedButton(onClick = { dateMenu = true }, modifier = Modifier.fillMaxWidth(), enabled = vm.sailDates.isNotEmpty()) {
                    Text(vm.selectedDate?.let { CruiseData.sailText(it) } ?: if (vm.sailingsLoading) "Loading sailings…" else "Choose a sailing")
                }
                DropdownMenu(dateMenu, { dateMenu = false }) {
                    vm.sailDates.forEach { d -> DropdownMenuItem(text = { Text(CruiseData.sailText(d)) }, onClick = { dateMenu = false; vm.selectDate(d) }) }
                }
            }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Button(onClick = { vm.download() }, enabled = vm.canDownload) { Text("Download") }
            if (vm.busy) CircularProgressIndicator(Modifier.padding(4.dp))
        }
        vm.message?.let { Text(it) }
        vm.error?.let { ErrorText(it) }
        Note("Sailings list the schedule from about two weeks out. This needs the internet once; the watch works offline afterwards. " +
            "Each sailing you download is kept on its own: a new one is added and shown, and the others stay until you remove them.")

        if (account != null) {
            Text("Royal account: ${io.github.mrarron.royalpricecheck.RoyalAccount.masked(account.email)} (set in Settings > Royal account)")
            Button(onClick = { vm.download(account.email, account.password, vm.accountRemembered()) }, enabled = vm.canDownload) {
                Text("Download with my Royal login")
            }
        }
        OutlinedButton(onClick = { loginOpen = !loginOpen }) {
            Text(when {
                loginOpen -> "Hide the login form"
                account != null -> "Use a different login"
                else -> "Advanced: download with your Royal login"
            })
        }
        if (loginOpen) {
            OutlinedTextField(email, { email = it }, label = { Text("Royal Caribbean email") }, singleLine = true,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email), modifier = Modifier.fillMaxWidth())
            OutlinedTextField(password, { password = it }, label = { Text("Password") }, singleLine = true,
                visualTransformation = PasswordVisualTransformation(),
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password), modifier = Modifier.fillMaxWidth())
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Checkbox(keepLogin, { keepLogin = it })
                Text("Remember on this phone (encrypted with the Android Keystore)", Modifier.weight(1f))
            }
            Button(
                onClick = { vm.download(email, password, keepLogin); password = "" },
                enabled = vm.canDownload && email.isNotBlank() && password.isNotEmpty(),
            ) { Text("Download with login") }
            Note("Once Royal accepts it, this login becomes the app's Royal account: the price check uses it too.")
            Note("Your email and password go from this app to Royal Caribbean only, to sign in. " +
                "They are never put in the usage log or sent anywhere else. Royal sends back your booking details " +
                "(stateroom, deck, muster station, terminal time, booked excursions and purchases); those are saved on " +
                "this phone like the rest of your cruise data. The password stays in memory until you close the app, " +
                "and is saved only if you tick Remember. This uses Royal's website sign-in, which Royal could change " +
                "without notice; if it stops working, use the Windows sync tool.")
        }
    }
}

@Composable
private fun ReadyCard(vm: CruiseViewModel, onCabin: () -> Unit, onFilters: () -> Unit) {
    val ctx = LocalContext.current
    var kitNote by remember { mutableStateOf<String?>(null) }
    val checks = vm.read {
        val me = me()
        val clock = WatchSeenStore.observeClock(ctx)
        Readiness.checks(bundle(), settings(), stars(), me["stateroom"] ?: booking()?.stateroom,
            Readiness.ReadyExtras(
                dining = me["dining"], clockNote = me["clockNote"], clock = clock,
                saved = WatchSeenStore.saved(ctx), alert = WatchSeenStore.alert(ctx),
                logLines = WatchHost.appLogLineCount(ctx),
                backup = BackupKitSaver.record(ctx),
                notificationsOk = androidx.core.app.NotificationManagerCompat.from(ctx).areNotificationsEnabled(),
                backgroundOk = (ctx.getSystemService(Context.POWER_SERVICE) as? android.os.PowerManager)
                    ?.isIgnoringBatteryOptimizations(ctx.packageName),
            ))
    }
    val left = checks.count { !it.ok }
    Section("READY TO SAIL?") {
        Text(if (left == 0) "You're ready to go offline" else "$left ${if (left == 1) "thing" else "things"} left before you go offline",
            style = MaterialTheme.typography.titleSmall)
        checks.forEach { c ->
            Column {
                Text((if (c.ok) "✓ " else "! ") + c.title, style = MaterialTheme.typography.bodyLarge)
                Note(c.text)
            }
        }
        if (checks.any { it.title.startsWith("Stateroom") && !it.ok }) TextButton(onCabin) { Text("Set it on the Cabin screen") }
        if (checks.any { it.title.startsWith("Too many") }) TextButton(onFilters) { Text("Hide categories") }
        if (checks.any { !it.ok && (it.title.startsWith("Dining room") || it.title.startsWith("Ship clock")) }) {
            TextButton(onCabin) { Text("Open the Cabin screen") }
        }
        if (checks.any { !it.ok && (it.title.startsWith("No backup") || it.title.startsWith("Backup out")) }) {
            TextButton({ kitNote = BackupKitSaver.save(ctx); vm.changed() }) { Text("Save reinstall kit") }
        }
        if (checks.any { !it.ok && it.title.startsWith("Notifications") }) {
            TextButton({
                ctx.startActivity(Intent(android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                    .putExtra(android.provider.Settings.EXTRA_APP_PACKAGE, ctx.packageName).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            }) { Text("Open notification settings") }
        }
        if (checks.any { !it.ok && it.title.startsWith("Background use") }) {
            // The settings list, not the request dialog: that one needs a permission this app doesn't ask for.
            TextButton({
                ctx.startActivity(Intent(android.provider.Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            }) { Text("Open battery settings") }
        }
        kitNote?.let { Note(it) }
    }
}

@Composable
private fun BackupCard(vm: CruiseViewModel) {
    var open by rememberSaveable { mutableStateOf(false) }
    var text by rememberSaveable { mutableStateOf("") }
    var problem by remember { mutableStateOf<String?>(null) }
    var done by remember { mutableStateOf(false) }
    Section("Backup: paste cruise data") {
        OutlinedButton(onClick = { open = !open }) { Text(if (open) "Hide" else "Paste data from the Windows sync tool") }
        if (open) {
            OutlinedTextField(text, { text = it; problem = null; done = false }, label = { Text("Cruise data (JSON)") }, minLines = 4,
                modifier = Modifier.fillMaxWidth())
            Button(onClick = { problem = vm.pasteBundle(text); done = problem == null; if (done) text = "" }, enabled = text.isNotBlank()) {
                Text("Use this data")
            }
            problem?.let { ErrorText(it) }
            if (done) Text("Cruise data saved.")
        }
    }
}
