package io.github.mrarron.royalpebble.settings

import java.text.Normalizer

/**
 * Place names offered while typing a custom event's location (Settings > Events > My entries).
 * Port of `suggest` in src/pkjs/venues.js; the name list is the built-in Harmony table (test/pkjs
 * venues.test.js checks it stays equal to venues.js). The schedule's own venue names are added by
 * the caller, so a name here always matches what directions know.
 */
object PlaceSuggest {
    val BUILT_IN: List<String> = listOf(
        "Main Dining Room 3",
        "Royal Theater",
        "Main Dining Room 4",
        "Izumi",
        "Casino Royale",
        "Studio B",
        "Art Gallery",
        "Laser Tag",
        "Vitality Spa",
        "Royal Promenade",
        "Running Track",
        "Rising Tide Bar",
        "Cafe Promenade",
        "Sorrento's",
        "Pesky Parrot",
        "Boleros",
        "On Air",
        "Boot & Bonnet Pub",
        "NextCruise Office",
        "Port & Shopping Desk",
        "Starbucks",
        "Promenade Shops",
        "Royal Shops",
        "Port Merchants",
        "Regalia Fine Jewelry",
        "Regalia Watches",
        "Solera",
        "Prince & Greene",
        "Pandora",
        "Kids Shop",
        "Main Dining Room 5",
        "Fitness Center",
        "Schooner Bar",
        "Focus Photo Gallery",
        "Shore Excursions",
        "Loyalty Desk",
        "Picture This",
        "Boardwalk",
        "AquaTheater",
        "Playmakers Sports Bar & Arcade",
        "Johnny Rockets",
        "Boardwalk Dog House",
        "Carousel",
        "Luckey Climber",
        "Arcade",
        "Rock Climbing Wall",
        "Central Park",
        "Chops Grille",
        "150 Central Park",
        "Park Cafe",
        "Giovanni's Italian Kitchen",
        "Trellis Bar",
        "Giovanni's Wine Bar",
        "Hublot",
        "Omega",
        "Cartier",
        "Breitling",
        "Messika Boutique",
        "Roberto Coin Boutique",
        "Dazzles",
        "Card Room",
        "Adventure Ocean Theater",
        "Kids' Avenue",
        "Play",
        "Adventure Science",
        "Adventure Art",
        "Nursery",
        "Royal Escape Room",
        "AO Workshop",
        "Arena & Hangouts (Ages 6-12)",
        "Solarium",
        "Pool Deck",
        "The Lime & Coconut",
        "Sports Pool",
        "PADI Shop",
        "Harmony Dunes",
        "Sports Court",
        "Table Tennis Court",
        "El Loco Fresh",
        "Crown Lounge",
        "Video Arcade",
        "Social100 (Ages 13-17)",
        "Chef's Table",
        "FlowRider",
        "Wipe Out Bar",
        "The Ultimate Abyss",
        "Zip Line",
        "Solarium Bar",
        "Coastal Kitchen",
        "Suite Lounge",
        "Suite Sun Deck",
        "The Perfect Storm Waterslides",
        "Perfect Day at CocoCay",
        "Guest Services",
        "Medical Center",
        "Windjammer Marketplace",
        "Main Pool",
        "Beach Pool",
        "Splashaway Bay",
        "Solarium Bistro",
    )

    /** Lookup key: ignores case, accents, punctuation and spaces; "&" = "and" (venues.js norm). */
    fun norm(name: String): String =
        Normalizer.normalize(name.lowercase(), Normalizer.Form.NFD).replace("&", "and").replace(Regex("[^a-z0-9]"), "")

    /** Best matches first: starts the name, starts one of its words, or is inside it. The exact name typed is not offered. */
    fun suggest(names: Collection<String>, typed: String, limit: Int = 6): List<String> {
        val key = norm(typed)
        if (key.isEmpty()) return emptyList()
        val seen = HashSet<String>()
        val ranked = ArrayList<Pair<Int, String>>()
        for (name in names) {
            val n = norm(name)
            if (n.isEmpty() || n == key || !seen.add(n)) continue
            val words = name.lowercase().split(Regex("[^a-z0-9]+"))
            val rank = when {
                n.startsWith(key) -> 0
                words.indices.any { norm(words.drop(it).joinToString(" ")).startsWith(key) } -> 1
                n.contains(key) -> 2
                else -> -1
            }
            if (rank >= 0) ranked += rank to name
        }
        return ranked.sortedWith(compareBy({ it.first }, { it.second.length }, { it.second })).take(limit).map { it.second }
    }
}
