package io.github.mrarron.royalpebble.settings

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.longOrNull

/**
 * Keeps the scheduled calendar pulls from filling the app log: at sea they ran every 15 minutes and wrote two lines
 * each, half of all app lines, almost all the same success. Successful pulls are counted and written as one summary
 * line per hour (pulls, failures by reason, median and slowest time, which address answered, the ship or shore label).
 * A failed pull is always a full line, and every pull is a full line for [DETAIL_MS] after a failure or a change of
 * network, so what led up to a problem and what came after it can be read pull by pull.
 *
 * The state is kept as JSON ([toJson], [fromJson]) between pulls, so a stopped app doesn't lose the hour's counts.
 */
class PullLogSummary private constructor(
    private var hourStart: Long,
    private var detailUntil: Long,
    private var lastNet: String?,
    private val times: MutableList<Long>,
    private val failures: MutableMap<String, Int>,
    private val hosts: MutableMap<String, Int>,
    private val labels: MutableMap<String, Int>,
    private var pulls: Int,
) {
    constructor() : this(0, 0, null, ArrayList(), LinkedHashMap(), LinkedHashMap(), LinkedHashMap(), 0)

    /** One pull. [reason] is null on success. [line] is the full detail line, written when this pull is worth one. */
    class Pull(val atMs: Long, val ok: Boolean, val reason: String?, val ms: Long, val host: String, val label: String, val net: String, val line: String)

    /** The lines to write now for [p]: possibly the previous hour's summary, and the pull's own line. */
    fun record(p: Pull): List<String> {
        val out = ArrayList<String>()
        if (hourStart == 0L) hourStart = p.atMs
        if (p.atMs - hourStart >= HOUR_MS) {
            summary(p.atMs)?.let { out += it }
            reset(p.atMs)
        }
        val netChanged = lastNet != null && lastNet != p.net
        lastNet = p.net
        if (netChanged) {
            detailUntil = p.atMs + DETAIL_MS
            out += "network changed: now ${p.net}; every pull is written in full for 24 h"
        }
        pulls++
        times += p.ms
        if (p.host.isNotEmpty()) hosts.merge(p.host, 1, Int::plus)
        if (p.label.isNotEmpty()) labels.merge(p.label, 1, Int::plus)
        if (!p.ok) {
            failures.merge(p.reason ?: "failed", 1, Int::plus)
            detailUntil = p.atMs + DETAIL_MS
            out += p.line
        } else if (p.atMs < detailUntil) {
            out += p.line
        }
        return out
    }

    private fun reset(now: Long) {
        hourStart = now
        times.clear(); failures.clear(); hosts.clear(); labels.clear(); pulls = 0
    }

    private fun summary(now: Long): String? {
        if (pulls == 0) return null
        val failed = failures.values.sum()
        val sorted = times.sorted()
        val median = sorted[sorted.size / 2]
        val s = StringBuilder("pulls in the last hour: $pulls, ${pulls - failed} ok, $failed failed")
        if (failures.isNotEmpty()) s.append(" (").append(failures.entries.joinToString(", ") { "${it.value}x ${it.key}" }).append(')')
        s.append(", median $median ms, slowest ${sorted.last()} ms")
        if (hosts.isNotEmpty()) s.append(", answered by ").append(hosts.entries.joinToString(", ") { "${it.key} (${it.value})" })
        if (labels.isNotEmpty()) s.append(", label ").append(labels.entries.joinToString(", ") { "${it.key} (${it.value})" })
        return s.toString()
    }

    fun toJson(): String = JsonObject(mapOf(
        "hourStart" to JsonPrimitive(hourStart), "detailUntil" to JsonPrimitive(detailUntil),
        "net" to JsonPrimitive(lastNet ?: ""), "pulls" to JsonPrimitive(pulls),
        "times" to JsonArray(times.map { JsonPrimitive(it) }),
        "failures" to JsonObject(failures.mapValues { JsonPrimitive(it.value) }),
        "hosts" to JsonObject(hosts.mapValues { JsonPrimitive(it.value) }),
        "labels" to JsonObject(labels.mapValues { JsonPrimitive(it.value) }),
    )).toString()

    companion object {
        const val HOUR_MS = 60L * 60_000
        const val DETAIL_MS = 24L * 60 * 60_000

        fun fromJson(text: String?): PullLogSummary {
            if (text.isNullOrBlank()) return PullLogSummary()
            return runCatching {
                val o = Json.parseToJsonElement(text) as JsonObject
                fun counts(k: String) = LinkedHashMap<String, Int>().also { m ->
                    (o[k] as? JsonObject)?.forEach { (a, b) -> (b as? JsonPrimitive)?.intOrNull?.let { m[a] = it } }
                }
                PullLogSummary(
                    (o["hourStart"] as JsonPrimitive).longOrNull ?: 0, (o["detailUntil"] as JsonPrimitive).longOrNull ?: 0,
                    (o["net"] as? JsonPrimitive)?.content?.ifEmpty { null },
                    ((o["times"] as? JsonArray)?.mapNotNull { (it as? JsonPrimitive)?.longOrNull } ?: emptyList()).toMutableList(),
                    counts("failures"), counts("hosts"), counts("labels"), (o["pulls"] as? JsonPrimitive)?.intOrNull ?: 0,
                )
            }.getOrDefault(PullLogSummary())
        }
    }
}
