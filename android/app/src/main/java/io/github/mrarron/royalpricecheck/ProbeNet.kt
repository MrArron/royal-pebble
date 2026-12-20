package io.github.mrarron.royalpricecheck

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import io.github.mrarron.royalpebble.royal.Transport
import io.github.mrarron.royalpebble.royal.UrlConnectionTransport

/** Which network a request goes over, for the calendar probe and the log (names only, nothing about the network itself). */
object ProbeNet {
    private fun cm(c: Context) = c.getSystemService(ConnectivityManager::class.java)

    private fun label(caps: NetworkCapabilities?): String? = when {
        caps == null -> null
        caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) -> "wifi"
        caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) -> "cellular"
        caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET) -> "ethernet"
        else -> "other"
    }

    /** The network the phone uses by default right now: wifi, cellular, ethernet, other or none. */
    fun kind(c: Context): String = runCatching {
        val m = cm(c)
        label(m.getNetworkCapabilities(m.activeNetwork)) ?: "none"
    }.getOrDefault("unknown")

    private fun network(c: Context, want: String): Network? = runCatching {
        val m = cm(c)
        m.allNetworks.firstOrNull { label(m.getNetworkCapabilities(it)) == want && m.getNetworkCapabilities(it)?.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) == true }
    }.getOrNull()

    private fun bound(n: Network) = UrlConnectionTransport(20_000) { url -> n.openConnection(url) }

    /** (label, transport): the default first, then Wi-Fi and cellular when the phone has them and they aren't the default. */
    fun transports(c: Context): List<Pair<String, Transport>> {
        val default = kind(c)
        val list = ArrayList<Pair<String, Transport>>()
        list += "default($default)" to UrlConnectionTransport(20_000)
        listOf("wifi", "cellular").forEach { w ->
            if (w != default) network(c, w)?.let { list += w to bound(it) }
        }
        return list
    }

    /** A transport for a locked-in `net:` choice, or the default one when that network isn't there now. */
    fun transportFor(c: Context, key: String?): Transport {
        val want = key?.removePrefix("net:")?.takeIf { key.startsWith("net:") } ?: return UrlConnectionTransport(20_000)
        return network(c, want)?.let { bound(it) } ?: UrlConnectionTransport(20_000)
    }
}
