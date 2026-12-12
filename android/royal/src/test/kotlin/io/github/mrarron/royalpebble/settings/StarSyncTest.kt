package io.github.mrarron.royalpebble.settings

import io.github.mrarron.royalpebble.royal.PlannedItem
import io.github.mrarron.royalpebble.royal.parseJson
import io.github.mrarron.royalpebble.store.CruiseStore
import kotlinx.serialization.json.JsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

/** Two-way stars, with a made-up sailing and a pretend Royal calendar. */
class StarSyncTest {
    @get:Rule val folder = TemporaryFolder()

    private val quiz = "Made-Up Quiz|2099-01-02|10:00|Test Lounge"
    private val raffle = "Pretend Raffle: Day 1|2099-01-02|15:00|Sample Deck"
    private val show = "Invented Show|2099-01-03|19:00|Test Theater"
    private val trip = "Imaginary Boat Trip|2099-01-04|09:00|Sample Deck"

    private fun store(): CruiseStore {
        val store = CruiseStore(folder.newFolder())
        store.write(CruiseStore.BUNDLE, parseJson("""{"ship":{"code":"ZZ","name":"Test"},"sailDate":"2099-01-01",
            "schedule":{"published":true,"fields":["title","date","time","venue","cat"],
            "venues":["Test Lounge","Sample Deck","Test Theater"],"cats":[["Fun",""],["Shore excursions",""]],
            "events":[["Made-Up Quiz","2099-01-02","10:00",0,0],
              ["Pretend Raffle: Day 1","2099-01-02","15:00",1,0],
              ["Invented Show","2099-01-03","19:00",2,0],
              ["Imaginary Boat Trip","2099-01-04","09:00",1,1]]}}""") as JsonObject)
        return store
    }

    private class FakeRoyal : CalendarWriter {
        val added = ArrayList<String>()
        val removed = ArrayList<String>()
        var failAddAt = -1
        override fun add(event: Event): CalendarWriter.Added {
            if (added.size == failAddAt) return CalendarWriter.Added(null, "HTTP 500")
            added += event.title
            return CalendarWriter.Added("id-${added.size}", null)
        }
        override fun remove(id: String): String? { removed += id; return null }
    }

    private fun item(title: String, date: String, time: String) = PlannedItem(title, date, time, "")
    private val quizItem = item("Made-Up Quiz", "2099-01-02", "10:00")
    private val bookedTable = item("Dinner For Two", "2099-01-02", "18:00")

    @Test
    fun planAddsStarsMissingFromRoyalAndStarsWhatIsOnlyOnRoyal() {
        val store = store()
        store.applyStarChanges(mapOf(show to true, trip to true), nowMs = 100)
        val plan = StarSync.plan(store, listOf(item("Pretend Raffle: Day 1", "2099-01-02", "15:00"), bookedTable), emptyMap())
        assertEquals(setOf(raffle), plan.toStar)
        assertEquals(listOf(show), plan.toAdd.map { it.key })
        assertEquals(1, plan.skipped) // the boat trip is left to the booking
        assertTrue(plan.toRemove.isEmpty())
    }

    @Test
    fun aHollowReadPlansNoWrites() {
        val store = store()
        store.applyStarChanges(mapOf(show to true), nowMs = 100)
        val plan = StarSync.plan(store, emptyList(), mapOf(quiz to "id-9"))
        assertEquals(0, plan.writes)
    }

    @Test
    fun dryRunSendsNothingAndChangesNothing() {
        val store = store()
        store.applyStarChanges(mapOf(show to true), nowMs = 100)
        val royal = FakeRoyal()
        val out = StarSyncRun.run(store, listOf(quizItem), royal, dryRun = true)
        assertTrue(royal.added.isEmpty())
        assertEquals(setOf(show), store.stars().filterValues { it }.keys)
        assertTrue(out.plan.contains("1 to add to Royal"))
    }

    @Test
    fun firstSyncPullsThenPushesAndASecondRunSettles() {
        val store = store()
        store.applyStarChanges(mapOf(show to true), nowMs = 100)
        val royal = FakeRoyal()
        val out = StarSyncRun.run(store, listOf(quizItem), royal, dryRun = false, nowMs = 200)
        assertTrue(out.done)
        assertEquals(1, out.added)
        assertEquals(listOf("Invented Show"), royal.added)
        assertEquals(setOf(show, quiz), store.stars().filterValues { it }.keys)
        assertEquals(mapOf(show to "id-1"), StarSync.ledger(store))
        // Royal now lists the show too.
        val again = StarSyncRun.run(store, listOf(quizItem, item("Invented Show", "2099-01-03", "19:00")), royal, dryRun = false, nowMs = 300)
        assertEquals(0, again.added)
        assertEquals(1, royal.added.size)
        assertTrue(StarSync.plan(store, listOf(quizItem, item("Invented Show", "2099-01-03", "19:00")), StarSync.ledger(store)).settled)
    }

    @Test
    fun onlyWhatTheAppAddedIsTakenOffAndOnlyWhenUnstarred() {
        val store = store()
        store.applyStarChanges(mapOf(show to true), nowMs = 100)
        val royal = FakeRoyal()
        val showItem = item("Invented Show", "2099-01-03", "19:00")
        StarSyncRun.run(store, listOf(quizItem), royal, dryRun = false, nowMs = 200)
        // Unstar the quiz (a Royal entry, not ours) and the show (ours).
        store.applyStarChanges(mapOf(quiz to false, show to false), nowMs = 400)
        val out = StarSyncRun.run(store, listOf(quizItem, showItem), royal, dryRun = false, nowMs = 500)
        assertEquals(1, out.removed)
        assertEquals(listOf("id-1"), royal.removed)
        assertTrue(StarSync.ledger(store).isEmpty())
        assertFalse(store.stars().getOrDefault(quiz, false))
    }

    @Test
    fun aFailureStopsTheRunAndKeepsWhatWasDone() {
        val store = store()
        store.applyStarChanges(mapOf(show to true, raffle to true), nowMs = 100)
        val royal = FakeRoyal().also { it.failAddAt = 1 }
        val out = StarSyncRun.run(store, listOf(quizItem), royal, dryRun = false, nowMs = 200)
        assertFalse(out.done)
        assertEquals(1, out.added)
        assertEquals(1, StarSync.ledger(store).size)
        assertTrue(out.logText().contains("stopped: add failed (HTTP 500)"))
        assertTrue(store.stars().getOrDefault(show, false) && store.stars().getOrDefault(raffle, false))
    }
}
