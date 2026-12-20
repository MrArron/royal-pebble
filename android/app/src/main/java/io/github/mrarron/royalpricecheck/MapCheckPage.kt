package io.github.mrarron.royalpricecheck

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.Button
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshots.SnapshotStateList
import androidx.compose.runtime.snapshots.SnapshotStateMap
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import io.github.mrarron.royalpebble.settings.MapCheck
import io.github.mrarron.royalpricecheck.cruise.Choice
import io.github.mrarron.royalpricecheck.cruise.Note
import io.github.mrarron.royalpricecheck.cruise.Page
import io.github.mrarron.royalpricecheck.cruise.CruiseViewModel
import io.github.mrarron.royalpricecheck.cruise.Section
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/** Where the ship's open map questions come from: the file the watch companion already ships (`MapCheck`). */
internal object MapCheckSource {
    fun questions(ship: String): List<MapCheck.Conflict> {
        if (ship.isEmpty() || !ship.all { it.isLetterOrDigit() }) return emptyList()
        val js = MapCheckSource::class.java.classLoader?.getResourceAsStream("royalpebble/pkjs/data/conflicts-$ship.js")
            ?.use { it.readBytes().toString(Charsets.UTF_8) }
        return MapCheck.parse(js)
    }

    /** How many questions are open for [ship], or null when the ship has no map questions (the Settings row is then hidden). */
    fun openCount(ship: String): Int? = questions(ship).takeIf { it.isNotEmpty() }?.size
}

/**
 * Settings > Map check (docs/PROJECT_BRIEF.md, "Map check"): the same open map questions as the Pebble settings page's
 * Me > Map check card, for checking on board. Answers and notes are saved on this phone as you type; Copy notes gives
 * the `royal-pebble-map-notes` text to share after the sailing. A ship gets this page by having a conflicts file.
 */
@Composable
internal fun MapCheckPage(cvm: CruiseViewModel) {
    val c = LocalContext.current
    val ship = cvm.read { shipCode() }
    val questions = remember(ship) { MapCheckSource.questions(ship) }
    val answers: SnapshotStateMap<String, MapCheck.Note> = remember(ship) {
        mutableStateMapOf<String, MapCheck.Note>().apply { putAll(MapCheck.notesFromJson(Prefs.mapNotes(c, ship)).first) }
    }
    val added: SnapshotStateList<MapCheck.Note> = remember(ship) {
        mutableStateListOf<MapCheck.Note>().apply { addAll(MapCheck.notesFromJson(Prefs.mapNotes(c, ship)).second) }
    }
    var copied by remember { mutableStateOf<String?>(null) }

    fun saveAll() {
        Prefs.setMapNotes(c, ship, MapCheck.notesToJson(answers.toMap(), added.toList()))
        copied = null
    }
    fun set(id: String, f: (MapCheck.Note) -> MapCheck.Note) {
        answers[id] = f(answers[id] ?: MapCheck.Note()).copy(at = System.currentTimeMillis())
        saveAll()
    }

    Page {
        Text("${MapCheck.answered(questions, answers)} of ${questions.size} checked", style = androidx.compose.material3.MaterialTheme.typography.titleMedium)
        Note("The map was built from two sources that disagree in places. On board, check each question and note what's right. " +
            "Answers save as you type. After the sailing, copy the notes so the map can be fixed.")
        questions.forEach { q ->
            val n = answers[q.id] ?: MapCheck.Note()
            Section(q.check) {
                Note("Website plan: ${q.website}")
                Note("Royal app: ${q.app}")
                Note("The map uses ${MapCheck.usingText(q)} for now.")
                Choice(MapCheck.ANSWERS, n.answer.ifEmpty { MapCheck.NOT_CHECKED }, { it.replaceFirstChar { ch -> ch.uppercase() } }) { a -> set(q.id) { it.copy(answer = a) } }
                OutlinedTextField(n.where, { v -> set(q.id) { it.copy(where = v.take(80)) } }, label = { Text("Where (deck, spot, side)") },
                    singleLine = true, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(n.note, { v -> set(q.id) { it.copy(note = v.take(400)) } }, label = { Text("Note") }, modifier = Modifier.fillMaxWidth())
            }
        }
        added.forEachIndexed { i, a ->
            Section("Another problem") {
                OutlinedTextField(a.place, { v -> added[i] = a.copy(place = v.take(80), at = System.currentTimeMillis()); saveAll() },
                    label = { Text("Place or what's wrong") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(a.where, { v -> added[i] = a.copy(where = v.take(80), at = System.currentTimeMillis()); saveAll() },
                    label = { Text("Where (deck, spot, side)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(a.note, { v -> added[i] = a.copy(note = v.take(400), at = System.currentTimeMillis()); saveAll() },
                    label = { Text("Note") }, modifier = Modifier.fillMaxWidth())
                TextButton({ added.removeAt(i); saveAll() }) { Text("Remove") }
            }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            OutlinedButton({ added.add(MapCheck.Note()) }) { Text("Add a problem") }
            Button({
                val fmt = SimpleDateFormat("yyyy-MM-dd HH:mm", Locale.US)
                val text = MapCheck.export(ship, questions, answers.toMap(), added.toList(), fmt.format(Date())) { fmt.format(Date(it)) }
                (c.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager).setPrimaryClip(ClipData.newPlainText("Royal Pebble map notes", text))
                copied = "Copied. Paste it into a message after the sailing."
            }) { Text("Copy notes") }
        }
        copied?.let { Note(it) }
        TextButton({ answers.clear(); added.clear(); saveAll() }) { Text("Clear notes") }
    }
}
