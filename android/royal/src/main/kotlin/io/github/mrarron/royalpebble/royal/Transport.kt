package io.github.mrarron.royalpebble.royal

import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL

/** One HTTP request, as the Royal client sends it. */
data class HttpRequest(
    val method: String,
    val url: String,
    val headers: Map<String, String>,
    val body: String? = null,
    /** False shows a redirect (a Wi-Fi sign-in page) instead of following it: the ship Wi-Fi test. */
    val followRedirects: Boolean = true,
) {
    // The sign-in body holds the password: keep it out of logs and crash reports.
    override fun toString(): String = "HttpRequest($method ${url.substringBefore('?')})"
}

data class HttpResponse(
    val status: Int,
    val body: String,
    /** Reply headers, names in lower case. */
    val headers: Map<String, String> = emptyMap(),
)

/**
 * Sends one request. Throws [java.net.SocketTimeoutException] when Royal doesn't
 * answer in time and another [IOException] when it can't be reached. Tests use a
 * fake that answers from the shared fixtures; the app uses [UrlConnectionTransport].
 */
fun interface Transport {
    @Throws(IOException::class)
    fun send(request: HttpRequest): HttpResponse
}

/** Counts the bytes of every reply that comes through [inner], so a slow download can be told from a big one. */
class CountingTransport(private val inner: Transport) : Transport {
    @Volatile var bytes: Long = 0
        private set
    @Volatile var requests: Int = 0
        private set

    override fun send(request: HttpRequest): HttpResponse = inner.send(request).also {
        requests++
        bytes += it.body.toByteArray(Charsets.UTF_8).size
    }

    /** "1,234 KB in 12 requests" for the log. */
    fun text(): String = "${(bytes + 512) / 1024} KB in $requests requests"
}

/** java.net.HttpURLConnection, which Android and plain JVMs both have (no extra library). */
class UrlConnectionTransport(
    private val timeoutMs: Int = RoyalClient.TIMEOUT_MS,
    /** How a connection is opened; the calendar probe passes one bound to a chosen network (Wi-Fi or cellular). */
    private val open: (URL) -> java.net.URLConnection = { it.openConnection() },
) : Transport {
    override fun send(request: HttpRequest): HttpResponse {
        val conn = open(URL(request.url)) as HttpURLConnection
        try {
            conn.requestMethod = request.method
            conn.connectTimeout = timeoutMs
            conn.readTimeout = timeoutMs
            conn.useCaches = false
            conn.instanceFollowRedirects = request.followRedirects
            request.headers.forEach { (k, v) -> conn.setRequestProperty(k, v) }
            val body = request.body
            if (body != null) {
                conn.doOutput = true
                val bytes = body.toByteArray(Charsets.UTF_8)
                conn.setFixedLengthStreamingMode(bytes.size)
                conn.outputStream.use { it.write(bytes) }
            }
            val status = conn.responseCode
            val stream = if (status >= 400) conn.errorStream else conn.inputStream
            val text = stream?.use { it.readBytes().toString(Charsets.UTF_8) } ?: ""
            val headers = conn.headerFields.entries
                .mapNotNull { (k, v) -> if (k == null) null else k.lowercase() to v.joinToString(",") }.toMap()
            return HttpResponse(status, text, headers)
        } finally {
            conn.disconnect()
        }
    }
}
