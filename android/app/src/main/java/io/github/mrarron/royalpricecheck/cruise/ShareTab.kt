package io.github.mrarron.royalpricecheck.cruise

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import io.github.mrarron.royalpebble.settings.PlannerFile
import io.github.mrarron.royalpricecheck.watch.WatchHost
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.Button
import androidx.compose.material3.Checkbox
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import io.github.mrarron.royalpebble.settings.CruiseSession
import io.github.mrarron.royalpebble.settings.SharePlan

/** Share my plan (docs/DESIGN.md §12.2): send your stars, entries and day settings to a travel companion, or import theirs. */
@Composable
fun ShareTab(vm: CruiseViewModel, incoming: String? = null, onIncomingHandled: () -> Unit = {}) {
    val ctx = LocalContext.current
    var withCabin by rememberSaveable { mutableStateOf(false) }
    var pasted by rememberSaveable { mutableStateOf("") }
    var read by remember { mutableStateOf<CruiseSession.PlanRead?>(null) }
    var reviewing by remember { mutableStateOf(false) }
    var result by remember { mutableStateOf<String?>(null) }
    val take = remember { mutableStateMapOf<Int, Boolean>() }

    var pendingSailing by remember { mutableStateOf<PlannerFile.Parsed.Ok?>(null) }
    var planner by remember { mutableStateOf<String?>(null) }

    /** A planner file or plan message came in (share sheet, opened file or picked file): read it, then review. */
    fun handle(text: String) {
        result = null; reviewing = false; take.clear(); pendingSailing = null
        when (val p = PlannerFile.parse(text)) {
            is PlannerFile.Parsed.Error -> { result = p.message; WatchHost.logApp(ctx, "planner", "import: refused (${p.message.take(60)})") }
            is PlannerFile.Parsed.Ok -> {
                val b = p.bundle
                if (b != null && !vm.isShownSailing(b)) pendingSailing = p
                else { pasted = p.planText; read = vm.session.readPlan(p.planText) }
            }
        }
    }
    androidx.compose.runtime.LaunchedEffect(incoming) { if (incoming != null) { handle(incoming); onIncomingHandled() } }
    val pick = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) PlannerShare.readUri(ctx, uri)?.let { handle(it) } ?: run { result = "Couldn't read that file." }
    }

    val counts = vm.read { SharePlan.counts(SharePlan.build(myPlan(), withCabin)) }
    Page {
        Section("Share planner") {
            Text("Sends this sailing's schedule and your plan (stars, personal entries, day settings) as one small file, " +
                "through Android's share sheet: Quick Share (Nearby Share), Bluetooth, messages or e-mail. Whoever gets it opens " +
                "it in Royal Pebble, with no Royal login. It never includes your booking, stateroom, name or password.")
            Button({
                val f = vm.plannerFile()
                if (f == null) result = "Download your sailing first (Trip). The demo cruise can't be shared."
                else result = runCatching {
                    val (name, size) = PlannerShare.share(ctx, f.first, f.second)
                    WatchHost.logApp(ctx, "planner", "share: wrote $name (${(size + 1023) / 1024} KB, ${counts.stars} stars) and opened the share sheet")
                    null
                }.getOrElse { "Couldn't share: ${it::class.java.simpleName}" }
            }) { Text("Share planner file") }
            OutlinedButton({ pick.launch(arrayOf("*/*")) }) { Text("Import a planner file") }
            Note("On the other phone, tap the received file (or Royal Pebble's Import a planner file). It adds your sailing if they don't have it, then shows the stars to add. It never removes anything of theirs.")
            pendingSailing?.let { p ->
                Text("This planner is for a sailing this app doesn't show. Importing adds it and shows it here; the sailing you have now is kept.")
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button({
                        val err = vm.importSailing(p.bundle!!)
                        pendingSailing = null
                        if (err != null) result = err else { pasted = p.planText; read = vm.session.readPlan(p.planText) }
                    }) { Text("Add this sailing") }
                    TextButton({ pendingSailing = null }) { Text("Cancel") }
                }
            }
        }
        Section("Share my plan") {
            Text("Goes in the message: ${counts.stars} stars, ${counts.personal} personal entries, ${counts.daySettings} day settings, " +
                "${counts.itinerary} itinerary changes, ${counts.venues} venue fixes" + (if (withCabin) ", ${counts.cabin} cabin details." else "."))
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Checkbox(withCabin, { withCabin = it })
                Text("Include cabin details (we share a cabin)", Modifier.weight(1f))
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Button({
                    val text = vm.read { sharePlanText(withCabin) }
                    val send = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text)
                    ctx.startActivity(Intent.createChooser(send, "Share plan").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                }) { Text("Share plan") }
                OutlinedButton({
                    val text = vm.read { sharePlanText(withCabin) }
                    (ctx.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager).setPrimaryClip(ClipData.newPlainText("Royal Pebble plan", text))
                    result = "Copied."
                }) { Text("Copy") }
            }
            Note("The message holds your plan as text. Whoever gets it opens Royal Pebble, goes to Share my plan and pastes it into Import plan. This works with the Pebble app's settings page too.")
        }
        Section("Import plan") {
            OutlinedTextField(pasted, {
                pasted = it; reviewing = false; result = null; take.clear()
                read = if (it.isBlank()) null else vm.session.readPlan(it)
            }, label = { Text("Paste the whole message") }, minLines = 3, modifier = Modifier.fillMaxWidth())
            when (val r = read) {
                null -> {}
                is CruiseSession.PlanRead.Error -> if (r.message.isNotEmpty()) ErrorText(r.message)
                is CruiseSession.PlanRead.Ready -> {
                    val items = r.diff.items
                    if (items.isEmpty()) {
                        Text("Nothing to import. Your plan already has everything in theirs.")
                    } else {
                        Text("${items.size} ${if (items.size == 1) "difference" else "differences"} · same ship and sail date")
                        if (!reviewing) {
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                Button({ result = applyImport(vm, items, emptyMap()); WatchHost.logApp(ctx, "planner", "import: applied $result"); pasted = ""; read = null }) { Text("Accept all") }
                                OutlinedButton({ reviewing = true }) { Text("Review each") }
                                TextButton({ pasted = ""; read = null }) { Text("Reject import") }
                            }
                            Note("Accept all adds their stars and uses their settings where they differ. It never unstars or deletes anything of yours.")
                        } else {
                            items.forEachIndexed { i, item ->
                                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    Checkbox(take[i] ?: item.takeTheirs, { take[i] = it })
                                    Text(SharePlan.describe(item), Modifier.weight(1f))
                                }
                            }
                            Note("Ticked: take theirs. Unticked: keep yours.")
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                Button({ result = applyImport(vm, items, take.toMap()); pasted = ""; read = null; reviewing = false; take.clear() }) { Text("Apply") }
                                TextButton({ pasted = ""; read = null; reviewing = false; take.clear() }) { Text("Reject import") }
                            }
                        }
                    }
                    if (r.diff.venueFixesSkipped > 0) Note("${r.diff.venueFixesSkipped} venue fixes in this plan aren't imported here yet; the Pebble app's settings page imports them.")
                }
            }
            result?.let { Text(it) }
        }
    }
}

private fun applyImport(vm: CruiseViewModel, items: List<SharePlan.Item>, take: Map<Int, Boolean>): String {
    var done: CruiseSession.Applied? = null
    vm.edit("shared plan applied") { done = applyPlan(items, take) }
    val a = done ?: return "Nothing changed."
    return "Imported: ${a.stars} stars added, ${a.unstarred} unstarred, ${a.personal} entries, ${a.days} day settings, ${a.cabin} cabin details."
}
