package io.github.mrarron.royalpebble.alerts

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class SailingWatchTest {
    private val url = "https://www.royalcaribbean.com/checkout/guest-info?sailDate=2027-03-06&shipCode=HM&packageCode=HM07E449" +
        "&selectedCurrencyCode=USD&country=USA&cabinClassType=BALCONY&r0a=2&r0c=1&r0d=BALCONY&r0f=4D"

    private fun sailingWatch(baseline: Double? = 2400.0) = PriceWatch("s1", "Harmony Mar 6 fare", "HM07E449", "4D",
        shipCode = "HM", sailDate = "2027-03-06", baseline = baseline, kind = PriceWatch.KIND_SAILING, url = url)

    private val itemWatch = PriceWatch("w1", "Surf", "pt_internet", "7")

    @Test
    fun parsesABookingLink() {
        val l = CruiseLink.parse("Look at this one: $url.")!!
        assertEquals("HM", l.shipCode)
        assertEquals("2027-03-06", l.sailDate)
        assertEquals("HM07E449", l.packageCode)
        assertEquals("4D", l.category)
        assertEquals("BALCONY", l.roomType)
        assertEquals(2, l.adults)
        assertEquals(1, l.children)
        assertEquals("HM07E449/4D", l.code)
        assertTrue(l.url.endsWith("r0f=4D"))
    }

    @Test
    fun aLinkWithoutCategoryIsNamedAsTheScriptNamesIt() {
        val l = CruiseLink.parse("https://www.royalcaribbean.com/booking?shipCode=hm&sailDate=20270306&packageCode=HM07E449")!!
        assertNull(l.category)
        assertEquals("HM07E449/None", l.code)
        assertEquals("HM", l.shipCode)
        assertEquals("2027-03-06", l.sailDate)
    }

    @Test
    fun rejectsLinksThatAreNotABookingPage() {
        assertNull(CruiseLink.parse("https://www.royalcaribbean.com/cruise-ships/harmony-of-the-seas"))
        assertNull(CruiseLink.parse("https://example.com/x?shipCode=HM&sailDate=2027-03-06&packageCode=P"))
        assertNull(CruiseLink.parse("https://www.royalcaribbean.com/x?shipCode=HM&sailDate=2027-13-40&packageCode=P"))
        assertNull(CruiseLink.parse("https://www.royalcaribbean.com/x?shipCode=HM&sailDate=2027-03-06"))
        // A Cruise Planner product link is not a booking link.
        assertNull(CruiseLink.parse("https://www.royalcaribbean.com/account/cruise-planner/category/pt_internet/product/7?bookingId=1234567"))
    }

    @Test
    fun namesTheFareForAlerts() {
        assertEquals("Harmony of the Seas Mar 6, 2027 Balcony 4D fare", SailingWatches.name("Harmony of the Seas", CruiseLink.parse(url)!!))
        assertEquals("HM Mar 6, 2027 Balcony 4D fare", SailingWatches.name("", CruiseLink.parse(url)!!))
    }

    @Test
    fun sailingWatchesGoToTheScriptsCruisesNotItsWatchList() {
        val all = listOf(itemWatch, sailingWatch())
        assertTrue(PriceWatches.anySailing(all))
        assertFalse(PriceWatches.anySailing(listOf(itemWatch)))
        val script = PriceWatches.scriptJson(all)
        assertTrue(script.contains("pt_internet"))
        assertFalse(script.contains("HM07E449"))
        val cruises = PriceWatches.cruiseJson(all)
        assertTrue(cruises.contains("\"ship\":\"HM\""))
        assertTrue(cruises.contains("\"sailDate\":\"20270306\""))
        assertTrue(cruises.contains("\"code\":\"HM07E449/4D\""))
        assertTrue(cruises.contains("\"price\":2400.0"))
        assertFalse(cruises.contains("pt_internet"))
    }

    @Test
    fun encodeAndDecodeKeepTheKindAndLink() {
        val back = PriceWatches.decode(PriceWatches.encode(listOf(itemWatch, sailingWatch())))
        assertEquals(PriceWatch.KIND_ITEM, back[0].kind)
        assertFalse(back[0].isSailing)
        assertTrue(back[1].isSailing)
        assertEquals(url, back[1].url)
        assertEquals(sailingWatch(), back[1])
    }

    @Test
    fun aCheaperFareRowAlertsAsASailingHit() {
        val row = WatchedRow("", "HM07E449/4D", "Fare", 2199.0, "USD", "priced", "HM", "20270306")
        val other = WatchedRow("", "HM07E449/4D", "Fare", 1000.0, "USD", "priced", "HM", "20270313")
        val u = PriceWatches.apply(listOf(sailingWatch()), listOf(row, other), 1000L)
        assertEquals(2199.0, u.watches[0].lastPrice!!, 0.0)
        assertEquals(1, u.hits.size)
        assertTrue(u.hits[0].sailing)
        assertEquals(8, u.hits[0].percentOff)
    }

    @Test
    fun theFirstFarePriceBecomesTheStartingPrice() {
        val row = WatchedRow("", "HM07E449/4D", "Fare", 2500.0, "USD", "priced", "HM", "20270306")
        val u = PriceWatches.apply(listOf(sailingWatch(baseline = null)), listOf(row), 1000L)
        assertEquals(2500.0, u.watches[0].baseline!!, 0.0)
        assertTrue(u.hits.isEmpty())
    }
}
