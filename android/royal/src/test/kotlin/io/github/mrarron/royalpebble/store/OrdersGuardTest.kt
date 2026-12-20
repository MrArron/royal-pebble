package io.github.mrarron.royalpebble.store

import io.github.mrarron.royalpebble.royal.Fixtures
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File

class OrdersGuardTest {
    @get:Rule
    val tmp = TemporaryFolder()

    private fun store() = CruiseStore(File(tmp.root, "cruise"), StarReconciler.KEEP)

    /** A login download of one sailing; [orders] is the booking list, [error] sets ordersError. */
    private fun bundle(orders: Int, error: String? = null): JsonObject {
        val base = Json.parseToJsonElement("""{"format":"cruise-watch","v":1,"generated":"2026-11-13T17:00:00Z","ship":{"code":"HM","name":"Harmony of the Seas"},
            "sailDate":"2027-03-06","itinerary":[{"day":1},{"day":2}],"schedule":{"events":[["Trivia",0,0,"2027-03-06","14:00",45,0,0,0,null,null,"P1"]]}}""") as JsonObject
        val rows = (1..orders).map { JsonObject(mapOf("title" to JsonPrimitive("Show $it"), "date" to JsonPrimitive("2027-03-07"), "time" to JsonPrimitive("19:00"))) }
        val mine = LinkedHashMap<String, kotlinx.serialization.json.JsonElement>()
        mine["stateroom"] = JsonPrimitive("1234")
        mine["orders"] = JsonArray(rows)
        if (error != null) mine["ordersError"] = JsonPrimitive(error)
        return JsonObject(base + ("mine" to JsonObject(mine)))
    }

    private fun orders(s: CruiseStore) = ((s.bundle()!!["mine"] as JsonObject)["orders"] as JsonArray).size

    @Test
    fun aFailedBookingRequestKeepsTheLastList() {
        val s = store()
        s.saveDownload(bundle(20), "a")
        val r = s.saveDownload(bundle(0, error = "Royal answered HTTP 503"), "b")
        assertEquals("download failed", r.keptOrders)
        assertEquals(20, orders(s))
    }

    @Test
    fun anEmptyListIsKeptOnceThenBelieved() {
        val s = store()
        s.saveDownload(bundle(20), "a")
        assertEquals("empty reply", s.saveDownload(bundle(0), "b").keptOrders)
        assertEquals(20, orders(s))
        // A second empty answer in a row: the bookings really are gone.
        assertNull(s.saveDownload(bundle(0), "c").keptOrders)
        assertEquals(0, orders(s))
    }

    @Test
    fun aGoodListInBetweenClearsTheMark() {
        val s = store()
        s.saveDownload(bundle(20), "a")
        s.saveDownload(bundle(0), "b")
        s.saveDownload(bundle(18), "c")
        assertEquals(18, orders(s))
        assertEquals("empty reply", s.saveDownload(bundle(0), "d").keptOrders)
        assertEquals(18, orders(s))
    }

    @Test
    fun aNonEmptyNewListAlwaysWins() {
        val s = store()
        s.saveDownload(bundle(20), "a")
        assertNull(s.saveDownload(bundle(7), "b").keptOrders)
        assertEquals(7, orders(s))
    }

    @Test
    fun nothingIsKeptWhenThereWasNoListBefore() {
        val s = store()
        s.saveDownload(bundle(0), "a")
        assertNull(s.saveDownload(bundle(0, error = "x"), "b").keptOrders)
        assertTrue(orders(s) == 0)
    }
}
