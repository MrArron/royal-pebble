package io.github.mrarron.royalpricecheck

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.core.content.FileProvider
import io.github.mrarron.royalpebble.royal.UrlConnectionTransport
import io.github.mrarron.royalpebble.update.UpdateCheck
import io.github.mrarron.royalpricecheck.watch.WatchHost
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File
import java.net.HttpURLConnection
import java.net.URL

/**
 * Settings > About > Watch app: "Install latest watch app". Finds the newest GitHub
 * release, downloads its .pbw into the app's cache and hands it to the Pebble app
 * (ACTION_VIEW on a FileProvider link), which installs it on the watch. If no app
 * takes the file, or the download fails, the release's .pbw link opens in the browser
 * instead. The app installs nothing itself and has no install permission (Play
 * Protect flags apps that do). One anonymous request to api.github.com and one to the
 * release file, only when the button is pressed. Every step writes a "watchapp" line
 * to the test log (Settings > Watch > Share log file).
 */
class WatchAppInstall(private val ctx: Context, private val scope: CoroutineScope) {
    sealed interface State {
        data object Idle : State
        data class Working(val what: String) : State
        data class Done(val message: String) : State
        data class Failed(val reason: String) : State
    }

    var state by mutableStateOf<State>(State.Idle); private set

    private fun log(detail: String) = WatchHost.logApp(ctx, "watchapp", detail)

    fun install() {
        if (state is State.Working) return
        state = State.Working("Looking for the latest release…")
        scope.launch {
            val bundled = WatchHost.jsVersion
            val result = withContext(Dispatchers.IO) { UpdateCheck.latestRelease(UrlConnectionTransport(15_000)) }
            val release = (result as? UpdateCheck.Result.Available)?.release
            if (release == null) {
                val why = (result as? UpdateCheck.Result.Failed)?.reason ?: "no release found"
                log("latest release: failed, $why")
                state = State.Failed(why)
                return@launch
            }
            val url = release.pbwUrl
            if (url == null) {
                log("latest release ${release.version}: no .pbw attached")
                state = State.Failed("Release ${release.version} has no watch app file.")
                return@launch
            }
            log("latest release ${release.version}, ${release.pbwName}, ${release.pbwSize} B (this app bundles $bundled)")
            state = State.Working("Downloading ${release.pbwName}…")
            val file = withContext(Dispatchers.IO) { runCatching { download(url, release.pbwName ?: "royal-pebble.pbw") } }
            file.onFailure { log("download: failed, ${it.javaClass.simpleName}: ${it.message}") }
            val f = file.getOrNull()
            if (f == null) { openInBrowser(url); return@launch }
            log("download: ${f.length()} B saved")
            val uri = FileProvider.getUriForFile(ctx, ctx.packageName + ".logs", f)
            val view = Intent(Intent.ACTION_VIEW)
                .setDataAndType(uri, "application/octet-stream")
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_GRANT_READ_URI_PERMISSION)
            try {
                ctx.startActivity(view)
                log("handed to the Pebble app")
                state = State.Done("Sent ${release.version} to the Pebble app. Confirm the install there.")
            } catch (e: ActivityNotFoundException) {
                log("no app opens .pbw files")
                openInBrowser(url)
            } catch (e: Exception) {
                log("hand-over failed, ${e.javaClass.simpleName}: ${e.message}")
                openInBrowser(url)
            }
        }
    }

    private fun openInBrowser(url: String) {
        runCatching {
            ctx.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        }.onSuccess {
            log("fallback: opened the .pbw link in the browser")
            state = State.Done("Couldn't hand it to the Pebble app directly, so the file is downloading in your browser. Open it when it finishes and choose the Pebble app.")
        }.onFailure {
            log("fallback: failed, ${it.message}")
            state = State.Failed("Couldn't open the download: ${it.message}")
        }
    }

    private fun download(url: String, name: String): File {
        require(url.startsWith("https://")) { "not https" }
        val dir = File(ctx.cacheDir, "logs/pbw").apply { mkdirs(); listFiles()?.forEach { it.delete() } }
        val out = File(dir, name.replace(Regex("[^A-Za-z0-9._-]"), "_"))
        val c = URL(url).openConnection() as HttpURLConnection
        c.connectTimeout = 15_000; c.readTimeout = 30_000; c.instanceFollowRedirects = true
        c.setRequestProperty("User-Agent", "royal-pebble-watch-install")
        try {
            check(c.responseCode == 200) { "HTTP ${c.responseCode}" }
            c.inputStream.use { i -> out.outputStream().use { o -> i.copyTo(o) } }
        } finally { c.disconnect() }
        check(out.length() > 1000) { "file too small" }
        return out
    }
}
