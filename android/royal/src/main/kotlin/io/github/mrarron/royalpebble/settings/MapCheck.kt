package io.github.mrarron.royalpebble.settings

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray

/**
 * Settings > Map check (docs/PROJECT_BRIEF.md, "Map check"): the open questions where the sources of a ship's map
 * disagree, for checking on board, with an answer, a spot and a note for each. The questions come from the bundle the
 * watch companion already ships (`src/pkjs/data/conflicts-<SHIP>.js`, built from `tools/shipmap/conflicts-<SHIP>.json`),
 * so a ship that gets a conflicts file gets this page with no more work. The copied notes use the same
 * `royal-pebble-map-notes` text as the Pebble settings page.
 */
object MapCheck {
    /** One open question: what to check and what each source says. */
    data class Conflict(val id: String, val kind: String, val check: String, val website: String, val app: String, val using: String)

    /** The answer to one question, or one problem the person added (then [place] names it). */
    data class Note(val answer: String = "", val where: String = "", val note: String = "", val place: String = "", val at: Long = 0) {
        val isEmpty get() = (answer.isEmpty() || answer == NOT_CHECKED) && where.isEmpty() && note.isEmpty() && place.isEmpty()
    }

    const val NOT_CHECKED = "not checked"
    val ANSWERS = listOf("website right", "app right", "neither", NOT_CHECKED)

    /** The questions in a generated `conflicts-<SHIP>.js` (`module.exports = {...};`), or none if it can't be read. */
    fun parse(js: String?): List<Conflict> {
        val text = js ?: return emptyList()
        val start = text.indexOf('{', text.indexOf("module.exports"))
        val end = text.lastIndexOf('}')
        if (start < 0 || end < start) return emptyList()
        return runCatching {
            Json.parseToJsonElement(text.substring(start, end + 1)).jsonObject["conflicts"]!!.jsonArray.map {
                val o = it.jsonObject
                fun s(k: String) = o[k]?.jsonPrimitive?.contentOrNull ?: ""
                Conflict(s("id"), s("kind"), s("check"), s("svg"), s("app"), s("using"))
            }
        }.getOrDefault(emptyList())
    }

    /** What the map uses today, in words. */
    fun usingText(c: Conflict): String = when (c.using) {
        "svg" -> "the website plan"
        "app" -> "the Royal app"
        "both" -> "both"
        "" -> "nothing yet"
        else -> c.using
    }

    /** Notes saved on the phone: `{"answers": {id: note}, "added": [note]}` for one ship. */
    fun notesToJson(answers: Map<String, Note>, added: List<Note>): String = buildJsonObject {
        put("answers", buildJsonObject { answers.filterValues { !it.isEmpty }.forEach { (id, n) -> put(id, noteJson(n)) } })
        putJsonArray("added") { added.filterNot { it.isEmpty }.forEach { add(noteJson(it)) } }
    }.toString()

    fun notesFromJson(text: String?): Pair<Map<String, Note>, List<Note>> {
        val o = runCatching { Json.parseToJsonElement(text ?: "").jsonObject }.getOrNull() ?: return emptyMap<String, Note>() to emptyList()
        val answers = (o["answers"] as? JsonObject)?.mapValues { noteFrom(it.value as? JsonObject) } ?: emptyMap()
        val added = (o["added"] as? JsonArray)?.map { noteFrom(it as? JsonObject) } ?: emptyList()
        return answers to added
    }

    private fun noteJson(n: Note) = buildJsonObject {
        put("answer", n.answer); put("where", n.where); put("note", n.note); put("place", n.place); put("at", n.at)
    }

    private fun noteFrom(o: JsonObject?): Note {
        fun s(k: String) = o?.get(k)?.jsonPrimitive?.contentOrNull ?: ""
        return Note(s("answer"), s("where"), s("note"), s("place"), s("at").toLongOrNull() ?: 0)
    }

    /** How many questions have an answer other than "not checked", a spot or a note. */
    fun answered(conflicts: List<Conflict>, answers: Map<String, Note>): Int =
        conflicts.count { answers[it.id]?.isEmpty == false }

    /** The text to copy after the sailing: the Pebble settings page's `royal-pebble-map-notes` v1 layout. [when] formats a time. */
    fun export(ship: String, conflicts: List<Conflict>, answers: Map<String, Note>, added: List<Note>,
               copiedAt: String, at: (Long) -> String): String {
        fun noteObj(n: Note, withPlace: Boolean) = buildJsonObject {
            if (withPlace) put("place", n.place)
            if (!withPlace) put("answer", n.answer.ifEmpty { NOT_CHECKED })
            if (n.where.isNotEmpty()) put("where", buildJsonObject { put("pos", n.where) })
            if (n.note.isNotEmpty()) put("note", n.note)
            if (n.at > 0) put("at", at(n.at))
        }
        val root = buildJsonObject {
            put("format", "royal-pebble-map-notes"); put("v", 1); put("ship", ship); put("source", "android app")
            put("copied", copiedAt)
            put("conflicts", buildJsonObject {
                conflicts.forEach { c ->
                    val n = answers[c.id] ?: Note()
                    put(c.id, buildJsonObject {
                        put("check", c.check)
                        noteObj(n, false).forEach { (k, v) -> put(k, v) }
                    })
                }
            })
            putJsonArray("added") { added.filterNot { it.isEmpty }.forEach { add(noteObj(it, true)) } }
        }
        return Json { prettyPrint = true }.encodeToString(JsonObject.serializer(), root)
    }

}
