import ExpoModulesCore
import WebKit

private class RecoveryPage: NSObject, WKURLSchemeHandler {
  let html: String
  init(_ html: String) { self.html = html }
  func webView(_ webView: WKWebView, start urlSchemeTask: WKURLSchemeTask) {
    guard let url = urlSchemeTask.request.url, url.absoluteString == "capacitor://localhost/" else {
      urlSchemeTask.didFailWithError(NSError(domain: "TTCRecovery", code: 1))
      return
    }
    let data = Data(html.utf8)
    urlSchemeTask.didReceive(URLResponse(url: url, mimeType: "text/html", expectedContentLength: data.count, textEncodingName: "utf-8"))
    urlSchemeTask.didReceive(data)
    urlSchemeTask.didFinish()
  }
  func webView(_ webView: WKWebView, stop urlSchemeTask: WKURLSchemeTask) {}
}

private class RecoverySession: NSObject, WKScriptMessageHandler, WKNavigationDelegate {
  private var webView: WKWebView?
  private var completion: ((String?) -> Void)?
  init(html: String, completion: @escaping (String?) -> Void) {
    super.init()
    self.completion = completion
    let configuration = WKWebViewConfiguration()
    configuration.websiteDataStore = WKWebsiteDataStore.default()
    configuration.setURLSchemeHandler(RecoveryPage(html), forURLScheme: "capacitor")
    configuration.userContentController.add(self, name: "ttcLegacyResult")
    let view = WKWebView(frame: .zero, configuration: configuration)
    self.webView = view
    view.navigationDelegate = self
    view.load(URLRequest(url: URL(string: "capacitor://localhost/")!))
    DispatchQueue.main.asyncAfter(deadline: .now() + 25) { [weak self] in self?.finish(nil) }
  }
  func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
    guard message.frameInfo.isMainFrame, let value = message.body as? String, value.utf8.count <= 64 * 1024 * 1024 else {
      finish(nil); return
    }
    finish(value)
  }
  func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
    decisionHandler(navigationAction.request.url?.absoluteString == "capacitor://localhost/" ? .allow : .cancel)
  }
  func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { finish(nil) }
  func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) { finish(nil) }
  func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { finish(nil) }
  func finish(_ value: String?) {
    guard let callback = completion else { return }
    completion = nil
    webView?.configuration.userContentController.removeScriptMessageHandler(forName: "ttcLegacyResult")
    webView?.navigationDelegate = nil
    webView?.stopLoading()
    webView = nil
    callback(value)
  }
}

public class TTCLegacyStorageModule: Module {
  private var session: RecoverySession?
  public func definition() -> ModuleDefinition {
    Name("TTCLegacyStorage")
    AsyncFunction("read") { (html: String, promise: Promise) in
      guard self.session == nil, html.utf8.count <= 64 * 1024 else {
        promise.reject("E_TTC_LEGACY", "Recovery is unavailable.")
        return
      }
      self.session = RecoverySession(html: html) { [weak self] result in
        self?.session = nil
        if let result { promise.resolve(result) }
        else { promise.reject("E_TTC_LEGACY", "Previous library storage could not be verified.") }
      }
    }.runOnQueue(.main)
    OnDestroy { DispatchQueue.main.async { self.session?.finish(nil) } }
  }
}
