package io.monkale.fm

import android.app.Activity
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.util.Log
import android.widget.Toast
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.util.concurrent.Executors

/**
 * `monkaleShell.update('r<M>')`: reads the latest Release (GitHub, or `BuildConfig.UPDATE_URL` in debug builds),
 * downloads `MonkaleFM-r<M>.apk` and `SHA256SUMS`, checks the hash, then installs through a PackageInstaller session.
 * Android shows its own confirmation. The new APK has the same package and key, so the app's data stays.
 * Every failure is logged (tag MonkaleUpdate) and shown as a toast; nothing is installed unless the hash matches.
 */
class Updater(private val activity: Activity) {
    private val main = Handler(Looper.getMainLooper())
    private val worker = Executors.newSingleThreadExecutor()

    @Volatile private var busy = false
    private var waitingForPermission: String? = null

    /** Called by the bridge on the main thread. */
    fun update(release: String) {
        if (ReleaseParser.releaseNumber(release) == null) return fail("bad release name")
        if (!activity.packageManager.canRequestPackageInstalls()) {
            // The user grants "install unknown apps" for this app in system settings, then taps update again.
            waitingForPermission = release
            toast(activity.getString(R.string.toast_allow_unknown))
            activity.startActivity(
                Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + activity.packageName)),
            )
            return
        }
        waitingForPermission = null
        if (busy) return
        busy = true
        worker.execute {
            try {
                run(release)
            } catch (e: Exception) {
                fail(e.message ?: e.javaClass.simpleName)
            } finally {
                busy = false
            }
        }
    }

    /** The user came back from the settings page: carry on if they allowed it. */
    fun resume() {
        val release = waitingForPermission ?: return
        if (activity.packageManager.canRequestPackageInstalls()) update(release)
    }

    private fun run(release: String) {
        val source = BuildConfig.UPDATE_URL.ifEmpty { RELEASES_API }
        val info = ReleaseParser.parse(httpText(source))
        if (info.number <= BuildConfig.VERSION_CODE) return fail("already on the newest release (r${BuildConfig.VERSION_CODE})")
        if (info.tag != release) Log.i(TAG, "asked for $release, the latest is ${info.tag}: using the latest")
        requireSecure(info.apkUrl)
        requireSecure(info.sumsUrl)

        toast(activity.getString(R.string.toast_downloading, info.tag))
        Log.i(TAG, "downloading ${info.apkName}")
        val sums = httpText(info.sumsUrl)
        val expected = ReleaseParser.checksumFor(sums, info.apkName) ?: return fail("${ReleaseParser.SUMS_NAME} has no entry for ${info.apkName}")

        val dir = File(activity.cacheDir, "update").apply {
            deleteRecursively()
            mkdirs()
        }
        val apk = File(dir, info.apkName)
        val actual = download(info.apkUrl, apk)
        if (actual != expected) {
            apk.delete()
            return fail("checksum mismatch (refusing to install)")
        }
        Log.i(TAG, "checksum ok: $actual")

        val archive = activity.packageManager.getPackageArchiveInfo(apk.path, 0)
        if (archive == null || archive.packageName != activity.packageName) {
            apk.delete()
            return fail("the file is not a MonkaleFM APK")
        }
        install(apk)
    }

    private fun requireSecure(url: String) {
        // Plain http is allowed only in debug builds (a local test server).
        if (!BuildConfig.DEBUG && !url.startsWith("https://")) throw IOException("refusing a non-https download")
    }

    private fun openGet(url: String): HttpURLConnection {
        val c = URL(url).openConnection() as HttpURLConnection
        c.connectTimeout = 15_000
        c.readTimeout = 30_000
        c.instanceFollowRedirects = true
        c.setRequestProperty("User-Agent", "MonkaleFM/r${BuildConfig.VERSION_CODE}")
        c.setRequestProperty("Accept", "application/vnd.github+json, application/octet-stream, */*")
        val code = c.responseCode
        if (code !in 200..299) {
            c.disconnect()
            throw IOException("HTTP $code from $url")
        }
        return c
    }

    private fun httpText(url: String): String {
        val c = openGet(url)
        try {
            return c.inputStream.use { String(readLimited(it, 2L shl 20).toByteArray(), Charsets.UTF_8) }
        } finally {
            c.disconnect()
        }
    }

    private fun readLimited(input: InputStream, limit: Long): java.io.ByteArrayOutputStream {
        val out = java.io.ByteArrayOutputStream()
        val buf = ByteArray(8192)
        var total = 0L
        while (true) {
            val n = input.read(buf)
            if (n < 0) break
            total += n
            if (total > limit) throw IOException("response too large")
            out.write(buf, 0, n)
        }
        return out
    }

    /** Downloads to `target` and returns the SHA-256 of what was written. */
    private fun download(url: String, target: File): String {
        val md = MessageDigest.getInstance("SHA-256")
        val c = openGet(url)
        try {
            c.inputStream.use { input ->
                target.outputStream().use { out ->
                    val buf = ByteArray(64 * 1024)
                    var total = 0L
                    while (true) {
                        val n = input.read(buf)
                        if (n < 0) break
                        total += n
                        if (total > MAX_APK_BYTES) throw IOException("the download is too large")
                        md.update(buf, 0, n)
                        out.write(buf, 0, n)
                    }
                }
            }
        } finally {
            c.disconnect()
        }
        return md.digest().joinToString("") { "%02x".format(it) }
    }

    private fun install(apk: File) {
        val installer = activity.packageManager.packageInstaller
        for (s in installer.mySessions) {
            try {
                installer.abandonSession(s.sessionId)
            } catch (_: Exception) {
                // already gone
            }
        }
        val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL)
        params.setAppPackageName(activity.packageName)
        params.setSize(apk.length())
        val id = installer.createSession(params)
        installer.openSession(id).use { session ->
            apk.inputStream().use { input ->
                session.openWrite(apk.name, 0, apk.length()).use { out ->
                    input.copyTo(out)
                    session.fsync(out)
                }
            }
            val intent = Intent(activity, InstallResultReceiver::class.java).setAction(InstallResultReceiver.ACTION)
            // Mutable: the system adds the status extras to this intent.
            val pending = PendingIntent.getBroadcast(
                activity, id, intent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE,
            )
            Log.i(TAG, "committing install session $id")
            session.commit(pending.intentSender)
        }
    }

    private fun fail(message: String) {
        Log.w(TAG, "failed: $message")
        toast(activity.getString(R.string.toast_update_failed, message))
    }

    private fun toast(text: String) {
        main.post { Toast.makeText(activity, text, Toast.LENGTH_LONG).show() }
    }

    companion object {
        const val TAG = "MonkaleUpdate"
        const val RELEASES_API = "https://api.github.com/repos/nikolay-udovik/monkale-fm/releases/latest"
        private const val MAX_APK_BYTES = 150L shl 20
    }
}
