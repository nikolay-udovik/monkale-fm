package io.monkale.fm

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.util.Log
import android.view.ViewGroup
import android.webkit.ConsoleMessage
import android.webkit.ServiceWorkerClient
import android.webkit.ServiceWorkerController
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.widget.FrameLayout
import android.widget.Toast
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat

/** One WebView showing the bundled web app on https://fm.monkale.io. */
class MainActivity : Activity() {
    private lateinit var webView: WebView
    private lateinit var bridge: ShellBridge
    private var fileCallback: ValueCallback<Array<Uri>>? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        WindowCompat.setDecorFitsSystemWindows(window, false)
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)

        val root = FrameLayout(this)
        webView = WebView(this).apply {
            setBackgroundColor(resources.getColor(R.color.window_background, theme))
            layoutParams = FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
        }
        root.addView(webView)
        setContentView(root)
        // Edge-to-edge is forced on newer Android: keep the page clear of the bars, the cutout and the keyboard.
        ViewCompat.setOnApplyWindowInsetsListener(root) { v, insets ->
            val i = insets.getInsets(
                WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime(),
            )
            v.setPadding(i.left, i.top, i.right, i.bottom)
            WindowInsetsCompat.CONSUMED
        }
        WindowCompat.getInsetsController(window, root).apply {
            isAppearanceLightStatusBars = false
            isAppearanceLightNavigationBars = false
        }

        configure(webView.settings)
        val client = ShellWebViewClient(this)
        webView.webViewClient = client
        webView.webChromeClient = chromeClient()
        // The service worker's own fetches go through the same bundle and proxy.
        ServiceWorkerController.getInstance().setServiceWorkerClient(object : ServiceWorkerClient() {
            override fun shouldInterceptRequest(request: WebResourceRequest): WebResourceResponse? = client.intercept(request)
        })

        bridge = ShellBridge(this, webView)
        if (!bridge.install()) Toast.makeText(this, R.string.toast_webview_old, Toast.LENGTH_LONG).show()

        webView.loadUrl(ShellWebViewClient.PAGE)
        openRoomFrom(intent)

        if (Build.VERSION.SDK_INT >= 33) {
            onBackInvokedDispatcher.registerOnBackInvokedCallback(android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT) { back() }
        }
    }

    @SuppressLint("SetJavaScriptEnabled") // the page is our own bundle; every other origin is sent to the browser
    private fun configure(s: WebSettings) {
        s.javaScriptEnabled = true
        s.domStorageEnabled = true
        s.mediaPlaybackRequiresUserGesture = false
        s.mixedContentMode = WebSettings.MIXED_CONTENT_ALWAYS_ALLOW
        s.allowFileAccess = false
        s.allowContentAccess = false
        s.setSupportMultipleWindows(false)
    }

    private fun chromeClient() = object : WebChromeClient() {
        override fun onShowFileChooser(
            view: WebView,
            callback: ValueCallback<Array<Uri>>,
            params: FileChooserParams,
        ): Boolean {
            fileCallback?.onReceiveValue(null)
            fileCallback = callback
            return try {
                @Suppress("DEPRECATION")
                startActivityForResult(params.createIntent(), REQUEST_FILE)
                true
            } catch (e: Exception) {
                fileCallback = null
                false
            }
        }

        override fun onConsoleMessage(m: ConsoleMessage): Boolean {
            Log.d("MonkaleWeb", "${m.messageLevel()} ${m.message()} (${m.sourceId()}:${m.lineNumber()})")
            return true
        }
    }

    @Deprecated("The file chooser uses the plain Activity result API: no androidx.activity dependency")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        if (requestCode == REQUEST_FILE) {
            fileCallback?.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(resultCode, data))
            fileCallback = null
            return
        }
        @Suppress("DEPRECATION")
        super.onActivityResult(requestCode, resultCode, data)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        openRoomFrom(intent)
    }

    /** Opened from a chat notification: the page goes to that Station Room (after it has loaded, when it is starting). */
    private fun openRoomFrom(intent: Intent?) {
        if (intent?.action != ChatNotifier.ACTION_OPEN) return
        val tag = intent.getStringExtra(ChatNotifier.EXTRA_TAG) ?: return
        webView.postDelayed({ bridge.openFromNotification(tag) }, if (webView.progress < 100) 2500L else 0L)
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        bridge.onPermissionResult(requestCode, grantResults.isNotEmpty() && grantResults[0] == android.content.pm.PackageManager.PERMISSION_GRANTED)
    }

    /** Back goes back in the page's history; at the start it sends the app to the background (the radio keeps playing). */
    private fun back() {
        if (webView.canGoBack()) webView.goBack() else moveTaskToBack(true)
    }

    // Android 13+ uses the back-invoked callback registered in onCreate.
    @Suppress("OVERRIDE_DEPRECATION")
    @SuppressLint("GestureBackNavigation")
    override fun onBackPressed() {
        if (Build.VERSION.SDK_INT >= 33) return
        back()
    }

    override fun onResume() {
        super.onResume()
        bridge.onResume()
    }

    override fun onDestroy() {
        // The page owns the audio: when it goes, so does the service.
        Playback.reset(this)
        webView.destroy()
        super.onDestroy()
    }

    companion object {
        private const val REQUEST_FILE = 1
    }
}
