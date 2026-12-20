package io.github.mrarron.royalpricecheck

import android.app.Application
import android.provider.Settings
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Switch
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import io.github.mrarron.royalpebble.royal.ShipSession
import io.github.mrarron.royalpebble.royal.ShipWifiTest
import io.github.mrarron.royalpebble.settings.StarSync
import io.github.mrarron.royalpebble.royal.UrlConnectionTransport
import io.github.mrarron.royalpebble.settings.CalendarPullRules
import io.github.mrarron.royalpricecheck.cruise.CruiseHome
import io.github.mrarron.royalpricecheck.watch.WatchHost
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.time.LocalDate
import java.time.format.DateTimeFormatter

/**
 * Settings > Ship Wi-Fi test ([ShipWifiTest]): runs only on a tap. Each run adds a `shipwifi-test` line to
 * the test log (Settings > Watch and logs > Share log file): statuses, counts and ages, nothing personal.
 */
class ShipWifiRun(private val app: Application, private val scope: CoroutineScope) {
    var running by mutableStateOf(false); private set
    var result by mutableStateOf<List<String>>(emptyList()); private set
    var hasSaved by mutableStateOf(false); private set
    var mode by mutableStateOf(false); private set
    var calendar by mutableStateOf(""); private set
    var twoWay by mutableStateOf(StarSync.Mode.OFF); private set
    var twoWayText by mutableStateOf(""); private set
    var canGoOn by mutableStateOf(false); private set
    var pullMin by mutableStateOf(0); private set
    var probeLines by mutableStateOf<List<String>>(emptyList()); private set
    var probeRepeat by mutableStateOf(false)
    var repeating by mutableStateOf(false); private set
    var foundText by mutableStateOf<String?>(null); private set
    var lockedText by mutableStateOf<String?>(null); private set

    fun runProbe() {
        if (running) return
        running = true
        probeLines = listOf("Running the probe\u2026 about a minute. Nothing is written to your account.")
        scope.launch {
            probeLines = withContext(Dispatchers.IO) {
                runCatching { CalendarProbeApp.run(app, probeRepeat) }.getOrElse {
                    WatchHost.logApp(app, "probe", "could not run: ${it.javaClass.simpleName}")
                    listOf("The probe could not run (${it.javaClass.simpleName}).")
                }
            }
            load()
            running = false
        }
    }

    fun lockIn() { CalendarFix.lock(app); load() }
    fun resetFix() { CalendarFix.reset(app); load() }
    fun stopRepeat() { CalendarProbeApp.stopRepeat(app); load() }

    fun load() {
        hasSaved = PasswordVault.shipTestSession(app) != null
        mode = CalendarSync.enabled(app)
        twoWay = TwoWayStars.mode(app)
        pullMin = CalendarSync.pullMinutes(app)
        foundText = CalendarFix.foundText(app)
        lockedText = CalendarFix.lockedLabel(app)
        repeating = CalendarProbeApp.repeating(app)
    }

    /** Switch on: only the check, which sends nothing. Switch off: stops sending; Royal's reminders stay. */
    fun useTwoWay(on: Boolean) {
        if (running) return
        canGoOn = false
        if (!on) {
            TwoWayStars.off(app)
            twoWayText = ""
            load()
            return
        }
        running = true
        twoWayText = "Reading your Royal calendar\u2026 nothing is sent yet."
        scope.launch {
            val out = withContext(Dispatchers.IO) {
                runCatching { withAccount { email, password -> TwoWayStars.check(app, email, password, RoyalSync.signIn.peek(email)) } }
                    .getOrElse {
                        WatchHost.logApp(app, "twoway", "check could not run: ${it.javaClass.simpleName}")
                        "The check could not run (${it.javaClass.simpleName})." to false
                    }
            }
            twoWayText = out.first
            canGoOn = out.second
            load()
            running = false
        }
    }

    /** The go-ahead after the check: self-test, first full sync, read back. */
    fun goOn() {
        if (running || !canGoOn) return
        running = true
        canGoOn = false
        twoWayText = "Testing with one throwaway reminder, then syncing\u2026"
        scope.launch {
            twoWayText = withContext(Dispatchers.IO) {
                runCatching { withAccount { email, password -> TwoWayStars.enable(app, email, password, RoyalSync.signIn.peek(email)) to false }.first }
                    .getOrElse {
                        WatchHost.logApp(app, "twoway", "enable could not run: ${it.javaClass.simpleName}")
                        "It could not run (${it.javaClass.simpleName}); two-way stays off."
                    }
            }
            load()
            running = false
        }
    }

    private fun withAccount(block: (String, String?) -> Pair<String, Boolean>): Pair<String, Boolean> {
        val account = RoyalAccount.current(app)
        val email = account?.email ?: ShipSession.decode(PasswordVault.shipTestSession(app))?.email
            ?: run {
                WatchHost.logApp(app, "twoway", "stopped: no Royal login saved in the app")
                return "Save your Royal login first (Settings > Account)." to false
            }
        return block(email, account?.password)
    }

    fun usePull(minutes: Int) {
        CalendarSync.setPullMinutes(app, minutes)
        pullMin = CalendarSync.pullMinutes(app)
    }

    fun useCalendar(on: Boolean) {
        CalendarSync.setEnabled(app, on)
        CalendarSync.reschedule(app)
        mode = on
        calendar = ""
        if (on) syncCalendar()
    }

    fun syncCalendar() {
        if (running) return
        running = true
        calendar = "Reading your Royal calendar\u2026"
        scope.launch {
            calendar = withContext(Dispatchers.IO) {
                val account = RoyalAccount.current(app)
                val email = account?.email ?: ShipSession.decode(PasswordVault.shipTestSession(app))?.email
                if (email == null) "Save your Royal login first (Settings > Account)."
                else CalendarSync.run(app, "Ship Wi-Fi page", email, account?.password, RoyalSync.signIn.peek(email), true)
            }
            load()
            running = false
        }
    }

    fun forget() {
        PasswordVault.deleteShipTestSession(app)
        hasSaved = false
    }

    fun run() {
        if (running) return
        running = true
        result = emptyList()
        scope.launch {
            result = withContext(Dispatchers.IO) {
                runCatching { once() }.getOrElse {
                    WatchHost.logApp(app, "shipwifi-test", "could not run: ${it.javaClass.simpleName}")
                    listOf("The test could not run (${it.javaClass.simpleName}).")
                }
            }
            load()
            running = false
        }
    }

    private fun once(): List<String> {
        val account = RoyalAccount.current(app)
        val sailing = CruiseHome.store(app).sailing()
        val saved = ShipSession.decode(PasswordVault.shipTestSession(app))
        val r = ShipWifiTest(UrlConnectionTransport(20_000), hosts = CalendarHostMemory(app)).run(
            account?.email, account?.password, sailing?.shipCode, sailing?.sailDate?.replace("-", ""),
            LocalDate.now().format(DateTimeFormatter.BASIC_ISO_DATE), saved,
        )
        r.keep?.let { PasswordVault.saveShipTestSession(app, it.encode()) }
        val airplane = Settings.Global.getInt(app.contentResolver, Settings.Global.AIRPLANE_MODE_ON, 0) != 0
        WatchHost.logApp(app, "shipwifi-test", r.logLine() + ", airplane=" + if (airplane) "on" else "off")
        return r.lines() + ("Airplane mode: " + if (airplane) "on" else "off")
    }
}

@Composable
internal fun ShipWifiPage(test: ShipWifiRun) {
    androidx.compose.runtime.LaunchedEffect(Unit) { test.load() }
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        if (test.foundText != null && test.lockedText == null) {
            Text("The probe found a way that works: ${test.foundText}.", style = MaterialTheme.typography.titleMedium, color = MaterialTheme.colorScheme.primary)
            Button(onClick = test::lockIn, enabled = !test.running) { Text("Lock in these settings") }
        }
        if (test.lockedText != null) {
            Text("Locked in: ${test.lockedText}. The calendar pulls ask this way. If it stops working the app goes back to the default and tells you.", style = MaterialTheme.typography.titleSmall)
            OutlinedButton(onClick = test::resetFix, enabled = !test.running) { Text("Reset to default") }
        }
        Text("Checks whether your Royal calendar answers over the ship's Wi-Fi without an internet package. It only reads, and changes nothing on your account or in this app's cruise data.")
        Text("1. At home, run it once with internet.\n2. On board: airplane mode on, then Wi-Fi back on, join the ship's Wi-Fi, and run it.\n3. Run it again a day later, to see if the saved sign-in still works.")
        Button(onClick = test::run, enabled = !test.running) { Text(if (test.running) "Testing…" else "Run test") }
        if (test.result.isNotEmpty()) {
            SelectionContainer { Text(test.result.joinToString("\n"), style = MaterialTheme.typography.bodyMedium) }
        }
        Text(
            "A successful sign-in is kept on this phone, encrypted, with your booking's ID numbers, so a later test can " +
                "try it where signing in is blocked. Your password is not part of it.",
            style = MaterialTheme.typography.bodySmall,
        )
        if (test.hasSaved) OutlinedButton(onClick = test::forget, enabled = !test.running) { Text("Delete the saved sign-in") }
        HorizontalDivider()
        Text("Calendar probe", style = MaterialTheme.typography.titleMedium)
        Text(
            "If the calendar is refused, this asks it in different ways, one at a time: other network, other address, other " +
                "request shapes, a brand-new sign-in, and some connection facts. It only reads, takes about a minute, and the " +
                "log gets one `probe` line per step with statuses, header names and sizes, never a token or any of your details. " +
                "If something works where the normal request doesn't, you are told and can lock it in.",
            style = MaterialTheme.typography.bodySmall,
        )
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Text("Repeat every 5 minutes for an hour afterwards", Modifier.weight(1f), style = MaterialTheme.typography.bodyMedium)
            Switch(checked = test.probeRepeat, onCheckedChange = { test.probeRepeat = it }, enabled = !test.running)
        }
        Button(onClick = test::runProbe, enabled = !test.running) { Text(if (test.running) "Working\u2026" else "Run the calendar probe") }
        if (test.repeating) OutlinedButton(onClick = test::stopRepeat) { Text("Stop the repeat") }
        if (test.probeLines.isNotEmpty()) SelectionContainer { Text(test.probeLines.joinToString("\n"), style = MaterialTheme.typography.bodySmall) }
        HorizontalDivider()
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Text("Ship Wi-Fi mode: star my Royal calendar", Modifier.weight(1f), style = MaterialTheme.typography.titleMedium)
            Switch(checked = test.mode, onCheckedChange = test::useCalendar, enabled = !test.running)
        }
        Text(
            "On: every refresh also reads your Royal calendar and stars those events. It only reads. Stars you set " +
                "yourself are never removed. Off: the app works as it did before. A sign-in lasts about an hour, so " +
                "where signing in is blocked this stops working after that.",
            style = MaterialTheme.typography.bodySmall,
        )
        if (test.mode) {
            Button(onClick = test::syncCalendar, enabled = !test.running) { Text("Bring in my calendar now") }
            if (test.calendar.isNotEmpty()) Text(test.calendar, style = MaterialTheme.typography.bodyMedium)
            HorizontalDivider()
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Text("Two-way stars: also put my stars on my Royal calendar", Modifier.weight(1f), style = MaterialTheme.typography.titleMedium)
                Switch(checked = test.twoWay != StarSync.Mode.OFF, onCheckedChange = test::useTwoWay, enabled = !test.running)
            }
            Text(
                "On: a star you set here is added to your Royal calendar as a reminder, and a reminder or booking on " +
                    "Royal's calendar becomes a star here. Turning it on first shows what would change and sends nothing, " +
                    "then runs a test with one throwaway reminder, brings both sides together, and checks that they agree. " +
                    "It only ever deletes reminders this app added, never a booking or a reminder you made in the Royal app. " +
                    "Off: nothing more is sent, and reminders already on Royal stay.",
                style = MaterialTheme.typography.bodySmall,
            )
            if (test.twoWay == StarSync.Mode.REVIEWED) Text("Not on yet: waiting for your go-ahead.", style = MaterialTheme.typography.bodySmall)
            if (test.canGoOn) Button(onClick = test::goOn, enabled = !test.running) { Text("Run the test and bring both sides together") }
            if (test.twoWayText.isNotEmpty()) SelectionContainer { Text(test.twoWayText, style = MaterialTheme.typography.bodyMedium) }
            HorizontalDivider()
            Text("Read my calendar on its own", style = MaterialTheme.typography.titleMedium)
            Text(
                "Catches an event you just added in the Royal app. Each pull reads only the calendar (no schedule or " +
                    "price download). Android can't go faster than every 15 minutes, and may run it later when the phone " +
                    "is saving battery. Needs internet or ship Wi-Fi at the time.",
                style = MaterialTheme.typography.bodySmall,
            )
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                CalendarPullRules.CHOICES.forEach { m ->
                    if (test.pullMin == m) Button(onClick = { test.usePull(m) }) { Text(if (m == 0) "Off" else "$m min") }
                    else OutlinedButton(onClick = { test.usePull(m) }) { Text(if (m == 0) "Off" else "$m min") }
                }
            }
            Text(CalendarPullRules.label(test.pullMin), style = MaterialTheme.typography.bodySmall)
        }
    }
}
