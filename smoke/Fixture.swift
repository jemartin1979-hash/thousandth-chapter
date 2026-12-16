import UIKit
import WebKit
final class Page: NSObject, WKURLSchemeHandler {
 let html: String
 init(_ html: String){self.html=html}
 func webView(_ webView:WKWebView,start task:WKURLSchemeTask){
  guard let url=task.request.url, url.absoluteString=="capacitor://localhost/" else {task.didFailWithError(NSError(domain:"Fixture",code:1));return}
  let data=Data(html.utf8)
  task.didReceive(URLResponse(url:url,mimeType:"text/html",expectedContentLength:data.count,textEncodingName:"utf-8"))
  task.didReceive(data);task.didFinish()
 }
 func webView(_ webView:WKWebView,stop task:WKURLSchemeTask){}
}
@main final class AppDelegate:UIResponder,UIApplicationDelegate{}
@objc(TTCFixtureScene) final class TTCFixtureScene:UIResponder,UIWindowSceneDelegate,WKScriptMessageHandler,WKNavigationDelegate{
 var window:UIWindow?
 var web:WKWebView?
 func scene(_ scene:UIScene,willConnectTo session:UISceneSession,options connectionOptions:UIScene.ConnectionOptions){
  guard let scene=scene as? UIWindowScene else{return}
  let seed=Bundle.main.object(forInfoDictionaryKey:"CFBundleVersion") as? String=="79"
  let documents=FileManager.default.urls(for:.documentDirectory,in:.userDomainMask)[0]
  try? FileManager.default.removeItem(at:documents.appendingPathComponent("legacy-result.json"))
  let url=Bundle.main.url(forResource:"page",withExtension:"html")!
  let html=try! String(contentsOf:url,encoding:.utf8)
  let config=WKWebViewConfiguration()
  config.websiteDataStore=WKWebsiteDataStore.default()
  config.setURLSchemeHandler(Page(html),forURLScheme:"capacitor")
  config.userContentController.add(self,name:"ttcLegacyResult")
  let view=WKWebView(frame:.zero,configuration:config)
  self.web=view;view.navigationDelegate=self
  let win=UIWindow(windowScene:scene)
  let root=UIViewController();win.rootViewController=root;window=win;win.makeKeyAndVisible()
  if seed {view.frame=root.view.bounds;root.view.addSubview(view)}
  view.load(URLRequest(url:URL(string:"capacitor://localhost/")!))
 }
 func userContentController(_ controller:WKUserContentController,didReceive message:WKScriptMessage){
  guard message.frameInfo.isMainFrame,let value=message.body as? String else{return}
  let documents=FileManager.default.urls(for:.documentDirectory,in:.userDomainMask)[0]
  try! value.write(to:documents.appendingPathComponent("legacy-result.json"),atomically:true,encoding:.utf8)
 }
 func webView(_ webView:WKWebView,decidePolicyFor action:WKNavigationAction,decisionHandler:@escaping(WKNavigationActionPolicy)->Void){
  decisionHandler(action.request.url?.absoluteString=="capacitor://localhost/" ? .allow:.cancel)
 }
}
