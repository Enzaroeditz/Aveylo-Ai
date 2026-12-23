package com.moshi.app.bridge

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.view.View
import android.webkit.CookieManager
import android.webkit.PermissionRequest
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.core.content.ContextCompat
import androidx.webkit.WebViewAssetLoader

/**
 * Reused & hardened from NEW MYRAA RC5 origin-locked WebView host.
 * Serves bundled assets exclusively from https://appassets.androidplatform.net/assets/...
 * and blocks untrusted external navigation, file:// access, and third-party origins.
 */
object MoshiWebViewHost {
    const val ALLOWED_ORIGIN = "https://appassets.androidplatform.net"
    const val WEB_ENTRY_URL = "$ALLOWED_ORIGIN/assets/web/index.html"
    const val FALLBACK_ENTRY_URL = "$ALLOWED_ORIGIN/assets/web-fallback/index.html"

    interface Callbacks {
        fun onPageReady(url: String)
        fun onBlockedNavigation(url: String)
        fun onRenderProcessCrashed(didCrash: Boolean)
    }

    @JvmStatic
    fun isTrustedAppUrl(rawUrl: String?): Boolean {
        if (rawUrl.isNullOrBlank()) return false
        return try {
            val uri = Uri.parse(rawUrl)
            uri.scheme.equals("https", ignoreCase = true) &&
                uri.host.equals("appassets.androidplatform.net", ignoreCase = true) &&
                (uri.path ?: "").startsWith("/assets/")
        } catch (_: Exception) {
            false
        }
    }

    @JvmStatic
    fun isTrustedOrigin(origin: Uri?): Boolean {
        if (origin == null) return false
        return origin.scheme.equals("https", ignoreCase = true) &&
            origin.host.equals("appassets.androidplatform.net", ignoreCase = true) &&
            origin.port == -1
    }

    @SuppressLint("SetJavaScriptEnabled")
    fun configure(
        context: Context,
        webView: WebView,
        bridge: MoshiNativeBridge,
        callbacks: Callbacks
    ) {
        val assetLoader = WebViewAssetLoader.Builder()
            .setDomain("appassets.androidplatform.net")
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(context))
            .build()

        CookieManager.getInstance().apply {
            setAcceptCookie(false)
            setAcceptThirdPartyCookies(webView, false)
        }

        webView.setBackgroundColor(Color.parseColor("#060A0F"))
        webView.overScrollMode = View.OVER_SCROLL_NEVER

        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            mediaPlaybackRequiresUserGesture = false
            allowFileAccess = false
            allowContentAccess = false
            @Suppress("DEPRECATION")
            allowFileAccessFromFileURLs = false
            @Suppress("DEPRECATION")
            allowUniversalAccessFromFileURLs = false
            @Suppress("DEPRECATION")
            saveFormData = false
            setSupportMultipleWindows(false)
            javaScriptCanOpenWindowsAutomatically = false
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            cacheMode = WebSettings.LOAD_NO_CACHE
        }

        webView.addJavascriptInterface(bridge, MoshiNativeBridge.BRIDGE_NAME)

        webView.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(
                view: WebView,
                request: WebResourceRequest
            ): WebResourceResponse? {
                return assetLoader.shouldInterceptRequest(request.url)
            }

            override fun shouldOverrideUrlLoading(
                view: WebView,
                request: WebResourceRequest
            ): Boolean {
                val target = request.url?.toString()
                if (isTrustedAppUrl(target)) {
                    return false
                }
                callbacks.onBlockedNavigation(target ?: "")
                return true
            }

            override fun onPageFinished(view: WebView, url: String) {
                super.onPageFinished(view, url)
                if (isTrustedAppUrl(url)) {
                    callbacks.onPageReady(url)
                }
            }

            override fun onRenderProcessGone(
                view: WebView,
                detail: RenderProcessGoneDetail
            ): Boolean {
                callbacks.onRenderProcessCrashed(detail.didCrash())
                return true
            }
        }

        webView.webChromeClient = object : WebChromeClient() {
            override fun onPermissionRequest(request: PermissionRequest) {
                if (!isTrustedOrigin(request.origin)) {
                    request.deny()
                    return
                }
                val wantsAudioOnly = request.resources.all {
                    it == PermissionRequest.RESOURCE_AUDIO_CAPTURE
                }
                val hasMicPermission = ContextCompat.checkSelfPermission(
                    context,
                    Manifest.permission.RECORD_AUDIO
                ) == PackageManager.PERMISSION_GRANTED

                if (wantsAudioOnly && hasMicPermission) {
                    request.grant(arrayOf(PermissionRequest.RESOURCE_AUDIO_CAPTURE))
                } else {
                    request.deny()
                }
            }
        }
    }

    fun resolveEntryUrl(context: Context): String {
        return try {
            val webAssets = context.assets.list("web") ?: emptyArray()
            if (webAssets.contains("index.html")) WEB_ENTRY_URL else FALLBACK_ENTRY_URL
        } catch (_: Exception) {
            FALLBACK_ENTRY_URL
        }
    }
}
