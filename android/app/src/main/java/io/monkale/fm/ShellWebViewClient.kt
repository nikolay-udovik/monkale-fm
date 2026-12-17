package io.monkale.fm

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.util.Log
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.webkit.WebViewAssetLoader
import java.io.ByteArrayInputStream

/**
 * Serves the bundled web build on https://fm.monkale.io (the real site is never contacted for that host), proxies
 * every cross-origin GET/HEAD/OPTIONS through [ProxyCore], and opens foreign navigations in the system browser.
 */
class ShellWebViewClient(private val activity: Activity) : WebViewClient() {
    private val assetLoader = WebViewAssetLoader.Builder()
        .setDomain(HOST)
        .addPathHandler("/", WwwPathHandler(activity.applicationContext))
        .build()

    /** The one place both WebView and its service worker ask: bundled page, or proxied request, or load normally. */
    fun intercept(request: WebResourceRequest): WebResourceResponse? {
        val uri = request.url
        var url = uri.toString()
        if (uri.scheme == "https" && uri.host.equals(HOST, ignoreCase = true)) {
            if (uri.path != ProxyCore.PROXY_PATH) return assetLoader.shouldInterceptRequest(uri) ?: notFound()
            // The same-origin way to a stream (no mixed content, no CORS): see ProxyCore.unwrap.
            url = ProxyCore.unwrap(uri.getQueryParameter("u"), HOST) ?: return badRequest()
            if (request.method != "GET" && request.method != "HEAD") return badRequest()
        } else if (!ProxyCore.shouldProxy(url, request.method, HOST)) {
            return null
        }
        val result = ProxyCore.handle(ProxyRequest(url, request.method, request.requestHeaders ?: emptyMap()))
        if (result.error != null) Log.w(TAG, "proxy ${request.method} $url failed: ${result.error}")
        if (BuildConfig.DEBUG) Log.d(TAG, "proxy ${request.method} $url -> ${result.status} ${result.mimeType}")
        return WebResourceResponse(result.mimeType, result.charset, result.status, result.reason, result.headers, result.body)
    }

    override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? = intercept(request)

    override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
        val uri = request.url
        if (uri.scheme == "https" && uri.host.equals(HOST, ignoreCase = true)) return false
        if (uri.scheme == "about" || uri.scheme == "blob" || uri.scheme == "data") return false
        openExternal(activity, uri)
        return true
    }

    override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
        Log.w(TAG, "render process gone (crashed=${detail.didCrash()}): recreating")
        activity.recreate()
        return true
    }

    private fun badRequest() = WebResourceResponse(
        "text/plain", "utf-8", 400, "Bad Request", emptyMap(), ByteArrayInputStream("bad request".toByteArray()),
    )

    private fun notFound() = WebResourceResponse(
        "text/plain", "utf-8", 404, "Not Found", emptyMap(), ByteArrayInputStream("not found".toByteArray()),
    )

    companion object {
        const val HOST = "fm.monkale.io"
        const val PAGE = "https://fm.monkale.io/index.html"
        private const val TAG = "MonkaleShell"

        fun openExternal(context: Context, uri: Uri) {
            try {
                context.startActivity(Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            } catch (e: Exception) {
                Log.w(TAG, "no app for $uri")
            }
        }
    }
}

/** Maps `https://fm.monkale.io/<path>` to `assets/www/<path>`; a directory path serves its index.html. */
private class WwwPathHandler(context: Context) : WebViewAssetLoader.PathHandler {
    private val assets = WebViewAssetLoader.AssetsPathHandler(context)

    override fun handle(path: String): WebResourceResponse? {
        val clean = path.substringBefore('?').substringBefore('#')
        if (clean.split('/').any { it == ".." }) return null
        val file = if (clean.isEmpty() || clean.endsWith("/")) clean + "index.html" else clean
        return assets.handle("www/$file")
    }
}
