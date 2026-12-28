package com.openmusic.app

import io.flutter.embedding.android.FlutterActivity
import android.Manifest
import android.app.AlertDialog
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.graphics.BitmapFactory
import android.media.MediaScannerConnection
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.content.pm.PackageManager
import android.provider.MediaStore
import android.provider.Settings
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

class MainActivity : FlutterActivity() {
    private data class PendingImageSave(
        val bytes: ByteArray,
        val mimeType: String,
        val filename: String,
        val result: MethodChannel.Result,
    )

    private var notificationPermissionRequested = false
    private var waitingForOverlayPermission = false
    private var overlayPromptDialog: AlertDialog? = null
    private var nativeChannel: MethodChannel? = null
    private var pendingOAuthCallbackUrl: String? = null
    private var pendingImageSave: PendingImageSave? = null

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        val channel = MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "com.openmusic.app/native")
        nativeChannel = channel
        NativePlaybackBridge.channel = channel
        channel
            .setMethodCallHandler { call, result ->
                when (call.method) {
                    "vibrate" -> {
                        val vibrator = if (android.os.Build.VERSION.SDK_INT >= 31) {
                            getSystemService(VibratorManager::class.java)?.defaultVibrator
                        } else {
                            @Suppress("DEPRECATION")
                            getSystemService(VIBRATOR_SERVICE) as? Vibrator
                        }
                        if (vibrator != null && vibrator.hasVibrator()) {
                            if (android.os.Build.VERSION.SDK_INT >= 26) {
                                vibrator.vibrate(
                                    VibrationEffect.createOneShot(
                                        24,
                                        VibrationEffect.DEFAULT_AMPLITUDE,
                                    ),
                                )
                            } else {
                                @Suppress("DEPRECATION")
                                vibrator.vibrate(24)
                            }
                        }
                        result.success(mapOf("ok" to true))
                    }
                    "share" -> {
                        val text = call.argument<String>("text")?.take(2000).orEmpty()
                        val launched = runCatching {
                            startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).apply {
                                type = "text/plain"
                                putExtra(Intent.EXTRA_TEXT, text)
                            }, "分享"))
                        }.isSuccess
                        if (launched) result.success(mapOf("ok" to true))
                        else result.error("SHARE_UNAVAILABLE", "当前设备无可用分享应用", null)
                    }
                    "openExternal" -> {
                        val raw = call.argument<String>("url").orEmpty()
                        val uri = runCatching { Uri.parse(raw) }.getOrNull()
                        val scheme = uri?.scheme?.lowercase()
                        if (uri == null || scheme !in setOf("https", "http")) {
                            result.error("INVALID_URL", "仅允许 http/https", null)
                        } else {
                            val launched = runCatching {
                                startActivity(Intent(Intent.ACTION_VIEW, uri))
                            }.isSuccess
                            if (launched) result.success(mapOf("ok" to true))
                            else result.error("OPEN_EXTERNAL_UNAVAILABLE", "当前设备未安装可用浏览器", null)
                        }
                    }
                    "saveImage" -> {
                        handleSaveImageCall(
                            bytes = call.argument<ByteArray>("bytes"),
                            mimeType = call.argument<String>("mimeType"),
                            filename = call.argument<String>("filename"),
                            result = result,
                        )
                    }
                    "consumePendingOAuthCallback" -> {
                        val pending = pendingOAuthCallbackUrl
                        pendingOAuthCallbackUrl = null
                        result.success(pending)
                    }
                    "updatePlaybackNotification" -> {
                        val data = call.arguments<Map<String, Any?>>() ?: emptyMap()
                        requestNotificationPermissionIfNeeded()
                        NativePlaybackService.show(this, data)
                        result.success(mapOf("ok" to true))
                    }
                    "requestNotificationPermission" -> {
                        requestNotificationPermissionIfNeeded()
                        result.success(mapOf("ok" to true))
                    }
                    "clearPlaybackNotification" -> {
                        NativePlaybackService.clear(this)
                        result.success(mapOf("ok" to true))
                    }
                    else -> result.notImplemented()
                }
            }
    }

    override fun onResume() {
        super.onResume()
        consumeOverlayPermissionRequest(intent)
        if (waitingForOverlayPermission && canDrawOverlays()) {
            waitingForOverlayPermission = false
            NativePlaybackService.showLyricsOverlay(this)
        }
        consumeNativePlaybackAction(intent)
        consumeOAuthCallbackIntent(intent)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        consumeOverlayPermissionRequest(intent)
        consumeNativePlaybackAction(intent)
        consumeOAuthCallbackIntent(intent)
    }

    override fun onDestroy() {
        overlayPromptDialog?.dismiss()
        overlayPromptDialog = null
        if (isFinishing) {
            pendingImageSave?.result?.error("SAVE_FAILED", "页面已关闭，保存已取消", null)
            pendingImageSave = null
            nativeChannel = null
            NativePlaybackBridge.channel = null
        }
        super.onDestroy()
    }

    override fun onRequestPermissionsResult(
        requestCode: Int,
        permissions: Array<out String>,
        grantResults: IntArray,
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode != REQUEST_STORAGE_PERMISSION) return
        val pending = pendingImageSave ?: return
        pendingImageSave = null
        val granted = grantResults.isNotEmpty() && grantResults[0] == PackageManager.PERMISSION_GRANTED
        if (!granted) {
            pending.result.error("PERMISSION_DENIED", "未授予存储权限，无法保存到相册", null)
            return
        }
        dispatchImageSaveAsync(pending.bytes, pending.mimeType, pending.filename, pending.result)
    }

    private fun handleSaveImageCall(
        bytes: ByteArray?,
        mimeType: String?,
        filename: String?,
        result: MethodChannel.Result,
    ) {
        if (bytes == null || bytes.isEmpty()) {
            result.error("INVALID_IMAGE", "图片数据为空", null)
            return
        }
        if (bytes.size > MAX_IMAGE_BYTES) {
            result.error("IMAGE_TOO_LARGE", "图片体积超出限制", null)
            return
        }
        val safeMime = mimeType?.trim()?.lowercase(Locale.US).orEmpty()
        if (safeMime !in ALLOWED_IMAGE_MIME_EXT) {
            result.error("INVALID_IMAGE", "不支持的图片格式", null)
            return
        }
        if (!matchesImageMagicBytes(bytes, safeMime)) {
            result.error("INVALID_IMAGE", "图片内容格式无效", null)
            return
        }
        val safeFilename = sanitizeImageFilename(filename, safeMime)
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q &&
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.M &&
            checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED
        ) {
            if (pendingImageSave != null) {
                result.error("SAVE_IN_PROGRESS", "正在等待相册权限确认，请稍后再试", null)
                return
            }
            pendingImageSave = PendingImageSave(bytes, safeMime, safeFilename, result)
            requestPermissions(
                arrayOf(Manifest.permission.WRITE_EXTERNAL_STORAGE),
                REQUEST_STORAGE_PERMISSION,
            )
            return
        }
        dispatchImageSaveAsync(bytes, safeMime, safeFilename, result)
    }

    private fun dispatchImageSaveAsync(
        bytes: ByteArray,
        mimeType: String,
        filename: String,
        result: MethodChannel.Result,
    ) {
        val appContext = applicationContext
        imageSaveExecutor.execute {
            val outcome = runCatching {
                val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
                BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
                if (bounds.outWidth <= 0 || bounds.outHeight <= 0) {
                    throw IllegalArgumentException("INVALID_IMAGE")
                }
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    saveImageViaMediaStore(appContext, bytes, mimeType, filename)
                } else {
                    saveImageLegacyExternal(appContext, bytes, mimeType, filename)
                }
            }
            mainHandler.post {
                outcome.onSuccess { album ->
                    result.success(mapOf("ok" to true, "album" to album))
                }.onFailure { err ->
                    if (err is IllegalArgumentException && err.message == "INVALID_IMAGE") {
                        result.error("INVALID_IMAGE", "图片内容无法解析", null)
                    } else {
                        result.error("SAVE_FAILED", "保存图片到相册失败，请稍后重试", null)
                    }
                }
            }
        }
    }

    private fun saveImageViaMediaStore(
        context: Context,
        bytes: ByteArray,
        mimeType: String,
        filename: String,
    ): String {
        val resolver = context.contentResolver
        val collection = MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
        val nowMs = System.currentTimeMillis()
        val nowSec = nowMs / 1000L

        fun buildValues(displayName: String) = ContentValues().apply {
            put(MediaStore.Images.Media.DISPLAY_NAME, displayName)
            put(MediaStore.Images.Media.MIME_TYPE, mimeType)
            put(MediaStore.Images.Media.RELATIVE_PATH, "${Environment.DIRECTORY_PICTURES}/$ALBUM_DIR_NAME")
            put(MediaStore.Images.Media.DATE_ADDED, nowSec)
            put(MediaStore.Images.Media.DATE_MODIFIED, nowSec)
            put(MediaStore.Images.Media.DATE_TAKEN, nowMs)
            put(MediaStore.Images.Media.IS_PENDING, 1)
        }

        val itemUri = runCatching { resolver.insert(collection, buildValues(filename)) }.getOrNull()
            ?: resolver.insert(collection, buildValues(appendTimestampSuffix(filename)))
            ?: throw IOException("无法创建系统相册记录")

        var committed = false
        try {
            val output = resolver.openOutputStream(itemUri, "w")
                ?: throw IOException("无法写入系统相册文件")
            output.use { stream ->
                stream.write(bytes)
                stream.flush()
            }
            val publishValues = ContentValues().apply {
                put(MediaStore.Images.Media.IS_PENDING, 0)
            }
            resolver.update(itemUri, publishValues, null, null)
            committed = true
        } finally {
            if (!committed) {
                runCatching { resolver.delete(itemUri, null, null) }
            }
        }
        return ALBUM_DIR_NAME
    }

    private fun saveImageLegacyExternal(
        context: Context,
        bytes: ByteArray,
        mimeType: String,
        filename: String,
    ): String {
        @Suppress("DEPRECATION")
        val picturesDir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_PICTURES)
        val targetDir = File(picturesDir, ALBUM_DIR_NAME)
        if (!targetDir.exists() && !targetDir.mkdirs()) {
            throw IOException("无法创建相册目录")
        }
        val outFile = resolveUniqueLegacyFile(targetDir, filename)
        try {
            FileOutputStream(outFile).use { stream ->
                stream.write(bytes)
                stream.flush()
            }
        } catch (err: Throwable) {
            runCatching { outFile.delete() }
            throw err
        }
        val scanLatch = CountDownLatch(1)
        MediaScannerConnection.scanFile(
            context,
            arrayOf(outFile.absolutePath),
            arrayOf(mimeType),
        ) { _, _ ->
            scanLatch.countDown()
        }
        runCatching { scanLatch.await(1500, TimeUnit.MILLISECONDS) }
        return ALBUM_DIR_NAME
    }

    private fun resolveUniqueLegacyFile(dir: File, filename: String): File {
        val candidate = File(dir, filename)
        if (!candidate.exists()) return candidate
        val dotIndex = filename.lastIndexOf('.')
        val stem = if (dotIndex > 0) filename.substring(0, dotIndex) else filename
        val ext = if (dotIndex > 0) filename.substring(dotIndex) else ""
        for (i in 1..99) {
            val next = File(dir, "$stem ($i)$ext")
            if (!next.exists()) return next
        }
        return File(dir, appendTimestampSuffix(filename))
    }

    private fun appendTimestampSuffix(filename: String): String {
        val stamp = SimpleDateFormat("yyyyMMdd-HHmmssSSS", Locale.US).format(Date())
        val dotIndex = filename.lastIndexOf('.')
        return if (dotIndex > 0) {
            "${filename.substring(0, dotIndex)}-$stamp${filename.substring(dotIndex)}"
        } else {
            "$filename-$stamp"
        }
    }

    private fun matchesImageMagicBytes(bytes: ByteArray, mimeType: String): Boolean {
        return when (mimeType) {
            "image/png" -> bytes.size >= 8 &&
                bytes[0] == 0x89.toByte() &&
                bytes[1] == 0x50.toByte() &&
                bytes[2] == 0x4E.toByte() &&
                bytes[3] == 0x47.toByte() &&
                bytes[4] == 0x0D.toByte() &&
                bytes[5] == 0x0A.toByte() &&
                bytes[6] == 0x1A.toByte() &&
                bytes[7] == 0x0A.toByte()
            "image/jpeg" -> bytes.size >= 3 &&
                bytes[0] == 0xFF.toByte() &&
                bytes[1] == 0xD8.toByte() &&
                bytes[2] == 0xFF.toByte()
            "image/webp" -> bytes.size >= 12 &&
                bytes[0] == 0x52.toByte() &&
                bytes[1] == 0x49.toByte() &&
                bytes[2] == 0x46.toByte() &&
                bytes[3] == 0x46.toByte() &&
                bytes[8] == 0x57.toByte() &&
                bytes[9] == 0x45.toByte() &&
                bytes[10] == 0x42.toByte() &&
                bytes[11] == 0x50.toByte()
            else -> false
        }
    }

    private fun sanitizeImageFilename(rawName: String?, mimeType: String): String {
        val ext = ALLOWED_IMAGE_MIME_EXT[mimeType] ?: "png"
        val segments = rawName.orEmpty().trim().split('/', '\\').filter { it.isNotEmpty() }
        var base = segments.lastOrNull().orEmpty()
        base = base
            .replace(Regex("[\\x00-\\x1F\\x7F]"), "")
            .replace(Regex("[<>:\"/\\\\|?*]"), "-")
            .replace(Regex("\\s+"), " ")
            .trim()
        base = base.replace(Regex("\\.(?:png|jpe?g|webp)$", RegexOption.IGNORE_CASE), "")
        base = base.trim('.', ' ')
        if (base.isEmpty() || base == "." || base == "..") {
            base = "OpenMusic-card"
        }
        if (base.length > 72) {
            base = base.take(72).trim().ifEmpty { "OpenMusic-card" }
        }
        return "$base.$ext"
    }

    private fun consumeOAuthCallbackIntent(intent: Intent?) {
        if (intent?.action != Intent.ACTION_VIEW) return
        val uri = intent.data ?: return
        if (!"openmusic".equals(uri.scheme, ignoreCase = true)) return
        if (!"auth".equals(uri.host, ignoreCase = true)) return
        intent.data = null
        if (uri.path != "/callback") return
        val rawUrl = uri.toString()
        pendingOAuthCallbackUrl = rawUrl
        window.decorView.post {
            nativeChannel?.invokeMethod(
                "oauthCallback",
                mapOf("url" to rawUrl),
                object : MethodChannel.Result {
                    override fun success(response: Any?) {
                        val map = response as? Map<*, *>
                        if (map?.get("delivered") == true && pendingOAuthCallbackUrl == rawUrl) {
                            pendingOAuthCallbackUrl = null
                        }
                    }

                    override fun error(errorCode: String, errorMessage: String?, errorDetails: Any?) {}
                    override fun notImplemented() {}
                },
            )
        }
    }

    private fun requestNotificationPermissionIfNeeded() {
        if (android.os.Build.VERSION.SDK_INT < 33) return
        if (checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED) return
        if (notificationPermissionRequested) return
        notificationPermissionRequested = true
        requestPermissions(arrayOf(android.Manifest.permission.POST_NOTIFICATIONS), REQUEST_NOTIFICATION_PERMISSION)
    }

    private fun consumeNativePlaybackAction(intent: Intent?) {
        val action = intent?.getStringExtra(EXTRA_NATIVE_PLAYBACK_ACTION)?.takeIf { it.isNotBlank() } ?: return
        intent.removeExtra(EXTRA_NATIVE_PLAYBACK_ACTION)
        window.decorView.post {
            NativePlaybackBridge.dispatch(action)
        }
    }

    private fun consumeOverlayPermissionRequest(intent: Intent?) {
        if (intent?.getBooleanExtra(EXTRA_REQUEST_OVERLAY_PERMISSION, false) != true) return
        intent.removeExtra(EXTRA_REQUEST_OVERLAY_PERMISSION)
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        if (canDrawOverlays()) {
            NativePlaybackService.showLyricsOverlay(this)
            return
        }
        if (overlayPromptDialog?.isShowing == true) return
        overlayPromptDialog = AlertDialog.Builder(this, android.R.style.Theme_DeviceDefault_Dialog_Alert)
            .setTitle("开启桌面歌词")
            .setMessage("桌面歌词需要系统「悬浮窗」权限，仅用于在屏幕上方显示当前播放歌词，不会读取或遮挡其他应用内容。是否前往系统设置开启？")
            .setNegativeButton("暂不开启") { dialog, _ ->
                waitingForOverlayPermission = false
                dialog.dismiss()
            }
            .setPositiveButton("前往开启") { dialog, _ ->
                dialog.dismiss()
                waitingForOverlayPermission = true
                val uri = Uri.parse("package:$packageName")
                runCatching {
                    startActivity(Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, uri))
                }.onFailure {
                    waitingForOverlayPermission = false
                }
            }
            .setOnDismissListener {
                overlayPromptDialog = null
            }
            .show()
    }

    private fun canDrawOverlays(): Boolean {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && Settings.canDrawOverlays(this)
    }

    companion object {
        const val EXTRA_NATIVE_PLAYBACK_ACTION = "com.openmusic.app.EXTRA_NATIVE_PLAYBACK_ACTION"
        const val EXTRA_REQUEST_OVERLAY_PERMISSION = "com.openmusic.app.EXTRA_REQUEST_OVERLAY_PERMISSION"
        private const val REQUEST_NOTIFICATION_PERMISSION = 1101
        private const val REQUEST_STORAGE_PERMISSION = 1102
        private const val MAX_IMAGE_BYTES = 12 * 1024 * 1024
        private const val ALBUM_DIR_NAME = "OpenMusic"
        private val ALLOWED_IMAGE_MIME_EXT = mapOf(
            "image/png" to "png",
            "image/jpeg" to "jpg",
            "image/webp" to "webp",
        )
        private val mainHandler = Handler(Looper.getMainLooper())
        private val imageSaveExecutor = Executors.newSingleThreadExecutor()
    }
}
