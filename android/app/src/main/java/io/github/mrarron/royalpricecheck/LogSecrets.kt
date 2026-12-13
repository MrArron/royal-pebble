package io.github.mrarron.royalpricecheck

import android.app.Application
import android.content.Context
import io.github.mrarron.royalpebble.watch.LogRedact
import io.github.mrarron.royalpricecheck.cruise.CruiseHome
import org.json.JSONArray
import org.json.JSONObject

/**
 * What the shared log must not show (LogRedact.Secrets): the Royal login's email, and the guest names,
 * booking ids and stateroom numbers the app holds (the last price check, the kept sailings, the price
 * watches). Read when the log is exported; nothing here is stored or logged.
 */
object LogSecrets {
    fun collect(c: Context): LogRedact.Secrets {
        val emails = HashSet<String>()
        val names = HashSet<String>()
        val numbers = HashSet<String>()
        runCatching { RoyalAccount.current(c)?.email?.let { emails += it } }
        runCatching { RoyalAccount.parseSimple(Prefs.readConfig(c))?.username?.let { emails += it } }
        runCatching {
            val o = JSONObject(Prefs.loadLastResult(c)?.raw ?: "{}")
            o.optJSONArray("bookings").each { b ->
                numbers += listOf(b.optString("reservation_id"), b.optString("stateroom_number"))
                names += b.optString("friendly_name")
                runCatching { JSONArray(b.optString("guests_json", "[]")) }.getOrNull().each { g -> names += g.optString("name") }
            }
            listOf("drops", "watched").forEach { k ->
                o.optJSONArray(k).each { d -> names += d.optString("guest_name"); numbers += d.optString("reservation_id") }
            }
        }
        runCatching {
            val store = CruiseHome.store(c.applicationContext as Application)
            store.sailings().forEach { k ->
                val mine = store.bundleOf(k.sailing.shipCode, k.sailing.sailDate)?.get("mine") as? kotlinx.serialization.json.JsonObject
                (mine?.get("stateroom") as? kotlinx.serialization.json.JsonPrimitive)?.takeIf { it.isString }?.content?.let { numbers += it }
            }
        }
        runCatching { Prefs.priceWatches(c).forEach { numbers += it.reservationId } }
        fun clean(set: Set<String>) = set.map { it.trim() }.filter { it.isNotEmpty() && it != "null" }.toSet()
        return LogRedact.Secrets(clean(emails), clean(names), clean(numbers))
    }

    private fun JSONArray?.each(block: (JSONObject) -> Unit) {
        if (this == null) return
        for (i in 0 until length()) optJSONObject(i)?.let(block)
    }
}
