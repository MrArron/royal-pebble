package io.github.mrarron.royalpebble.update

import io.github.mrarron.royalpebble.royal.HttpRequest
import io.github.mrarron.royalpebble.royal.Transport
import io.github.mrarron.royalpebble.royal.parseJson
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import java.io.IOException

/** A published Royal Pebble release that carries the Android app's APK. */
data class ReleaseInfo(
    val tag: String,
    /** The tag without its "v": "1.6.31". */
    val version: String,
    val apkName: String,
    val apkUrl: String,
    val apkSize: Long,
    /** Lower-case hex SHA-256 of the APK when GitHub lists one, else null. */
    val sha256: String?,
    /** The release notes' first lines, for the update card. */
    val notes: String,
    /** The watch app (.pbw) asset of the same release, when it has one. */
    val pbwName: String? = null,
    val pbwUrl: String? = null,
    val pbwSize: Long = -1L,
)

/**
 * The in-app update check: finds the newest `v1.x.y` release of MrArron/royal-pebble
 * on GitHub and says whether it is newer than the build running. Plain Kotlin (no
 * Android), so `:royal:test` covers it with a fake [Transport]. Free forever: one
 * anonymous GET to api.github.com that carries no account or cruise data; the app
 * sends it only when the owner asks, or once a day while the app is open if left on.
 * The app never installs anything itself (Play Protect flags apps that do): it only
 * offers the release's APK link, which opens in the browser.
 *
 * "Newer" compares the release tag with the Royal Pebble version bundled in the app
 * (package.json, the number the usage log and Settings > About show), because the
 * APK's own versionName is `0.1.0-<commit>`.
 */
object UpdateCheck {
    const val REPO = "MrArron/royal-pebble"
    const val LATEST_URL = "https://api.github.com/repos/$REPO/releases/latest"

    sealed interface Result {
        /** The newest stable release is this build's version. */
        data class UpToDate(val latest: String) : Result
        /** This build is newer than the newest stable release (a test or pre-release build): nothing to offer. */
        data class NewerBuild(val installed: String, val latest: String) : Result
        data class Available(val release: ReleaseInfo) : Result
        /** [reason] is short and safe to show and to put in the log. */
        data class Failed(val reason: String) : Result
    }

    fun check(transport: Transport, installedVersion: String): Result {
        val response = try {
            transport.send(HttpRequest("GET", LATEST_URL, mapOf(
                "Accept" to "application/vnd.github+json",
                "User-Agent" to "royal-pebble-update-check",
            )))
        } catch (e: IOException) {
            return Result.Failed("can't reach GitHub (${e.javaClass.simpleName})")
        }
        if (response.status == 403 || response.status == 429) return Result.Failed("GitHub is limiting requests, try later (HTTP ${response.status})")
        if (response.status != 200) return Result.Failed("GitHub answered HTTP ${response.status}")
        val release = try { parseRelease(response.body) } catch (e: IllegalArgumentException) {
            return Result.Failed(e.message ?: "unreadable answer")
        }
        return when {
            isNewer(release.version, installedVersion) -> Result.Available(release)
            isNewer(installedVersion, release.version) -> Result.NewerBuild(installedVersion, release.version)
            else -> Result.UpToDate(release.version)
        }
    }

    /** The newest release whether or not it is newer than this build (the watch app button wants the file either way): Available, or Failed with a short reason. */
    fun latestRelease(transport: Transport): Result = check(transport, "0.0")

    /** One release from GitHub's `releases/latest` JSON. Throws [IllegalArgumentException] with a short reason. */
    fun parseRelease(json: String): ReleaseInfo {
        val o = try { parseJson(json) as? JsonObject } catch (e: Exception) { null }
            ?: throw IllegalArgumentException("unreadable answer")
        fun str(e: JsonObject, k: String) = (e[k] as? JsonPrimitive)?.takeIf { it.isString }?.content
        // releases/latest never returns these; refuse them anyway so a test build is never offered.
        if ((o["prerelease"] as? JsonPrimitive)?.content == "true" || (o["draft"] as? JsonPrimitive)?.content == "true")
            throw IllegalArgumentException("the newest release is a pre-release, not a stable one")
        val tag = str(o, "tag_name") ?: throw IllegalArgumentException("no release tag")
        val version = tag.removePrefix("v")
        if (parseVersion(version) == null) throw IllegalArgumentException("release tag $tag isn't a version")
        val asset = (o["assets"] as? JsonArray).orEmpty().mapNotNull { it as? JsonObject }
            .firstOrNull { (str(it, "name") ?: "").let { n -> n.startsWith("royal-pebble-android-") && n.endsWith(".apk") } }
            ?: throw IllegalArgumentException("release $tag has no APK")
        val url = str(asset, "browser_download_url") ?: throw IllegalArgumentException("the APK has no download link")
        require(url.startsWith("https://")) { "the APK link isn't https" }
        val digest = str(asset, "digest")?.removePrefix("sha256:")?.lowercase()?.takeIf { Regex("[0-9a-f]{64}").matches(it) }
        val size = (asset["size"] as? JsonPrimitive)?.content?.toLongOrNull() ?: -1L
        val notes = (str(o, "body") ?: "").lines().map { it.trim() }.filter { it.isNotEmpty() }.take(6).joinToString("\n")
        val pbw = (o["assets"] as? JsonArray).orEmpty().mapNotNull { it as? JsonObject }
            .firstOrNull { (str(it, "name") ?: "").let { n -> n.startsWith("royal-pebble-") && n.endsWith(".pbw") } && str(it, "browser_download_url")?.startsWith("https://") == true }
        return ReleaseInfo(
            tag, version, str(asset, "name")!!, url, size, digest, notes,
            pbw?.let { str(it, "name") }, pbw?.let { str(it, "browser_download_url") },
            (pbw?.get("size") as? JsonPrimitive)?.content?.toLongOrNull() ?: -1L,
        )
    }

    /** "1.6.31" to [1, 6, 31]; null when it isn't dotted numbers (a pre-release suffix is ignored). */
    fun parseVersion(v: String): List<Int>? {
        val parts = v.trim().removePrefix("v").substringBefore('-').split('.')
        if (parts.size < 2 || parts.size > 4) return null
        return parts.map { it.toIntOrNull() ?: return null }
    }

    /** The line Settings > About shows for an equal or newer build; the same words go to the log. */
    fun upToDateText(latest: String) = "Up to date (latest release $latest)."
    fun newerBuildText(installed: String, latest: String) =
        "You have a newer build than the latest release (installed $installed, latest $latest)."

    /** True when [candidate] is a higher version than [installed]; an unknown installed version ("?") never updates. */
    fun isNewer(candidate: String, installed: String): Boolean {
        val c = parseVersion(candidate) ?: return false
        val i = parseVersion(installed) ?: return false
        for (n in 0 until maxOf(c.size, i.size)) {
            val a = c.getOrElse(n) { 0 }
            val b = i.getOrElse(n) { 0 }
            if (a != b) return a > b
        }
        return false
    }

    /** Once-a-day rule for the automatic check: true when [lastMs] is unset or at least [intervalMs] ago. */
    fun due(lastMs: Long, nowMs: Long, intervalMs: Long = 24L * 60 * 60 * 1000): Boolean =
        lastMs <= 0 || nowMs - lastMs >= intervalMs || nowMs < lastMs
}
