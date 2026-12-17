package io.monkale.fm

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.content.pm.PackageManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.webkit.WebView
import android.widget.Toast
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebMessageCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import org.json.JSONObject
import java.util.concurrent.Executors

/**
 * The page-to-native channel. A document-start script (assets/shell/shim.js) defines `window.monkaleShell` and a
 * `navigator.mediaSession` look-alike; both post JSON strings to the `monkaleNative` listener, which only
 * https://fm.monkale.io can reach. Native-to-page goes through `window.__monkaleAction(name)`.
 */
class ShellBridge(private val activity: Activity, private val webView: WebView) {
    private val updater = Updater(activity)
    private val io = Executors.newSingleThreadExecutor()
    private val main = Handler(Looper.getMainLooper())
    private var pendingSave: Triple<String, String, String>? = null

    /** False when this WebView is too old for the bridge. */
    @SuppressLint("RequiresFeature") // checked just below
    fun install(): Boolean {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT) ||
            !WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)
        ) {
            return false
        }
        val origins = setOf("https://${ShellWebViewClient.HOST}")
        WebViewCompat.addWebMessageListener(webView, LISTENER, origins) { _, message, _, isMainFrame, _ ->
            if (isMainFrame) handle(message.data)
        }
        WebViewCompat.addDocumentStartJavaScript(webView, script(), origins)

        Playback.sink = { action ->
            val quoted = JSONObject.quote(action)
            webView.evaluateJavascript("window.__monkaleAction&&window.__monkaleAction($quoted)", null)
        }
        return true
    }

    private fun script(): String {
        val template = activity.assets.open("shell/shim.js").bufferedReader().use { it.readText() }
        return template
            .replace("__RELEASE__", "r${BuildConfig.VERSION_CODE}")
            .replace("__UPDATE_URL__", BuildConfig.UPDATE_URL)
    }

    private fun handle(data: String?) {
        if (data == null) return
        val m = try {
            JSONObject(data)
        } catch (_: Exception) {
            return
        }
        when (m.optString("t")) {
            "meta" -> {
                Playback.setMeta(m.optString("title"), m.optString("artist"), m.optString("album"))
                Playback.sync(activity)
            }
            "actions" -> {
                val list = m.optJSONArray("list")
                Playback.setActions(buildSet { if (list != null) for (i in 0 until list.length()) add(list.optString(i)) })
                Playback.sync(activity)
            }
            "state" -> Playback.setState(activity, m.optString("s"))
            "snapshot" -> StateStore.updateFromWeb(activity, m.optString("json"))
            "save" -> save(m.optString("name"), m.optString("mime"), m.optString("b64"))
            "update" -> updater.update(m.optString("release"))
        }
    }

    fun onResume() = updater.resume()

    // --- saveFile

    private fun save(name: String, mime: String, b64: String) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q &&
            activity.checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED
        ) {
            pendingSave = Triple(name, mime, b64)
            activity.requestPermissions(arrayOf(Manifest.permission.WRITE_EXTERNAL_STORAGE), REQUEST_STORAGE)
            return
        }
        io.execute {
            try {
                val saved = FileSaver.save(activity, name, mime, FileSaver.decode(b64))
                main.post { Toast.makeText(activity, activity.getString(R.string.toast_saved, saved), Toast.LENGTH_SHORT).show() }
                Log.i(TAG, "saved $saved")
            } catch (e: Exception) {
                Log.w(TAG, "save failed: ${e.message}")
                main.post { Toast.makeText(activity, R.string.toast_save_failed, Toast.LENGTH_LONG).show() }
            }
        }
    }

    fun onPermissionResult(requestCode: Int, granted: Boolean) {
        if (requestCode != REQUEST_STORAGE) return
        val p = pendingSave ?: return
        pendingSave = null
        if (granted) save(p.first, p.second, p.third) else Toast.makeText(activity, R.string.toast_save_failed, Toast.LENGTH_LONG).show()
    }

    companion object {
        const val LISTENER = "monkaleNative"
        const val REQUEST_STORAGE = 2
        private const val TAG = "MonkaleShell"
    }
}
