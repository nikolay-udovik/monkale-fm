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
    private val notifier = ChatNotifier(activity)
    private val prefs = activity.getSharedPreferences("shell", Activity.MODE_PRIVATE)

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
            .replace("__NOTIFY_PERMISSION__", notifier.permission(prefs.getBoolean(KEY_ASKED, false)))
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
                Playback.setMeta(m.optString("title"), m.optString("artist"), m.optString("album"), m.optString("art"))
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
            "notify" -> notifier.show(m.optString("tag"), m.optString("title"), m.optString("body"), m.optBoolean("silent"))
            "notifyClose" -> notifier.close(m.optString("tag"))
            "notifyPermission" -> {
                prefs.edit().putBoolean(KEY_ASKED, true).apply()
                if (!notifier.request(activity)) answerPermission()
            }
        }
    }

    /** Tell the page what `Notification.requestPermission()` resolved to. */
    private fun answerPermission() {
        val p = JSONObject.quote(notifier.permission(true))
        webView.evaluateJavascript("window.__monkaleNotifyPermission&&window.__monkaleNotifyPermission($p)", null)
    }

    /** A tap on a chat notification: the page opens that Station Room (shim.js runs the notification's onclick). */
    fun openFromNotification(tag: String) {
        val t = JSONObject.quote(tag)
        webView.evaluateJavascript("window.__monkaleNotifyClick&&window.__monkaleNotifyClick($t)", null)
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
        if (requestCode == ChatNotifier.REQUEST_NOTIFY) return answerPermission()
        if (requestCode != REQUEST_STORAGE) return
        val p = pendingSave ?: return
        pendingSave = null
        if (granted) save(p.first, p.second, p.third) else Toast.makeText(activity, R.string.toast_save_failed, Toast.LENGTH_LONG).show()
    }

    companion object {
        const val LISTENER = "monkaleNative"
        const val REQUEST_STORAGE = 2
        private const val KEY_ASKED = "notify_asked"
        private const val TAG = "MonkaleShell"
    }
}
