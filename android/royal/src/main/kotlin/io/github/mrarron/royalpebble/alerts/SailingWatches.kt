package io.github.mrarron.royalpebble.alerts

/** Small helpers for watches on a sailing's cruise fare (PriceWatch.KIND_SAILING). */
object SailingWatches {
    private val MONTHS = listOf("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")

    /** "Harmony of the Seas Mar 6, 2027 Balcony 4D fare": short enough for a notification and the watch's alert. */
    fun name(shipName: String, link: CruiseLink): String {
        val p = link.sailDate.split("-")
        val date = if (p.size == 3) "${MONTHS[p[1].toInt() - 1]} ${p[2].toInt()}, ${p[0]}" else link.sailDate
        val room = link.roomType?.lowercase()?.replaceFirstChar { it.uppercase() }
        return listOfNotNull(shipName.ifBlank { link.shipCode }, date, room, link.category, "fare").joinToString(" ")
    }
}
