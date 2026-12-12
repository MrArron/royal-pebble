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
    var pullMin by mutableStateOf(0); private set

    fun load() {
        hasSaved = PasswordVault.shipTestSession(app) != null
        mode = CalendarSync.enabled(app)
        pullMin = CalendarSync.pullMinutes(app)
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
        val r = ShipWifiTest(UrlConnectionTransport(20_000)).run(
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
