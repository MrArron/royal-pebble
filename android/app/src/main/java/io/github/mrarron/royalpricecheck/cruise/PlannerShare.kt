package io.github.mrarron.royalpricecheck.cruise

import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.core.content.FileProvider
import io.github.mrarron.royalpebble.settings.PlannerFile
import java.io.File

/**
 * Share planner / Import planner file (Plan > Share): the planner file goes through Android's share sheet
 * (Quick Share, Bluetooth, messages, e-mail, Files) as a small text file in the app's cache, readable only by the app
 * chosen in the share sheet. The sailing's public data and the plan only; no booking details, name or login.
 */
object PlannerShare {
    /** Writes the planner file and opens the share sheet. Returns the file name and size for the log, or throws. */
    fun share(c: Context, name: String, text: String): Pair<String, Int> {
        val dir = File(c.cacheDir, "planner").apply { mkdirs() }
        dir.listFiles()?.forEach { it.delete() }
        val f = File(dir, name)
        f.writeText(text)
        val uri = FileProvider.getUriForFile(c, c.packageName + ".logs", f)
        val send = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_STREAM, uri)
            .putExtra(Intent.EXTRA_SUBJECT, "Royal Pebble planner")
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        c.startActivity(Intent.createChooser(send, "Share planner").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        return name to f.length().toInt()
    }

    /** Reads a shared or picked file as text (at most [PlannerFile.MAX_BYTES]); null when it can't be read or is too big. */
    fun readUri(c: Context, uri: Uri): String? = runCatching {
        c.contentResolver.openInputStream(uri)?.use { s ->
            val out = java.io.ByteArrayOutputStream()
            val buf = ByteArray(16 * 1024)
            while (true) {
                val n = s.read(buf)
                if (n < 0) break
                out.write(buf, 0, n)
                if (out.size() > PlannerFile.MAX_BYTES) return@use null
            }
            String(out.toByteArray(), Charsets.UTF_8)
        }
    }.getOrNull()
}
