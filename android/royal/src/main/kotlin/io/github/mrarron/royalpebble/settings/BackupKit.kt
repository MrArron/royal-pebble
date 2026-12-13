package io.github.mrarron.royalpebble.settings

/**
 * The reinstall kit (Settings > Watch and logs > Save reinstall kit): the files
 * that bring Royal Pebble back with no internet, saved in Downloads. Names, the
 * READ-ME-FIRST note and the saved-record's text live here; the app side writes
 * the files. The kit holds the stateroom number: private, never uploaded.
 */
object BackupKit {
    const val FOLDER = "Royal Pebble reinstall kit"
    const val DATA = "royal-pebble-cruise-data.json"
    const val PLAN = "royal-pebble-my-plan.txt"
    const val APK = "royal-pebble-app.apk"
    const val PBW = "royal-pebble-watch-app.pbw"
    const val README = "READ-ME-FIRST.txt"

    /** What was saved and when: [files] is name to size in bytes. */
    data class Record(val atMs: Long, val files: List<Pair<String, Long>>) {
        val totalBytes: Long get() = files.sumOf { it.second }

        fun encode(): String = atMs.toString() + "\n" + files.joinToString("\n") { "${it.first}|${it.second}" }

        companion object {
            fun decode(s: String?): Record? {
                val lines = s?.lines()?.filter { it.isNotBlank() } ?: return null
                val at = lines.firstOrNull()?.toLongOrNull() ?: return null
                val files = lines.drop(1).mapNotNull { l ->
                    val p = l.split("|")
                    if (p.size == 2) p[0] to (p[1].toLongOrNull() ?: return@mapNotNull null) else null
                }
                return if (files.isEmpty()) null else Record(at, files)
            }
        }
    }

    fun megabytes(bytes: Long): String = "%.1f MB".format(java.util.Locale.US, bytes / 1048576.0)

    /** "royal-pebble-cruise-data.json (12 KB)" per file, for the screen and the test log. */
    fun manifestLines(files: List<Pair<String, Long>>): List<String> = files.map { (n, b) ->
        n + " (" + (if (b >= 1048576) megabytes(b) else "${maxOf(1, (b + 1023) / 1024)} KB") + ")"
    }

    /** "saved reinstall kit: 4 files, 41.2 MB to Downloads/Royal Pebble reinstall kit". */
    fun logLine(r: Record, where: String): String =
        "saved reinstall kit: ${r.files.size} files, ${megabytes(r.totalBytes)} to $where"

    /** The plain-English note in the kit; [pbwAdded] when the owner added a watch app file. */
    fun readme(appVersion: String, madeAt: String, sail: String, files: List<String>, pbwAdded: Boolean): String = buildString {
        appendLine("ROYAL PEBBLE REINSTALL KIT")
        appendLine("Made $madeAt by Royal Pebble $appVersion on this phone. Cruise: $sail.")
        appendLine()
        appendLine("KEEP THIS FOLDER PRIVATE. The cruise data and the plan file hold your stateroom number")
        appendLine("and your own stars and entries. Nothing here was sent anywhere; it never leaves the phone")
        appendLine("unless you copy it yourself.")
        appendLine()
        appendLine("What is in this folder:")
        for (f in files) appendLine("  - $f")
        appendLine()
        appendLine("If the Royal Pebble app on the phone is gone (no internet needed):")
        appendLine("  1. Open the Files or Downloads app and tap $APK in this folder. Android asks to allow")
        appendLine("     installing from Files once; allow it. Royal Pebble does not ask for any install permission itself.")
        appendLine("  2. Open Royal Pebble > Trip > Backup: paste cruise data. Open $DATA in any text viewer,")
        appendLine("     copy all of it, paste it there and tap Use this data. Or, in Share my plan > Import plan,")
        appendLine("     paste the whole text of $PLAN to bring back your stars and entries.")
        appendLine()
        appendLine("If the watch app is gone:")
        if (pbwAdded) {
            appendLine("  - Tap $PBW in this folder, and choose the Pebble app to open it. The watch installs it.")
        } else {
            appendLine("  - This kit has no watch app file. When you have internet, download royal-pebble-*.pbw from the")
            appendLine("    latest release at github.com/MrArron/royal-pebble/releases and open it in the Pebble app.")
            appendLine("    Next time, add that file under Settings > Watch and logs > Add the watch app file, then")
            appendLine("    save the kit again, so it is here with no internet.")
        }
        appendLine("  - Then open Royal Pebble on the watch with the phone nearby; it fills in from the phone.")
        appendLine()
        appendLine("Time zone: on board, turn off automatic time and time zone on the phone and set it to ship time.")
    }
}
