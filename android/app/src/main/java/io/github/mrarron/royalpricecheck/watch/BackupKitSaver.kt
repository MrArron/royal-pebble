package io.github.mrarron.royalpricecheck.watch

import android.app.Application
import android.content.ContentValues
import android.content.Context
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.provider.OpenableColumns
import io.github.mrarron.royalpebble.settings.BackupKit
import io.github.mrarron.royalpebble.settings.CruiseSession
import io.github.mrarron.royalpricecheck.cruise.CruiseHome
import java.io.File
import java.io.FilterOutputStream
import java.io.OutputStream
import java.text.DateFormat
import java.util.Date

/**
 * Settings > Watch and logs > Save reinstall kit: the cruise data, your plan, a copy of this app's own
 * APK, the watch app file if one was added, and a plain-English note, in
 * Downloads/Royal Pebble reinstall kit. Works offline; nothing is uploaded. The kit holds the stateroom number.
 */
object BackupKitSaver {
    private fun sp(c: Context) = c.getSharedPreferences("backup_kit", Context.MODE_PRIVATE)

    /** What the last save wrote, or null when none was saved. */
    fun record(c: Context): BackupKit.Record? = BackupKit.Record.decode(sp(c).getString("record", null))

    private fun pbwFile(c: Context) = File(File(c.filesDir, "kit").apply { mkdirs() }, BackupKit.PBW)

    /** "name.pbw (1.6 MB)" for the watch app file added to the kit, or null. */
    fun pbwText(c: Context): String? {
        val f = pbwFile(c)
        if (!f.exists()) return null
        return (sp(c).getString("pbw_name", null) ?: BackupKit.PBW) + " (" + BackupKit.megabytes(f.length()) + ")"
    }

    /** Copies the watch app file the owner picked into the app's own storage. Returns what to tell them. */
    fun addPbw(c: Context, uri: Uri): String {
        val name = runCatching {
            c.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use {
                if (it.moveToFirst()) it.getString(0) else null
            }
        }.getOrNull() ?: "watch app.pbw"
        val tmp = File(pbwFile(c).parentFile, "incoming.tmp")
        try {
            c.contentResolver.openInputStream(uri)!!.use { input -> tmp.outputStream().use { input.copyTo(it) } }
            // A .pbw is a zip file.
            val head = tmp.inputStream().use { s -> ByteArray(2).also { s.read(it) } }
            if (head[0] != 'P'.code.toByte() || head[1] != 'K'.code.toByte()) {
                tmp.delete()
                WatchHost.logApp(c, "backup", "[app] watch app file refused: $name is not a .pbw (zip) file")
                return "That isn't a Royal Pebble watch app file (.pbw)."
            }
            pbwFile(c).delete()
            if (!tmp.renameTo(pbwFile(c))) error("couldn't keep the file")
            sp(c).edit().putString("pbw_name", name).apply()
            WatchHost.logApp(c, "backup", "[app] watch app file added to the kit: ${BackupKit.megabytes(pbwFile(c).length())}")
            return "Added $name. Save the reinstall kit to put it in Downloads."
        } catch (e: Exception) {
            tmp.delete()
            WatchHost.logApp(c, "backup", "FAILED adding the watch app file: ${e.message}")
            return "Couldn't add the file: ${e.message}"
        }
    }

    private class Counting(out: OutputStream) : FilterOutputStream(out) {
        var bytes = 0L
        override fun write(b: Int) { out.write(b); bytes++ }
        override fun write(b: ByteArray, off: Int, len: Int) { out.write(b, off, len); bytes += len }
    }

    /** Writes one file into the kit folder in Downloads (an older copy with the same name is replaced); returns its size. */
    private fun put(c: Context, name: String, mime: String, writer: (OutputStream) -> Unit): Long {
        if (Build.VERSION.SDK_INT >= 29) {
            val path = Environment.DIRECTORY_DOWNLOADS + "/" + BackupKit.FOLDER + "/"
            val r = c.contentResolver
            // The app's own earlier copies, so a second save doesn't leave "(1)" files.
            runCatching {
                r.query(MediaStore.Downloads.EXTERNAL_CONTENT_URI, arrayOf(MediaStore.Downloads._ID),
                    "${MediaStore.Downloads.DISPLAY_NAME}=? AND ${MediaStore.Downloads.RELATIVE_PATH}=?", arrayOf(name, path), null)?.use {
                    while (it.moveToNext()) {
                        r.delete(android.content.ContentUris.withAppendedId(MediaStore.Downloads.EXTERNAL_CONTENT_URI, it.getLong(0)), null, null)
                    }
                }
            }
            val values = ContentValues().apply {
                put(MediaStore.Downloads.DISPLAY_NAME, name)
                put(MediaStore.Downloads.MIME_TYPE, mime)
                put(MediaStore.Downloads.RELATIVE_PATH, path)
            }
            val uri = r.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values) ?: error("Android didn't make $name")
            val out = Counting(r.openOutputStream(uri) ?: error("Android didn't open $name"))
            out.use(writer)
            return out.bytes
        }
        val dir = File(c.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS) ?: c.filesDir, BackupKit.FOLDER).apply { mkdirs() }
        val out = Counting(File(dir, name).outputStream())
        out.use(writer)
        return out.bytes
    }

    /** Saves the kit and returns the line to show. Throws nothing: a failure is logged and returned as text. */
    fun save(c: Context): String {
        val app = c.applicationContext as Application
        return try {
            val session = CruiseSession(CruiseHome.store(app))
            if (session.isDemo) return "Download your cruise first: the kit would only hold the demo."
            val files = ArrayList<Pair<String, Long>>()
            fun text(name: String, mime: String, body: String) {
                val bytes = body.toByteArray(Charsets.UTF_8)
                files += name to put(app, name, mime) { it.write(bytes) }
            }
            text(BackupKit.DATA, "application/json", session.bundle().toString())
            text(BackupKit.PLAN, "text/plain", session.sharePlanText(true))
            files += BackupKit.APK to put(app, BackupKit.APK, "application/vnd.android.package-archive") { out ->
                File(app.applicationInfo.sourceDir).inputStream().use { it.copyTo(out) }
            }
            val pbw = pbwFile(app).takeIf { it.exists() }
            if (pbw != null) files += BackupKit.PBW to put(app, BackupKit.PBW, "application/octet-stream") { out -> pbw.inputStream().use { it.copyTo(out) } }
            val now = System.currentTimeMillis()
            val note = BackupKit.readme(
                appVersion = WatchHost.buildText(),
                madeAt = DateFormat.getDateTimeInstance(DateFormat.MEDIUM, DateFormat.SHORT).format(Date(now)),
                sail = session.shipName() + ", sails " + session.sailDate(),
                files = BackupKit.manifestLines(files) + BackupKit.README,
                pbwAdded = pbw != null,
            )
            text(BackupKit.README, "text/plain", note)
            val record = BackupKit.Record(now, files)
            sp(app).edit().putString("record", record.encode()).apply()
            val where = "Downloads/${BackupKit.FOLDER}"
            WatchHost.logApp(app, "backup", "[app] " + BackupKit.logLine(record, where))
            "Saved ${files.size} files (${BackupKit.megabytes(record.totalBytes)}) to $where. Keep it private: it holds your stateroom number."
        } catch (e: Exception) {
            WatchHost.logApp(app, "backup", "FAILED saving the reinstall kit: ${e.message ?: e.javaClass.simpleName}")
            "Couldn't save the kit: ${e.message ?: e.javaClass.simpleName}"
        }
    }
}
