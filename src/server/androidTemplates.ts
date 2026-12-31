import { generateRelayNasIconPng } from './desktopIcon';
import { normalizeDesktopServerUrl } from './desktopTemplates';

export const ANDROID_APP_VERSION = '2.5.9';
export const ANDROID_PACKAGE_ID = 'com.relaynas.app';

export interface AndroidBundleFile {
  path: string;
  content: string;
  executable?: boolean;
  isBinary?: boolean;
}

export interface AndroidArchiveEntry {
  path: string;
  data: Buffer;
  executable?: boolean;
}

/**
 * Converts a semantic version string (e.g. "2.5.4") to a monotonically increasing
 * Android integer versionCode (e.g. 20504).
 */
export function semverToAndroidVersionCode(version: string): number {
  const cleaned = version.trim().replace(/^v/i, '');
  const match = cleaned.match(/^(\d+)\.(\d+)\.(\d+)/);
  if (!match) return 1;
  const major = Number.parseInt(match[1], 10);
  const minor = Number.parseInt(match[2], 10);
  const patch = Number.parseInt(match[3], 10);
  return Math.max(1, major * 10_000 + minor * 100 + patch);
}

export const ANDROID_VERSION_CODE = semverToAndroidVersionCode(ANDROID_APP_VERSION);

export function getAndroidZipFilename(): string {
  return 'RelayNAS-Android-Project.zip';
}

function escapeKotlinString(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\$/g, '\\$');
}

function buildRootGradleKts(): string {
  return `plugins {
    id("com.android.application") version "8.5.2" apply false
    id("org.jetbrains.kotlin.android") version "1.9.24" apply false
}
`;
}

function buildSettingsGradleKts(): string {
  return `pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}
dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
    }
}
rootProject.name = "RelayNAS-Android"
include(":app")
`;
}

function buildGradleProperties(): string {
  return `org.gradle.jvmargs=-Xmx2048m -Dfile.encoding=UTF-8
android.useAndroidX=true
kotlin.code.style=official
android.nonTransitiveRClass=true
`;
}

function buildAppGradleKts(): string {
  return `plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

val releaseStorePath = System.getenv("RELAYNAS_KEYSTORE_PATH")?.trim().orEmpty()
val releaseStorePassword = System.getenv("RELAYNAS_KEYSTORE_PASSWORD")?.trim().orEmpty()
val releaseKeyAlias = System.getenv("RELAYNAS_KEY_ALIAS")?.trim().orEmpty()
val releaseKeyPassword = System.getenv("RELAYNAS_KEY_PASSWORD")?.trim().orEmpty()
val hasReleaseSigning =
    releaseStorePath.isNotEmpty() &&
        file(releaseStorePath).exists() &&
        releaseStorePassword.isNotEmpty() &&
        releaseKeyAlias.isNotEmpty() &&
        releaseKeyPassword.isNotEmpty()

android {
    namespace = "${ANDROID_PACKAGE_ID}"
    compileSdk = 34

    defaultConfig {
        applicationId = "${ANDROID_PACKAGE_ID}"
        minSdk = 26
        targetSdk = 34
        versionCode = ${ANDROID_VERSION_CODE}
        versionName = "${ANDROID_APP_VERSION}"
    }

    signingConfigs {
        if (hasReleaseSigning) {
            create("release") {
                storeFile = file(releaseStorePath)
                storePassword = releaseStorePassword
                keyAlias = releaseKeyAlias
                keyPassword = releaseKeyPassword
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            isShrinkResources = false
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
            signingConfig = if (hasReleaseSigning) {
                signingConfigs.getByName("release")
            } else {
                signingConfigs.getByName("debug")
            }
        }
        debug {
            applicationIdSuffix = ".debug"
            versionNameSuffix = "-debug"
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.activity:activity-ktx:1.9.1")
    implementation("androidx.webkit:webkit:1.11.0")
}
`;
}

function buildProguardRules(): string {
  return `-keepclassmembers class ${ANDROID_PACKAGE_ID}.MainActivity$RelayNasAndroidBridge {
    @android.webkit.JavascriptInterface <methods>;
}
`;
}

function buildAndroidManifestXml(): string {
  return `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">

    <uses-permission android:name="android.permission.INTERNET" />
    <uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />
    <uses-permission android:name="android.permission.RECORD_AUDIO" />
    <uses-permission android:name="android.permission.MODIFY_AUDIO_SETTINGS" />
    <uses-permission android:name="android.permission.CAMERA" />
    <uses-permission android:name="android.permission.POST_NOTIFICATIONS" />
    <uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES" />

    <uses-feature android:name="android.hardware.microphone" android:required="false" />
    <uses-feature android:name="android.hardware.camera" android:required="false" />

    <application
        android:allowBackup="true"
        android:icon="@mipmap/ic_launcher"
        android:roundIcon="@mipmap/ic_launcher"
        android:label="@string/app_name"
        android:networkSecurityConfig="@xml/network_security_config"
        android:supportsRtl="true"
        android:theme="@style/Theme.RelayNAS"
        android:usesCleartextTraffic="true"
        android:hardwareAccelerated="true">

        <activity
            android:name=".MainActivity"
            android:exported="true"
            android:launchMode="singleTop"
            android:windowSoftInputMode="adjustResize"
            android:configChanges="orientation|screenSize|screenLayout|keyboardHidden|smallestScreenSize|uiMode">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity>

        <provider
            android:name="androidx.core.content.FileProvider"
            android:authorities="\${applicationId}.fileprovider"
            android:exported="false"
            android:grantUriPermissions="true">
            <meta-data
                android:name="android.support.FILE_PROVIDER_PATHS"
                android:resource="@xml/file_paths" />
        </provider>
    </application>
</manifest>
`;
}

function buildNetworkSecurityConfigXml(): string {
  return `<?xml version="1.0" encoding="utf-8"?>
<network-security-config>
    <!-- Allow cleartext HTTP for local TrueNAS LAN deployments while using system CAs for HTTPS tunnels -->
    <base-config cleartextTrafficPermitted="true">
        <trust-anchors>
            <certificates src="system" />
        </trust-anchors>
    </base-config>
</network-security-config>
`;
}

function buildFilePathsXml(): string {
  return `<?xml version="1.0" encoding="utf-8"?>
<paths>
    <cache-path name="updates" path="updates/" />
</paths>
`;
}

function buildStringsXml(): string {
  return `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <string name="app_name">RelayNAS</string>
</resources>
`;
}

function buildColorsXml(): string {
  return `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="rn_bg_main">#0E1116</color>
    <color name="rn_bg_surface">#141922</color>
    <color name="rn_accent">#0095D5</color>
    <color name="rn_text_primary">#E6EDF3</color>
</resources>
`;
}

function buildThemesXml(): string {
  return `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <style name="Theme.RelayNAS" parent="android:Theme.DeviceDefault.NoActionBar">
        <item name="android:windowBackground">@color/rn_bg_main</item>
        <item name="android:statusBarColor">@color/rn_bg_main</item>
        <item name="android:navigationBarColor">@color/rn_bg_main</item>
    </style>
</resources>
`;
}

function buildMainActivityKt(defaultServerUrl: string): string {
  const escapedUrl = escapeKotlinString(defaultServerUrl);
  return `package ${ANDROID_PACKAGE_ID}

import android.Manifest
import android.annotation.SuppressLint
import android.app.AlertDialog
import android.app.DownloadManager
import android.content.ClipData
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.provider.Settings
import android.text.InputType
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import android.webkit.URLUtil
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.util.concurrent.Executors

class MainActivity : ComponentActivity() {

    companion object {
        private const val PREFS_NAME = "relaynas_android_prefs"
        private const val KEY_SERVER_URL = "server_url"
        private const val KEY_CONFIGURED = "configured"
        private const val DEFAULT_SERVER_URL = "${escapedUrl}"
        private const val APP_VERSION = "${ANDROID_APP_VERSION}"
        private const val APP_VERSION_CODE = ${ANDROID_VERSION_CODE}
    }

    private lateinit var rootLayout: FrameLayout
    private lateinit var webView: WebView
    private lateinit var setupContainer: LinearLayout
    private lateinit var errorContainer: LinearLayout
    private lateinit var errorMessageText: TextView

    private var filePathCallback: ValueCallback<Array<Uri>>? = null
    private var pendingWebPermissionRequest: PermissionRequest? = null
    private var pendingInstallApkFile: File? = null
    private var lastBackPressMs: Long = 0L
    @Volatile private var lastUpdateExpectedSha: String? = null
    @Volatile private var lastUpdateDirectGithubUrl: String? = null
    @Volatile private var lastUpdateVersion: String? = null
    @Volatile private var lastUpdateReleaseUrl: String? = null
    @Volatile private var lastUpdateEventJson: String? = null
    @Volatile private var hasCheckedUpdatesForCurrentLoad: Boolean = false
    private val ioExecutor = Executors.newSingleThreadExecutor()

    private val unknownSourcesLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) {
        val apkFile = pendingInstallApkFile
        pendingInstallApkFile = null
        if (apkFile == null || !apkFile.exists()) return@registerForActivityResult
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O || packageManager.canRequestPackageInstalls()) {
            triggerApkInstall(apkFile)
        } else {
            emitUpdateStatus(
                state = "available",
                message = "Allow installing apps from RelayNAS in Android Settings, then tap Download & Install APK again.",
                version = lastUpdateVersion,
                releaseUrl = lastUpdateReleaseUrl
            )
        }
    }

    private val fileChooserLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        val callback = filePathCallback
        filePathCallback = null
        if (callback == null) return@registerForActivityResult

        val uris = mutableListOf<Uri>()
        if (result.resultCode == RESULT_OK && result.data != null) {
            val clipData = result.data?.clipData
            if (clipData != null) {
                for (i in 0 until clipData.itemCount) {
                    clipData.getItemAt(i)?.uri?.let { uris.add(it) }
                }
            } else {
                result.data?.data?.let { uris.add(it) }
            }
        }
        callback.onReceiveValue(if (uris.isNotEmpty()) uris.toTypedArray() else null)
    }

    private val runtimePermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { grants ->
        val pending = pendingWebPermissionRequest
        pendingWebPermissionRequest = null
        if (pending != null) {
            val grantedResources = mutableListOf<String>()
            for (resource in pending.resources) {
                when (resource) {
                    PermissionRequest.RESOURCE_AUDIO_CAPTURE -> {
                        if (grants[Manifest.permission.RECORD_AUDIO] == true ||
                            hasPermission(Manifest.permission.RECORD_AUDIO)
                        ) {
                            grantedResources.add(resource)
                        }
                    }
                    PermissionRequest.RESOURCE_VIDEO_CAPTURE -> {
                        if (grants[Manifest.permission.CAMERA] == true ||
                            hasPermission(Manifest.permission.CAMERA)
                        ) {
                            grantedResources.add(resource)
                        }
                    }
                    else -> grantedResources.add(resource)
                }
            }
            if (grantedResources.isNotEmpty()) {
                pending.grant(grantedResources.toTypedArray())
            } else {
                pending.deny()
            }
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        window.statusBarColor = Color.parseColor("#0E1116")
        window.navigationBarColor = Color.parseColor("#0E1116")

        rootLayout = FrameLayout(this).apply {
            setBackgroundColor(Color.parseColor("#0E1116"))
            layoutParams = FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
        }

        webView = createConfiguredWebView()
        setupContainer = createServerSetupView()
        errorContainer = createConnectionErrorView()

        rootLayout.addView(webView)
        rootLayout.addView(setupContainer)
        rootLayout.addView(errorContainer)
        setContentView(rootLayout)

        setupBackNavigation()

        val prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val savedUrl = prefs.getString(KEY_SERVER_URL, null)
        val isConfigured = prefs.getBoolean(KEY_CONFIGURED, false)

        if (isConfigured && !savedUrl.isNullOrBlank()) {
            loadRelayNasUrl(savedUrl)
        } else {
            showSetupScreen(savedUrl ?: DEFAULT_SERVER_URL)
        }
    }

    override fun onDestroy() {
        ioExecutor.shutdownNow()
        webView.destroy()
        super.onDestroy()
    }

    private fun setupBackNavigation() {
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (setupContainer.visibility == View.VISIBLE) {
                    val prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                    if (prefs.getBoolean(KEY_CONFIGURED, false)) {
                        setupContainer.visibility = View.GONE
                        webView.visibility = View.VISIBLE
                        return
                    }
                    finish()
                    return
                }
                if (webView.canGoBack()) {
                    webView.goBack()
                    return
                }
                val now = System.currentTimeMillis()
                if (now - lastBackPressMs < 2000L) {
                    finish()
                } else {
                    lastBackPressMs = now
                    Toast.makeText(this@MainActivity, "Press back again to exit RelayNAS", Toast.LENGTH_SHORT).show()
                }
            }
        })
    }

    private fun hasPermission(permission: String): Boolean {
        return ContextCompat.checkSelfPermission(this, permission) == PackageManager.PERMISSION_GRANTED
    }

    private fun normalizeServerUrl(raw: String): String? {
        val trimmed = raw.trim().trimEnd('/')
        if (trimmed.isEmpty()) return null
        val withScheme = if (trimmed.startsWith("http://", ignoreCase = true) ||
            trimmed.startsWith("https://", ignoreCase = true)
        ) {
            trimmed
        } else {
            "https://$trimmed"
        }
        return try {
            val parsed = Uri.parse(withScheme)
            val scheme = parsed.scheme?.lowercase()
            if ((scheme == "http" || scheme == "https") && !parsed.host.isNullOrBlank()) {
                withScheme
            } else {
                null
            }
        } catch (_: Exception) {
            null
        }
    }

    private fun getActiveServerUrl(): String {
        val prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        return prefs.getString(KEY_SERVER_URL, DEFAULT_SERVER_URL) ?: DEFAULT_SERVER_URL
    }

    private fun saveServerUrl(url: String) {
        getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .putString(KEY_SERVER_URL, url)
            .putBoolean(KEY_CONFIGURED, true)
            .apply()
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun createConfiguredWebView(): WebView {
        val wv = WebView(this)
        wv.layoutParams = FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.MATCH_PARENT
        )
        wv.setBackgroundColor(Color.parseColor("#0E1116"))

        val settings = wv.settings
        settings.javaScriptEnabled = true
        settings.domStorageEnabled = true
        settings.databaseEnabled = true
        settings.allowFileAccess = false
        settings.allowContentAccess = true
        settings.mediaPlaybackRequiresUserGesture = false
        settings.mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
        settings.cacheMode = WebSettings.LOAD_DEFAULT
        settings.userAgentString = "\${settings.userAgentString} RelayNAS-Android/$APP_VERSION"

        CookieManager.getInstance().setAcceptCookie(true)
        CookieManager.getInstance().setAcceptThirdPartyCookies(wv, true)

        wv.addJavascriptInterface(RelayNasAndroidBridge(), "RelayNasAndroid")

        wv.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                val targetUri = request?.url ?: return false
                val scheme = targetUri.scheme?.lowercase() ?: return false
                if (scheme != "http" && scheme != "https") {
                    return true
                }
                val serverUri = Uri.parse(getActiveServerUrl())
                val sameHost = targetUri.host.equals(serverUri.host, ignoreCase = true)
                if (sameHost) {
                    return false
                }
                try {
                    startActivity(Intent(Intent.ACTION_VIEW, targetUri))
                } catch (_: Exception) {
                    // ignore if no browser handles the link
                }
                return true
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                super.onPageFinished(view, url)
                injectAndroidHostInfo(view)
                val cachedEvent = lastUpdateEventJson
                if (!cachedEvent.isNullOrBlank()) {
                    replayAndroidEventJson(view, cachedEvent)
                }
                if (!hasCheckedUpdatesForCurrentLoad && url != null &&
                    (url.startsWith("http://", ignoreCase = true) || url.startsWith("https://", ignoreCase = true))
                ) {
                    hasCheckedUpdatesForCurrentLoad = true
                    checkForUpdatesAsync(silentWhenUpToDate = true)
                }
            }

            override fun onReceivedError(
                view: WebView?,
                request: WebResourceRequest?,
                error: WebResourceError?
            ) {
                if (request?.isForMainFrame == true) {
                    val desc = error?.description?.toString() ?: "Unable to reach RelayNAS server."
                    showConnectionError(desc)
                }
            }
        }

        wv.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(
                webView: WebView?,
                filePathCallback: ValueCallback<Array<Uri>>?,
                fileChooserParams: FileChooserParams?
            ): Boolean {
                this@MainActivity.filePathCallback?.onReceiveValue(null)
                this@MainActivity.filePathCallback = filePathCallback

                val intent = Intent(Intent.ACTION_GET_CONTENT).apply {
                    addCategory(Intent.CATEGORY_OPENABLE)
                    type = "*/*"
                    putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
                }
                return try {
                    fileChooserLauncher.launch(Intent.createChooser(intent, "Attach files"))
                    true
                } catch (_: Exception) {
                    this@MainActivity.filePathCallback = null
                    false
                }
            }

            override fun onPermissionRequest(request: PermissionRequest?) {
                if (request == null) return
                runOnUiThread {
                    val needed = mutableListOf<String>()
                    for (res in request.resources) {
                        if (res == PermissionRequest.RESOURCE_AUDIO_CAPTURE &&
                            !hasPermission(Manifest.permission.RECORD_AUDIO)
                        ) {
                            needed.add(Manifest.permission.RECORD_AUDIO)
                        }
                        if (res == PermissionRequest.RESOURCE_VIDEO_CAPTURE &&
                            !hasPermission(Manifest.permission.CAMERA)
                        ) {
                            needed.add(Manifest.permission.CAMERA)
                        }
                    }
                    if (needed.isEmpty()) {
                        request.grant(request.resources)
                    } else {
                        pendingWebPermissionRequest = request
                        runtimePermissionLauncher.launch(needed.toTypedArray())
                    }
                }
            }
        }

        wv.setDownloadListener { url, userAgent, contentDisposition, mimeType, _ ->
            if (!url.startsWith("http://", ignoreCase = true) &&
                !url.startsWith("https://", ignoreCase = true)
            ) {
                return@setDownloadListener
            }
            try {
                val dmRequest = DownloadManager.Request(Uri.parse(url))
                val fileName = URLUtil.guessFileName(url, contentDisposition, mimeType)
                dmRequest.setMimeType(mimeType)
                dmRequest.addRequestHeader("User-Agent", userAgent)
                val cookies = CookieManager.getInstance().getCookie(url)
                if (!cookies.isNullOrBlank()) {
                    dmRequest.addRequestHeader("Cookie", cookies)
                }
                dmRequest.setTitle(fileName)
                dmRequest.setNotificationVisibility(
                    DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED
                )
                dmRequest.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, fileName)
                val dm = getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager
                dm.enqueue(dmRequest)
                Toast.makeText(this, "Downloading $fileName...", Toast.LENGTH_SHORT).show()
            } catch (_: Exception) {
                try {
                    startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
                } catch (_: Exception) {
                    // ignore
                }
            }
        }

        return wv
    }

    private fun injectAndroidHostInfo(view: WebView?) {
        val payload = buildHostInfoJson().toString()
        val js = "window.__RELAYNAS_ANDROID__ = $payload;"
        view?.evaluateJavascript(js, null)
    }

    private fun buildHostInfoJson(): JSONObject {
        return JSONObject().apply {
            put("version", APP_VERSION)
            put("versionCode", APP_VERSION_CODE)
            put("platform", "android")
            put("autoUpdate", true)
            put("serverUrl", getActiveServerUrl())
        }
    }

    private fun replayAndroidEventJson(view: WebView?, json: String) {
        val js = """
            (function() {
              var detail = $json;
              window.__RELAYNAS_ANDROID_LAST_EVENT__ = detail;
              if (typeof window.__relayNasAndroidEvent === 'function') {
                window.__relayNasAndroidEvent(detail);
              }
              window.dispatchEvent(new CustomEvent('relaynas:android', { detail: detail }));
            })();
        """.trimIndent()
        view?.evaluateJavascript(js, null)
    }

    private fun dispatchAndroidEvent(payload: JSONObject) {
        val json = payload.toString()
        if (payload.optString("type") == "update_status") {
            lastUpdateEventJson = json
        }
        runOnUiThread {
            replayAndroidEventJson(webView, json)
        }
    }

    private fun emitUpdateStatus(
        state: String,
        message: String,
        version: String? = null,
        releaseUrl: String? = null
    ) {
        dispatchAndroidEvent(JSONObject().apply {
            put("type", "update_status")
            put("state", state)
            put("message", message)
            if (!version.isNullOrBlank()) put("version", version)
            if (!releaseUrl.isNullOrBlank()) put("releaseUrl", releaseUrl)
        })
    }

    private fun loadRelayNasUrl(url: String) {
        setupContainer.visibility = View.GONE
        errorContainer.visibility = View.GONE
        webView.visibility = View.VISIBLE
        hasCheckedUpdatesForCurrentLoad = false
        webView.loadUrl(url)
    }

    private fun showSetupScreen(prefillUrl: String) {
        webView.visibility = View.GONE
        errorContainer.visibility = View.GONE
        setupContainer.visibility = View.VISIBLE
        val input = setupContainer.findViewWithTag<EditText>("server_url_input")
        input?.setText(prefillUrl)
    }

    private fun showConnectionError(detail: String) {
        runOnUiThread {
            errorMessageText.text = "Could not connect to \${getActiveServerUrl()}\\n\\n$detail"
            errorContainer.visibility = View.VISIBLE
        }
    }

    private fun dp(value: Int): Int {
        return TypedValue.applyDimension(
            TypedValue.COMPLEX_UNIT_DIP,
            value.toFloat(),
            resources.displayMetrics
        ).toInt()
    }

    private fun createServerSetupView(): LinearLayout {
        val container = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setPadding(dp(28), dp(28), dp(28), dp(28))
            setBackgroundColor(Color.parseColor("#0E1116"))
            visibility = View.GONE
            layoutParams = FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
        }

        val card = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(22), dp(24), dp(22), dp(24))
            background = GradientDrawable().apply {
                setColor(Color.parseColor("#141922"))
                cornerRadius = dp(14).toFloat()
                setStroke(dp(1), Color.parseColor("#2A3342"))
            }
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            )
        }

        val title = TextView(this).apply {
            text = "Connect to RelayNAS"
            setTextColor(Color.parseColor("#E6EDF3"))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 20f)
            setTypeface(null, Typeface.BOLD)
        }

        val subtitle = TextView(this).apply {
            text = "Enter your TrueNAS LAN address or Cloudflare Tunnel HTTPS URL. You can change this anytime."
            setTextColor(Color.parseColor("#7D8C9F"))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
            setPadding(0, dp(8), 0, dp(16))
        }

        val urlInput = EditText(this).apply {
            tag = "server_url_input"
            hint = "https://chat.yourdomain.com"
            setHintTextColor(Color.parseColor("#5C6B7E"))
            setTextColor(Color.parseColor("#E6EDF3"))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI
            isSingleLine = true
            setPadding(dp(14), dp(12), dp(14), dp(12))
            background = GradientDrawable().apply {
                setColor(Color.parseColor("#0E1116"))
                cornerRadius = dp(10).toFloat()
                setStroke(dp(1), Color.parseColor("#2F3B4D"))
            }
        }

        val connectButton = Button(this).apply {
            text = "Connect to Server"
            isAllCaps = false
            setTextColor(Color.WHITE)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
            setTypeface(null, Typeface.BOLD)
            background = GradientDrawable().apply {
                setColor(Color.parseColor("#0095D5"))
                cornerRadius = dp(10).toFloat()
            }
            val lp = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                dp(46)
            )
            lp.topMargin = dp(16)
            layoutParams = lp
            setOnClickListener {
                val normalized = normalizeServerUrl(urlInput.text.toString())
                if (normalized == null) {
                    Toast.makeText(
                        this@MainActivity,
                        "Enter a valid http:// or https:// RelayNAS URL.",
                        Toast.LENGTH_LONG
                    ).show()
                    return@setOnClickListener
                }
                saveServerUrl(normalized)
                loadRelayNasUrl(normalized)
            }
        }

        val footer = TextView(this).apply {
            text = "RelayNAS Android v$APP_VERSION"
            setTextColor(Color.parseColor("#5C6B7E"))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f)
            gravity = Gravity.CENTER
            setPadding(0, dp(14), 0, 0)
        }

        card.addView(title)
        card.addView(subtitle)
        card.addView(urlInput)
        card.addView(connectButton)
        card.addView(footer)
        container.addView(card)
        return container
    }

    private fun createConnectionErrorView(): LinearLayout {
        val container = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setPadding(dp(28), dp(28), dp(28), dp(28))
            setBackgroundColor(Color.parseColor("#0E1116"))
            visibility = View.GONE
            layoutParams = FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
        }

        val heading = TextView(this).apply {
            text = "RelayNAS Server Unreachable"
            setTextColor(Color.parseColor("#E6EDF3"))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 18f)
            setTypeface(null, Typeface.BOLD)
            gravity = Gravity.CENTER
        }

        errorMessageText = TextView(this).apply {
            text = "Unable to connect."
            setTextColor(Color.parseColor("#7D8C9F"))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
            gravity = Gravity.CENTER
            setPadding(0, dp(10), 0, dp(20))
        }

        val retryBtn = Button(this).apply {
            text = "Retry Connection"
            isAllCaps = false
            setTextColor(Color.WHITE)
            background = GradientDrawable().apply {
                setColor(Color.parseColor("#0095D5"))
                cornerRadius = dp(10).toFloat()
            }
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                dp(44)
            )
            setOnClickListener {
                loadRelayNasUrl(getActiveServerUrl())
            }
        }

        val changeBtn = Button(this).apply {
            text = "Change Server URL"
            isAllCaps = false
            setTextColor(Color.parseColor("#E6EDF3"))
            background = GradientDrawable().apply {
                setColor(Color.parseColor("#1D2533"))
                cornerRadius = dp(10).toFloat()
            }
            val lp = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                dp(44)
            )
            lp.topMargin = dp(10)
            layoutParams = lp
            setOnClickListener {
                showSetupScreen(getActiveServerUrl())
            }
        }

        container.addView(heading)
        container.addView(errorMessageText)
        container.addView(retryBtn)
        container.addView(changeBtn)
        return container
    }

    private fun openServerUrlDialog() {
        runOnUiThread {
            val input = EditText(this).apply {
                setText(getActiveServerUrl())
                inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI
                isSingleLine = true
                setPadding(dp(16), dp(12), dp(16), dp(12))
            }
            AlertDialog.Builder(this)
                .setTitle("RelayNAS Server URL")
                .setMessage("Switch to another TrueNAS LAN address or Cloudflare Tunnel URL:")
                .setView(input)
                .setPositiveButton("Connect") { _, _ ->
                    val normalized = normalizeServerUrl(input.text.toString())
                    if (normalized != null) {
                        saveServerUrl(normalized)
                        loadRelayNasUrl(normalized)
                    } else {
                        Toast.makeText(this, "Invalid server URL.", Toast.LENGTH_SHORT).show()
                    }
                }
                .setNegativeButton("Cancel", null)
                .show()
        }
    }

    private fun isAllowedGithubApkUrl(rawUrl: String?): Boolean {
        if (rawUrl.isNullOrBlank()) return false
        return try {
            val parsed = Uri.parse(rawUrl.trim())
            val scheme = parsed.scheme?.lowercase()
            val host = parsed.host?.lowercase() ?: ""
            scheme == "https" && (
                host == "github.com" ||
                    host == "objects.githubusercontent.com" ||
                    host == "release-assets.githubusercontent.com" ||
                    host == "github-releases.githubusercontent.com"
                )
        } catch (_: Exception) {
            false
        }
    }

    private fun openConnectionFollowingRedirects(
        initialUrl: String,
        connectTimeoutMs: Int,
        readTimeoutMs: Int,
        attachServerCookies: Boolean
    ): HttpURLConnection {
        val serverHost = try {
            Uri.parse(getActiveServerUrl()).host?.lowercase()
        } catch (_: Exception) {
            null
        }
        var currentUrl = initialUrl
        var redirects = 0
        while (redirects < 5) {
            val parsed = URL(currentUrl)
            val protocol = parsed.protocol.lowercase()
            if (protocol != "http" && protocol != "https") {
                throw IllegalArgumentException("Unsupported URL scheme: $protocol")
            }
            val conn = (parsed.openConnection() as HttpURLConnection).apply {
                requestMethod = "GET"
                instanceFollowRedirects = false
                connectTimeout = connectTimeoutMs
                readTimeout = readTimeoutMs
                setRequestProperty("User-Agent", "RelayNAS-Android/$APP_VERSION")
                if (attachServerCookies && !serverHost.isNullOrBlank() &&
                    parsed.host.equals(serverHost, ignoreCase = true)
                ) {
                    val cookies = CookieManager.getInstance().getCookie(currentUrl)
                    if (!cookies.isNullOrBlank()) {
                        setRequestProperty("Cookie", cookies)
                    }
                }
            }
            val status = conn.responseCode
            if (status in listOf(301, 302, 303, 307, 308)) {
                val location = conn.getHeaderField("Location")
                conn.disconnect()
                if (location.isNullOrBlank()) {
                    throw IllegalStateException("Redirect response missing Location header (HTTP $status).")
                }
                val nextUrl = URL(parsed, location)
                val nextProtocol = nextUrl.protocol.lowercase()
                if (nextProtocol != "http" && nextProtocol != "https") {
                    throw IllegalArgumentException("Blocked redirect to unsupported scheme: $nextProtocol")
                }
                if (protocol == "https" && nextProtocol == "http") {
                    throw SecurityException("Blocked insecure HTTPS-to-HTTP redirect.")
                }
                currentUrl = nextUrl.toString()
                redirects += 1
                continue
            }
            return conn
        }
        throw IllegalStateException("Too many redirects while contacting update server.")
    }

    private fun readErrorSnippet(conn: HttpURLConnection): String? {
        return try {
            val errText = conn.errorStream?.bufferedReader()?.use { it.readText() }?.trim()
            if (errText.isNullOrBlank()) return null
            if (errText.startsWith("{")) {
                JSONObject(errText).optString("error").takeIf { it.isNotBlank() }
            } else {
                errText.take(160)
            }
        } catch (_: Exception) {
            null
        }
    }

    private fun isValidApkArchive(file: File): Boolean {
        if (!file.exists() || file.length() < 1024L) return false
        return try {
            val header = ByteArray(4)
            file.inputStream().use { input ->
                if (input.read(header) < 4) return false
            }
            header[0] == 0x50.toByte() &&
                header[1] == 0x4B.toByte() &&
                header[2] == 0x03.toByte() &&
                header[3] == 0x04.toByte()
        } catch (_: Exception) {
            false
        }
    }

    private fun fetchLatestManifestSync(forceRefresh: Boolean): JSONObject {
        val baseUrl = getActiveServerUrl().trimEnd('/')
        val forceSuffix = if (forceRefresh) "&force=1" else ""
        val conn = openConnectionFollowingRedirects(
            initialUrl = "$baseUrl/api/android/update-manifest?currentVersion=$APP_VERSION$forceSuffix",
            connectTimeoutMs = 12_000,
            readTimeoutMs = 12_000,
            attachServerCookies = true
        )
        try {
            val status = conn.responseCode
            if (status !in 200..299) {
                val detail = readErrorSnippet(conn)
                throw IllegalStateException(
                    if (!detail.isNullOrBlank()) "HTTP $status: $detail"
                    else "HTTP $status"
                )
            }
            val body = conn.inputStream.bufferedReader().use { it.readText() }
            return JSONObject(body)
        } finally {
            conn.disconnect()
        }
    }

    private fun checkForUpdatesAsync(silentWhenUpToDate: Boolean) {
        if (!silentWhenUpToDate) {
            emitUpdateStatus(
                state = "checking",
                message = "Checking for RelayNAS Android updates..."
            )
        }
        ioExecutor.execute {
            try {
                val json = fetchLatestManifestSync(forceRefresh = !silentWhenUpToDate)
                val updateAvailable = json.optBoolean("updateAvailable", false)
                val hasApk = json.optBoolean("hasPrebuiltApk", false)
                val latestVersion = json.optString("latestVersion", APP_VERSION)
                val releaseUrl = json.optString("releaseUrl", "")
                val directGithubUrl = json.optString("directGithubUrl", "")
                val sha256 = json.optString("sha256", "")
                lastUpdateExpectedSha = if (sha256.length == 64) sha256.lowercase() else null
                lastUpdateDirectGithubUrl = if (isAllowedGithubApkUrl(directGithubUrl)) directGithubUrl else null
                lastUpdateVersion = latestVersion
                lastUpdateReleaseUrl = releaseUrl.takeIf { it.isNotBlank() }

                if (updateAvailable && hasApk) {
                    emitUpdateStatus(
                        state = "available",
                        version = latestVersion,
                        releaseUrl = releaseUrl,
                        message = "RelayNAS Android v$latestVersion is ready to install."
                    )
                } else if (!silentWhenUpToDate) {
                    emitUpdateStatus(
                        state = "up_to_date",
                        version = latestVersion,
                        releaseUrl = releaseUrl,
                        message = "RelayNAS Android v$APP_VERSION is up to date."
                    )
                }
            } catch (e: Exception) {
                if (!silentWhenUpToDate) {
                    emitUpdateStatus(
                        state = "error",
                        version = lastUpdateVersion,
                        releaseUrl = lastUpdateReleaseUrl,
                        message = "Update check failed: \${e.message ?: "network error"}"
                    )
                }
            }
        }
    }

    private fun downloadApkFromUrl(
        targetUrl: String,
        apkFile: File,
        attachServerCookies: Boolean
    ): Pair<String, String?> {
        val conn = openConnectionFollowingRedirects(
            initialUrl = targetUrl,
            connectTimeoutMs = 15_000,
            readTimeoutMs = 90_000,
            attachServerCookies = attachServerCookies
        )
        try {
            val status = conn.responseCode
            if (status !in 200..299) {
                val detail = readErrorSnippet(conn)
                throw IllegalStateException(
                    if (!detail.isNullOrBlank()) "HTTP $status: $detail"
                    else "HTTP $status"
                )
            }
            val headerSha = conn.getHeaderField("X-RelayNAS-SHA256")?.trim()?.lowercase()
            val tmpFile = File(apkFile.parentFile, "RelayNAS-Android.apk.tmp")
            val digest = MessageDigest.getInstance("SHA-256")
            conn.inputStream.use { input ->
                FileOutputStream(tmpFile).use { output ->
                    val buffer = ByteArray(16 * 1024)
                    while (true) {
                        val read = input.read(buffer)
                        if (read <= 0) break
                        output.write(buffer, 0, read)
                        digest.update(buffer, 0, read)
                    }
                }
            }
            if (!isValidApkArchive(tmpFile)) {
                tmpFile.delete()
                throw IllegalStateException("Downloaded file is not a valid Android APK archive.")
            }
            if (apkFile.exists()) apkFile.delete()
            if (!tmpFile.renameTo(apkFile)) {
                tmpFile.copyTo(apkFile, overwrite = true)
                tmpFile.delete()
            }
            val actualSha = digest.digest().joinToString("") { "%02x".format(it) }
            return Pair(actualSha, headerSha?.takeIf { it.length == 64 })
        } finally {
            conn.disconnect()
        }
    }

    private fun downloadAndInstallUpdateAsync() {
        val baseUrl = getActiveServerUrl().trimEnd('/')
        emitUpdateStatus(
            state = "downloading",
            version = lastUpdateVersion,
            releaseUrl = lastUpdateReleaseUrl,
            message = "Downloading RelayNAS Android APK update..."
        )

        ioExecutor.execute {
            try {
                // Refresh manifest metadata first if we don't have the expected checksum yet
                if (lastUpdateExpectedSha.isNullOrBlank() || lastUpdateDirectGithubUrl.isNullOrBlank()) {
                    try {
                        val manifest = fetchLatestManifestSync(forceRefresh = false)
                        val sha = manifest.optString("sha256", "")
                        if (sha.length == 64) lastUpdateExpectedSha = sha.lowercase()
                        val direct = manifest.optString("directGithubUrl", "")
                        if (isAllowedGithubApkUrl(direct)) lastUpdateDirectGithubUrl = direct
                        val latestVer = manifest.optString("latestVersion", "")
                        if (latestVer.isNotBlank()) lastUpdateVersion = latestVer
                        val relUrl = manifest.optString("releaseUrl", "")
                        if (relUrl.isNotBlank()) lastUpdateReleaseUrl = relUrl
                    } catch (_: Exception) {
                        // Continue and try direct server proxy download
                    }
                }

                val updatesDir = File(cacheDir, "updates").apply { mkdirs() }
                val apkFile = File(updatesDir, "RelayNAS-Android.apk")

                val (actualSha, headerSha) = try {
                    downloadApkFromUrl(
                        targetUrl = "$baseUrl/api/android/download-release",
                        apkFile = apkFile,
                        attachServerCookies = true
                    )
                } catch (serverErr: Exception) {
                    val fallbackGithubUrl = lastUpdateDirectGithubUrl
                    if (isAllowedGithubApkUrl(fallbackGithubUrl)) {
                        downloadApkFromUrl(
                            targetUrl = fallbackGithubUrl!!,
                            apkFile = apkFile,
                            attachServerCookies = false
                        )
                    } else {
                        throw serverErr
                    }
                }

                val expectedSha = headerSha ?: lastUpdateExpectedSha
                if (!expectedSha.isNullOrBlank() && actualSha != expectedSha) {
                    apkFile.delete()
                    emitUpdateStatus(
                        state = "error",
                        version = lastUpdateVersion,
                        releaseUrl = lastUpdateReleaseUrl,
                        message = "APK integrity check failed (SHA-256 mismatch)."
                    )
                    return@execute
                }

                runOnUiThread {
                    triggerApkInstall(apkFile)
                }
            } catch (e: Exception) {
                emitUpdateStatus(
                    state = "error",
                    version = lastUpdateVersion,
                    releaseUrl = lastUpdateReleaseUrl,
                    message = "APK download failed: \${e.message ?: "unknown error"}"
                )
            }
        }
    }

    private fun triggerApkInstall(apkFile: File) {
        if (!isValidApkArchive(apkFile)) {
            emitUpdateStatus(
                state = "error",
                version = lastUpdateVersion,
                releaseUrl = lastUpdateReleaseUrl,
                message = "Downloaded APK is invalid or missing. Tap Retry Update to download again."
            )
            return
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !packageManager.canRequestPackageInstalls()) {
            pendingInstallApkFile = apkFile
            emitUpdateStatus(
                state = "available",
                version = lastUpdateVersion,
                releaseUrl = lastUpdateReleaseUrl,
                message = "Enable 'Allow from this source' in Android Settings — installation will resume automatically when you return."
            )
            Toast.makeText(
                this,
                "Allow installing updates from RelayNAS, then press Back to continue installing.",
                Toast.LENGTH_LONG
            ).show()
            try {
                val settingsIntent = Intent(
                    Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:$packageName")
                )
                unknownSourcesLauncher.launch(settingsIntent)
            } catch (e: Exception) {
                pendingInstallApkFile = null
                emitUpdateStatus(
                    state = "error",
                    version = lastUpdateVersion,
                    releaseUrl = lastUpdateReleaseUrl,
                    message = "Could not open Unknown App Sources settings: \${e.message ?: "permission denied"}"
                )
            }
            return
        }

        try {
            val apkUri = FileProvider.getUriForFile(this, "$packageName.fileprovider", apkFile)
            val installIntent = Intent(Intent.ACTION_VIEW).apply {
                setDataAndType(apkUri, "application/vnd.android.package-archive")
                clipData = ClipData.newRawUri("RelayNAS-Android.apk", apkUri)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            val resolvedInstallers = packageManager.queryIntentActivities(
                installIntent,
                PackageManager.MATCH_DEFAULT_ONLY
            )
            for (resolveInfo in resolvedInstallers) {
                grantUriPermission(
                    resolveInfo.activityInfo.packageName,
                    apkUri,
                    Intent.FLAG_GRANT_READ_URI_PERMISSION
                )
            }
            emitUpdateStatus(
                state = "available",
                version = lastUpdateVersion,
                releaseUrl = lastUpdateReleaseUrl,
                message = "Android installer opened for v\${lastUpdateVersion ?: APP_VERSION}. If Android reports a package conflict, uninstall the old debug build once and install the release APK."
            )
            startActivity(installIntent)
        } catch (e: Exception) {
            emitUpdateStatus(
                state = "error",
                version = lastUpdateVersion,
                releaseUrl = lastUpdateReleaseUrl,
                message = "Could not launch Android package installer: \${e.message ?: "unknown error"}"
            )
        }
    }

    inner class RelayNasAndroidBridge {
        @JavascriptInterface
        fun getHostInfo(): String {
            return buildHostInfoJson().toString()
        }

        @JavascriptInterface
        fun getLastUpdateEvent(): String {
            return lastUpdateEventJson ?: ""
        }

        @JavascriptInterface
        fun openServerSettings() {
            openServerUrlDialog()
        }

        @JavascriptInterface
        fun checkForUpdates() {
            checkForUpdatesAsync(silentWhenUpToDate = false)
        }

        @JavascriptInterface
        fun installUpdate() {
            downloadAndInstallUpdateAsync()
        }
    }
}
`;
}

function buildReadmeMd(serverUrl: string): string {
  return `# RelayNAS Android App (v${ANDROID_APP_VERSION})

Lightweight native Kotlin Android client for your self-hosted **RelayNAS** TrueNAS server.

## Default Server URL
\`${serverUrl}\` (can be changed anytime from the app's Server Settings screen)

## Features
- Native fullscreen Android WebView tailored for RelayNAS E2EE chat, forums, media & DMs
- Supports both HTTPS (Cloudflare Tunnel) and local LAN HTTP TrueNAS addresses
- Multi-file & photo upload picker + attachment downloads via Android DownloadManager
- WebRTC microphone/camera runtime permission bridge for Voice Channels
- Built-in SHA-256 verified APK auto-updater from your TrueNAS server / GitHub Releases

## Build Options

### Option 1: Pre-built APK (Recommended — Zero Setup)
Push to GitHub and the included \`.github/workflows/build-desktop.yml\` workflow automatically builds and publishes \`RelayNAS-Android.apk\` alongside the Desktop binaries in a single unified GitHub Release.

### Option 2: Build Locally in Android Studio / Gradle
1. Unzip this folder and open it in **Android Studio** (or run from terminal with JDK 17 + Android SDK 34).
2. Run \`gradle assembleRelease\` (or click **Build > Build APK(s)** in Android Studio).
3. Transfer \`app/build/outputs/apk/release/app-release.apk\` to your Android phone and tap to install.
`;
}

/**
 * Generates all files (source + binary launcher icons) for the native Android Gradle project.
 */
export function generateAndroidArchiveEntries(rawServerUrl: string): AndroidArchiveEntry[] {
  const serverUrl = normalizeDesktopServerUrl(rawServerUrl, 'https://chat.yourdomain.com');
  const textEntries: Array<{ path: string; content: string; executable?: boolean }> = [
    { path: 'README.md', content: buildReadmeMd(serverUrl) },
    { path: 'settings.gradle.kts', content: buildSettingsGradleKts() },
    { path: 'build.gradle.kts', content: buildRootGradleKts() },
    { path: 'gradle.properties', content: buildGradleProperties() },
    { path: 'app/build.gradle.kts', content: buildAppGradleKts() },
    { path: 'app/proguard-rules.pro', content: buildProguardRules() },
    { path: 'app/src/main/AndroidManifest.xml', content: buildAndroidManifestXml() },
    { path: 'app/src/main/res/xml/network_security_config.xml', content: buildNetworkSecurityConfigXml() },
    { path: 'app/src/main/res/xml/file_paths.xml', content: buildFilePathsXml() },
    { path: 'app/src/main/res/values/strings.xml', content: buildStringsXml() },
    { path: 'app/src/main/res/values/colors.xml', content: buildColorsXml() },
    { path: 'app/src/main/res/values/themes.xml', content: buildThemesXml() },
    {
      path: 'app/src/main/java/com/relaynas/app/MainActivity.kt',
      content: buildMainActivityKt(serverUrl),
    },
  ];

  const entries: AndroidArchiveEntry[] = textEntries.map((item) => ({
    path: item.path,
    data: Buffer.from(item.content, 'utf8'),
    executable: item.executable,
  }));

  const iconDensities: Array<{ dir: string; size: number }> = [
    { dir: 'mipmap-mdpi', size: 48 },
    { dir: 'mipmap-hdpi', size: 64 },
    { dir: 'mipmap-xhdpi', size: 192 },
    { dir: 'mipmap-xxhdpi', size: 256 },
    { dir: 'mipmap-xxxhdpi', size: 512 },
  ];

  for (const density of iconDensities) {
    entries.push({
      path: `app/src/main/res/${density.dir}/ic_launcher.png`,
      data: generateRelayNasIconPng(density.size),
    });
  }

  return entries;
}

/**
 * Returns human-readable file list for the in-app Android source preview modal.
 */
export function generateAndroidBundleFiles(rawServerUrl: string): AndroidBundleFile[] {
  const entries = generateAndroidArchiveEntries(rawServerUrl);
  return entries.map((entry) => {
    const isBinary = entry.path.endsWith('.png');
    return {
      path: entry.path,
      content: isBinary
        ? `[Binary PNG launcher icon — ${entry.data.length.toLocaleString()} bytes]`
        : entry.data.toString('utf8'),
      executable: entry.executable,
      isBinary,
    };
  });
}
