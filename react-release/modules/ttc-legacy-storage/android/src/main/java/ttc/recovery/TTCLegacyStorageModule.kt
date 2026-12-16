package ttc.recovery

import android.os.Handler
import android.os.Looper
import android.webkit.JavascriptInterface
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.functions.Queues
import java.io.ByteArrayInputStream

class TTCLegacyStorageModule : Module() {
  private val main = Handler(Looper.getMainLooper())
  private var active: WebView? = null
  private var result: Promise? = null
  private val timeout = Runnable { finish(null) }

  private fun finish(value: String?) {
    main.removeCallbacks(timeout)
    val promise = result ?: return
    result = null
    active?.let {
      it.removeJavascriptInterface("TTCLegacyResult")
      it.stopLoading()
      it.destroy()
    }
    active = null
    if (value == null) promise.reject("E_TTC_LEGACY", "Previous library storage could not be verified.", null)
    else promise.resolve(value)
  }
  inner class Callback(private val source: WebView) {
    @JavascriptInterface
    fun complete(value: String) {
      main.post { if (active === source) { if (value.length <= 64 * 1024 * 1024) finish(value) else finish(null) } }
    }
  }

  override fun definition() = ModuleDefinition {
    Name("TTCLegacyStorage")
    AsyncFunction("read") { html: String, promise: Promise ->
      if (result != null) {
        promise.reject("E_TTC_BUSY", "Recovery is already running.", null)
        return@AsyncFunction
      }
      val context = appContext.reactContext
      if (context == null || html.length > 64 * 1024) {
        promise.reject("E_TTC_LEGACY", "Recovery is unavailable.", null)
        return@AsyncFunction
      }
      result = promise
      try {
        val view = WebView(context)
        active = view
        view.settings.apply {
          javaScriptEnabled = true
          domStorageEnabled = true
          databaseEnabled = true
          allowFileAccess = false
          allowContentAccess = false
          blockNetworkLoads = true
          javaScriptCanOpenWindowsAutomatically = false
          setSupportMultipleWindows(false)
        }
        view.webViewClient = object : WebViewClient() {
          override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean = true
          override fun shouldInterceptRequest(view: WebView?, request: WebResourceRequest?): WebResourceResponse {
            return WebResourceResponse("text/plain", "UTF-8", ByteArrayInputStream(ByteArray(0)))
          }
        }
        view.addJavascriptInterface(Callback(view), "TTCLegacyResult")
        main.postDelayed(timeout, 25000)
        // Capacitor 7's default Android scheme and host; never load a remote site.
        view.loadDataWithBaseURL("https://localhost/", html, "text/html", "UTF-8", null)
      } catch (_: Exception) { finish(null) }
    }.runOnQueue(Queues.MAIN)
    OnDestroy { main.post { finish(null) } }
  }
}
