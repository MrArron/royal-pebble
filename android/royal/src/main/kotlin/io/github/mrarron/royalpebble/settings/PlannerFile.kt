package io.github.mrarron.royalpebble.settings

import io.github.mrarron.royalpebble.royal.parseJson
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

/**
 * The planner file: what Share planner (Plan > Share) sends through Android's share sheet (Quick Share,
 * Bluetooth, messages, e-mail) so a travel companion can open the same sailing without a Royal login.
 * One JSON text file holding the sailing's public data (itinerary and schedule, never the `mine`
 * booking details) and the owner's plan message ([SharePlan], no cabin details). Import onto a phone
 * that has no copy of the sailing saves the data first, then runs the same review as a pasted plan.
 * A bare plan message (what Share plan sends) is accepted too.
 */
object PlannerFile {
    const val FORMAT = "royal-pebble-planner"
    const val VERSION = 1
    const val MAX_BYTES = 8 * 1024 * 1024
    /** Bundle keys that are public sailing data; everything else (notably `mine`) is left out. */
    private val PUBLIC_KEYS = listOf("format", "v", "generated", "ship", "sailDate", "itinerary", "schedule")

    fun fileName(shipCode: String, sailDate: String): String =
        "royal-pebble-planner-" + shipCode.filter { it.isLetterOrDigit() } + "-" + sailDate.filter { it.isDigit() || it == '-' } + ".txt"

    /** The bundle without booking details. */
    fun publicBundle(bundle: JsonObject): JsonObject = JsonObject(bundle.filterKeys { it in PUBLIC_KEYS })

    fun build(bundle: JsonObject, planText: String): String = JsonObject(linkedMapOf(
        "format" to JsonPrimitive(FORMAT),
        "v" to JsonPrimitive(VERSION),
        "plan" to JsonPrimitive(planText),
        "bundle" to publicBundle(bundle),
    )).toString()

    sealed class Parsed {
        /** [bundle] is null for a bare plan message. */
        data class Ok(val planText: String, val bundle: JsonObject?) : Parsed()
        data class Error(val message: String) : Parsed()
    }

    /** True when [text] looks like a planner file or a plan message (cheap check for incoming shares). */
    fun looksLikePlanner(text: String): Boolean = text.contains(FORMAT) || text.contains("RPPLAN")

    fun parse(text: String): Parsed {
        val t = text.trim()
        if (t.isEmpty()) return Parsed.Error("The file is empty.")
        if (t.length > MAX_BYTES) return Parsed.Error("That file is too big to be a planner.")
        if (!t.startsWith("{")) {
            return if (t.contains("RPPLAN")) Parsed.Ok(t, null) else Parsed.Error("That isn't a Royal Pebble planner or plan.")
        }
        val o = try { parseJson(t) as? JsonObject } catch (e: Exception) { null }
            ?: return Parsed.Error("That isn't a Royal Pebble planner or plan.")
        if (o["format"].str() != FORMAT) return Parsed.Error("That isn't a Royal Pebble planner or plan.")
        if (o["v"].num()?.toInt() != VERSION) return Parsed.Error("This planner comes from a newer Royal Pebble. Update the app and try again.")
        val plan = o["plan"].str()?.takeIf { it.contains("RPPLAN") } ?: return Parsed.Error("The planner has no plan in it.")
        val bundle = (o["bundle"] as? JsonObject)?.let { publicBundle(it) }
        if (bundle != null) Readiness.validate(bundle)?.let { return Parsed.Error("The sailing data in the planner can't be used: $it.") }
        return Parsed.Ok(plan, bundle)
    }
}
