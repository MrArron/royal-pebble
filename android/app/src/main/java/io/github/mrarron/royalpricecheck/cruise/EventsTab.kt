package io.github.mrarron.royalpricecheck.cruise

import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Star
import androidx.compose.material.icons.outlined.StarBorder
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.SuggestionChip
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import io.github.mrarron.royalpebble.settings.CalendarMarks
import io.github.mrarron.royalpebble.settings.CruiseData
import io.github.mrarron.royalpebble.settings.Event
import io.github.mrarron.royalpebble.settings.ItineraryDay
import io.github.mrarron.royalpebble.settings.PlaceSuggest
import io.github.mrarron.royalpebble.settings.SettingsRules
import io.github.mrarron.royalpebble.settings.isHhmm
import io.github.mrarron.royalpebble.store.CruiseStore
import java.time.LocalDate

/** "9:00a", "1:30p", or "no time". */
internal fun shortClock(time: String?): String {
    val m = CruiseData.minutesOf(time) ?: return "No time"
    val h = m / 60
    return "${if (h % 12 == 0) 12 else h % 12}:${(m % 60).toString().padStart(2, '0')}${if (h < 12) "a" else "p"}"
}

/** `Day 3 · Mon 14 Dec`, from the sailing's own day numbers (a date outside the itinerary shows without one). */
private fun dayText(days: List<ItineraryDay>, date: String): String =
    CruiseData.dayLabel(days.firstOrNull { it.date == date }?.day ?: 0, date)

private fun detail(e: Event): String = listOfNotNull(
    shortClock(e.time),
    e.venue.takeIf { it.isNotBlank() },
    e.minutes.takeIf { it > 0 }?.let { if (it >= 60) "${it / 60} h" + (if (it % 60 != 0) " ${it % 60}" else "") else "$it min" },
    e.ageMin?.takeIf { it > 0 }?.let { "Ages $it+" },
    "Fee applies".takeIf { e.fee && !e.paid },
).joinToString(" · ")

/** Settings > Events (docs/DESIGN.md §12.5): stars, reserved marks, booked sessions, personal entries. */
@Composable
fun EventsTab(vm: CruiseViewModel) {
    val days = vm.read { itinerary() }
    val events = vm.read { events() }
    val settings = vm.read { settings() }
    val stars = vm.read { stars() }
    val personal = vm.read { SettingsRules.personal(settings()) }
    val reservations = vm.read { store.reservations() }
    val onRoyal = vm.read { CalendarMarks.fromRoyal(store) }
    val byHand = vm.read { CalendarMarks.byHand(store) }
    val others = vm.read { CalendarMarks.others(store) }
    val today = LocalDate.now().toString()
    var day by rememberSaveable { mutableStateOf("") }
    val selected = if (days.any { it.date == day }) day else (days.firstOrNull { it.date == today } ?: days.firstOrNull())?.date ?: ""
    var view by rememberSaveable { mutableStateOf("day") }
    var query by rememberSaveable { mutableStateOf("") }
    var showAllPaid by rememberSaveable { mutableStateOf(false) }

    fun starred(e: Event) = stars[e.key] == true
    fun reserved(e: Event) = stars[CruiseStore.RESERVED_PREFIX + e.key] == true
    fun needsReserving(e: Event) = starred(e) && e.reservation && !reserved(e)
    val toReserve = events.count { needsReserving(it) }
    fun calendar(e: Event) = if (e.key in onRoyal) 1 else if (e.key in byHand) 2 else 0
    val onCalendar = events.count { calendar(it) > 0 }

    val q = query.trim()
    val shown: List<Event> = when {
        q.isNotEmpty() -> events.filter { it.title.contains(q, true) || it.venue.contains(q, true) }.take(150)
        view == "starred" -> events.filter { starred(it) }
        view == "reserve" -> events.filter { needsReserving(it) }
        view == "cal" -> events.filter { calendar(it) > 0 }
        else -> events.filter { it.date == selected && !it.paid }
    }
    // By day leaves out what Filters keeps off the watch (as the settings page does, DESIGN.md §12.4);
    // search still finds those events, marked Hidden on watch. Starred ones always stay.
    fun hiddenHere(e: Event) = q.isEmpty() && view == "day" && CruiseData.hiddenByFilters(e, settings) && !starred(e)
    val hiddenCount = shown.count { hiddenHere(it) }
    val listed = if (hiddenCount > 0) shown.filterNot { hiddenHere(it) } else shown
    val paidToday = if (q.isEmpty() && view == "day") events.filter { it.date == selected && it.paid } else emptyList()
    val showDays = q.isNotEmpty() || view != "day"

    LazyColumn(Modifier.fillMaxSize().padding(horizontal = 16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        item {
            OutlinedTextField(query, { query = it }, label = { Text("Search every day") }, singleLine = true, modifier = Modifier.fillMaxWidth())
        }
        item {
            Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                FilterChip(view == "day", { view = "day" }, label = { Text("By day") })
                FilterChip(view == "starred", { view = "starred" }, label = { Text("★ Starred") })
                if (onCalendar > 0) FilterChip(view == "cal", { view = "cal" }, label = { Text("On my Royal calendar · $onCalendar") })
                if (toReserve > 0) FilterChip(view == "reserve", { view = "reserve" }, label = { Text("To reserve · $toReserve") })
            }
        }
        if (view == "day" && q.isEmpty()) {
            item {
                Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    days.forEach { d -> FilterChip(d.date == selected, { day = d.date }, label = { Text(CruiseData.dayLabel(d.day, d.date)) }) }
                }
            }
            val dayInfo = days.firstOrNull { it.date == selected }
            if (dayInfo != null) item {
                val dress = CruiseData.dressCode(events, selected)
                Card(Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        Text(CruiseData.dayLabel(dayInfo.day, dayInfo.date), style = MaterialTheme.typography.labelLarge)
                        Text(dayInfo.port.ifBlank { "At sea" }, style = MaterialTheme.typography.titleMedium)
                        Text(if (dress != null) "Dress code: $dress" else "Dress code: not in Royal's schedule data",
                            style = MaterialTheme.typography.bodyMedium)
                    }
                }
            }
            val res = reservations.filter { it.date == selected }
            if (res.isNotEmpty()) item {
                Card(Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Text("FROM YOUR BOOKING", style = MaterialTheme.typography.labelMedium)
                        res.forEach { r ->
                            Text(r.title, style = MaterialTheme.typography.titleSmall)
                            Text(listOfNotNull(
                                r.meet?.let { "Meet ${shortClock(it)}" } ?: r.time?.let { shortClock(it) },
                                r.end?.let { "ends ${shortClock(it)}" },
                                "${r.guests} ${if (r.guests == 1) "guest" else "guests"}",
                            ).joinToString(" · "))
                        }
                        Note("From your booking. Change it in the Royal app.")
                    }
                }
            }
            val elsewhere = others.filter { it.date == selected }
            if (elsewhere.isNotEmpty()) item {
                Card(Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Text("ON YOUR ROYAL CALENDAR", style = MaterialTheme.typography.labelMedium)
                        elsewhere.forEach { o ->
                            Text(o.title, style = MaterialTheme.typography.titleSmall)
                            Text(listOfNotNull(o.time.takeIf { it.isNotBlank() }?.let { shortClock(it) }, o.venue.takeIf { it.isNotBlank() }).joinToString(" · "))
                        }
                        Note("Not in the ship's schedule list. Read from your Royal calendar.")
                    }
                }
            }
            item { PersonalCard(vm, selected, personal.filter { it.date == selected }, events.map { it.venue }.filter { it.isNotBlank() }.distinct()) }
        }
        if (listed.isEmpty()) item { Note(if (q.isNotEmpty()) "No events match." else if (view == "day") "No events on this day." else "Nothing here yet.") }
        itemsIndexed(listed) { i, e ->
            if (showDays && (i == 0 || listed[i - 1].date != e.date)) Text(dayText(days, e.date), style = MaterialTheme.typography.labelLarge)
            EventRow(e, starred(e), reserved(e), calendar(e), CruiseData.hiddenByFilters(e, settings) && !starred(e),
                onStar = { vm.edit(if (it) "star added" else "star removed") { setStar(e.key, it) } },
                onCalendar = { vm.edit(if (it) "calendar mark added" else "calendar mark removed") { CalendarMarks.setByHand(store, e.key, it) } },
                onReserved = { vm.edit(if (it) "reserved mark added" else "reserved mark removed") { setStar(CruiseStore.RESERVED_PREFIX + e.key, it) } })
        }
        if (hiddenCount > 0) item {
            Note("$hiddenCount more hidden by your Filters. Search finds them, marked Hidden on watch.")
        }
        if (paidToday.isNotEmpty()) {
            item { Text("Booked activities and excursions", style = MaterialTheme.typography.titleMedium) }
            item { Note("Paid classes and shore excursions. Pick a session to star it and mark it reserved; only picked sessions reach the watch.") }
            items(if (showAllPaid) paidToday else paidToday.take(20)) { e ->
                val picked = starred(e)
                Card(Modifier.fillMaxWidth()) {
                    Row(Modifier.padding(12.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Column(Modifier.weight(1f)) {
                            Text(e.title, style = MaterialTheme.typography.titleSmall)
                            Text(detail(e) + (e.price?.let { " · from \$$it" } ?: ""))
                        }
                        if (picked) Button({ vm.edit("pick removed") { pick(e.key, false) } }) { Text("✓ Picked") }
                        else OutlinedButton({ vm.edit("pick added") { pick(e.key, true) } }) { Text("Pick") }
                    }
                }
            }
            if (!showAllPaid && paidToday.size > 20) item { TextButton({ showAllPaid = true }) { Text("Show all ${paidToday.size}") } }
        }
        item { Note("") }
    }
}

@Composable
private fun EventRow(e: Event, starred: Boolean, reserved: Boolean, calendar: Int, hidden: Boolean, onStar: (Boolean) -> Unit, onCalendar: (Boolean) -> Unit, onReserved: (Boolean) -> Unit) {
    Card(Modifier.fillMaxWidth()) {
        Column(Modifier.padding(start = 12.dp, top = 4.dp, bottom = 8.dp, end = 4.dp)) {
            Row {
                Column(Modifier.weight(1f).padding(top = 8.dp)) {
                    Text(e.title, style = MaterialTheme.typography.titleSmall)
                    Text(detail(e), style = MaterialTheme.typography.bodyMedium)
                }
                IconButton({ onStar(!starred) }) {
                    Icon(if (starred) Icons.Filled.Star else Icons.Outlined.StarBorder,
                        contentDescription = if (starred) "Unstar" else "Star", tint = MaterialTheme.colorScheme.primary)
                }
            }
            if (hidden) Note("Hidden on watch")
            when (calendar) {
                1 -> Note("✓ On my Royal calendar")
                2 -> TextButton({ onCalendar(false) }) { Text("✓ On my Royal calendar · Not on it") }
                else -> TextButton({ onCalendar(true) }) { Text("Mark on my Royal calendar") }
            }
            if (e.reservation) {
                if (!starred) Note("Reservation needed · star it to track")
                else if (reserved) TextButton({ onReserved(false) }) { Text("✓ Reserved · Not reserved") }
                else Row {
                    Text("Reservation needed", Modifier.padding(top = 12.dp), style = MaterialTheme.typography.bodyMedium)
                    TextButton({ onReserved(true) }) { Text("✓ Mark reserved") }
                }
            }
        }
    }
}

@OptIn(androidx.compose.foundation.layout.ExperimentalLayoutApi::class)
@Composable
private fun PersonalCard(vm: CruiseViewModel, date: String, entries: List<SettingsRules.Personal>, scheduleVenues: List<String>) {
    var open by rememberSaveable { mutableStateOf(false) }
    var title by rememberSaveable { mutableStateOf("") }
    var place by rememberSaveable { mutableStateOf("") }
    var time by rememberSaveable { mutableStateOf("") }
    var minutes by rememberSaveable { mutableStateOf("") }
    Card(Modifier.fillMaxWidth()) {
        Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text("MY ENTRIES", style = MaterialTheme.typography.labelMedium)
            entries.forEach { p ->
                Row {
                    Column(Modifier.weight(1f)) {
                        Text(p.title, style = MaterialTheme.typography.titleSmall)
                        Text(listOfNotNull(p.time?.let { shortClock(it) }, p.venue.takeIf { it.isNotBlank() },
                            p.minutes.takeIf { it > 0 }?.let { "$it min" }).joinToString(" · "))
                    }
                    TextButton({ vm.edit("personal event removed") { removePersonal(p.id) } }) { Text("Remove") }
                }
            }
            if (entries.isEmpty()) Note("Your own reminders (dinner, spa) get alerts like starred events.")
            OutlinedButton({ open = !open }) { Text(if (open) "Cancel" else "Add an entry") }
            if (open) {
                OutlinedTextField(title, { title = it.take(63) }, label = { Text("Title") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(place, { place = it.take(31) }, label = { Text("Place") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                // Ship places matching what's typed, so it names the venue directions know.
                val suggestions = remember(place, scheduleVenues) { PlaceSuggest.suggest(PlaceSuggest.BUILT_IN + scheduleVenues, place) }
                if (suggestions.isNotEmpty()) {
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        suggestions.forEach { name -> SuggestionChip(onClick = { place = name.take(31) }, label = { Text(name) }) }
                    }
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(time, { time = it.take(5) }, label = { Text("Time HH:MM") }, singleLine = true, modifier = Modifier.weight(1f),
                        isError = time.isNotEmpty() && !isHhmm(time))
                    OutlinedTextField(minutes, { minutes = it.filter { c -> c.isDigit() }.take(4) }, label = { Text("Minutes") }, singleLine = true,
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), modifier = Modifier.weight(1f))
                }
                Button(onClick = {
                    var added = false
                    vm.edit("personal event added") { added = addPersonal(SettingsRules.Personal(title.trim(), place.trim(), date, time.takeIf { isHhmm(it) }, minutes.toIntOrNull() ?: 0)) }
                    if (added) { title = ""; place = ""; time = ""; minutes = ""; open = false }
                }, enabled = title.isNotBlank() && (time.isEmpty() || isHhmm(time)) && date.isNotEmpty()) { Text("Add") }
            }
        }
    }
}
