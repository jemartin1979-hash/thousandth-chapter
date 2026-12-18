#!/usr/bin/env python3
"""Apply the required iOS 27 UIKit scene lifecycle to the Expo 54 iOS template.
Run after prebuild; fail closed if the generated delegate shape changes.
The same single-window React factory, application delegate, OAuth, notification
and Expo module paths are retained. No data or bundle identity changes.
"""
from pathlib import Path
import plistlib
import re
import sys

root = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("ios/TheThousandthChapter")
delegate = root / "AppDelegate.swift"
plist = root / "Info.plist"
source = delegate.read_text()
old = """#if os(iOS) || os(tvOS)
    window = UIWindow(frame: UIScreen.main.bounds)
    factory.startReactNative(
      withModuleName: "main",
      in: window,
      launchOptions: launchOptions)
#endif"""
# RNFirebase's monitored native build injects a strictly identified App Check
# factory block between the old UIWindow construction and React startup.
# Preserve the exact plugin-generated initialization in didFinishLaunching,
# before starting React in the scene. Do not accept arbitrary startup changes.
firebase_block = re.compile(
    r"// @generated begin @react-native-firebase/app-check - expo prebuild \(DO NOT MODIFY\) sync-[0-9a-f]{40}\n"
    r"RNFBAppCheckModule\.sharedInstance\(\)\n"
    r"    FirebaseApp\.configure\(\)\n"
    r"// @generated end @react-native-firebase/app-check\n"
)
blocks = list(firebase_block.finditer(source))
if blocks:
    assert len(blocks) == 1
    assert source.count("RNFBAppCheckModule.sharedInstance()") == 1
    assert source.count("FirebaseApp.configure()") == 1
    firebase_init = blocks[0].group()
    old = old.replace("    factory.startReactNative(", firebase_init + "    factory.startReactNative(")
else:
    assert "FirebaseApp.configure()" not in source and "RNFBAppCheckModule" not in source, "Unexpected Firebase startup shape."
    firebase_init = ""
assert source.count(old) == 1, "Expo delegate no longer has the expected pre-scene startup; inspect before releasing."
assert source.count("  var window: UIWindow?") == 1
source = source.replace("  var window: UIWindow?", "  var window: UIWindow?\n  var initialLaunchOptions: [UIApplication.LaunchOptionsKey: Any]?")
startup = """    // A UIWindow must belong to the session's UIWindowScene. Creating it
    // here without a scene triggers UIKit's iOS 27 startup trap.
    initialLaunchOptions = launchOptions"""
if firebase_init:
    startup = "#if os(iOS) || os(tvOS)\n" + firebase_init + "#endif\n" + startup
source = source.replace(old, startup)
if firebase_init:
    assert source.count(firebase_init) == 1
    assert source.index("RNFBAppCheckModule.sharedInstance()") < source.index("FirebaseApp.configure()") < source.index("return super.application(application, didFinishLaunchingWithOptions: launchOptions)")

anchor = "class ReactNativeDelegate: ExpoReactNativeFactoryDelegate {"
assert source.count(anchor) == 1
scene = """// UIKit resolves this exact Objective-C runtime class from Info.plist.
@objc(TTCSceneDelegate)
final class TTCSceneDelegate: UIResponder, UIWindowSceneDelegate {
  var window: UIWindow?
  private var app: AppDelegate? { UIApplication.shared.delegate as? AppDelegate }

  func scene(_ scene: UIScene, willConnectTo session: UISceneSession,
             options connectionOptions: UIScene.ConnectionOptions) {
    guard let scene = scene as? UIWindowScene,
          let app = app,
          let factory = app.reactNativeFactory else { return }
    // One session for the existing single-window app. Reconnection keeps the
    // running React and in-flight forms instead of constructing another root.
    if let existing = app.window, existing.rootViewController != nil {
      existing.windowScene = scene
      self.window = existing
      existing.makeKeyAndVisible()
      self.scene(scene, openURLContexts: connectionOptions.urlContexts)
      for activity in connectionOptions.userActivities { self.scene(scene, continue: activity) }
      return
    }
    var options = app.initialLaunchOptions ?? [:]
    if let context = connectionOptions.urlContexts.first {
      options[.url] = context.url
      if let sender = context.options.sourceApplication { options[.sourceApplication] = sender }
      if let annotation = context.options.annotation { options[.annotation] = annotation }
    }
    if let activity = connectionOptions.userActivities.first {
      options[.userActivityDictionary] = [
        "UIApplicationLaunchOptionsUserActivityTypeKey": activity.activityType,
        "UIApplicationLaunchOptionsUserActivityKey": activity
      ] as [String: Any]
    }
    if let response = connectionOptions.notificationResponse {
      options[.remoteNotification] = response.notification.request.content.userInfo
    }
    let window = UIWindow(windowScene: scene)
    self.window = window
    app.window = window
    app.initialLaunchOptions = nil
    factory.startReactNative(withModuleName: "main", in: window, launchOptions: options)
    // Expo and Google Sign-In continue to receive URL callbacks via the
    // original AppDelegate implementation, including a cold OAuth return.
    self.scene(scene, openURLContexts: connectionOptions.urlContexts)
    for activity in connectionOptions.userActivities { self.scene(scene, continue: activity) }
  }

  func scene(_ scene: UIScene, openURLContexts contexts: Set<UIOpenURLContext>) {
    guard let app = app else { return }
    for context in contexts {
      var options: [UIApplication.OpenURLOptionsKey: Any] = [.openInPlace: context.options.openInPlace]
      if let sender = context.options.sourceApplication { options[.sourceApplication] = sender }
      if let annotation = context.options.annotation { options[.annotation] = annotation }
      _ = app.application(UIApplication.shared, open: context.url, options: options)
    }
  }

  func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
    guard let app = app else { return }
    _ = app.application(UIApplication.shared, continue: userActivity, restorationHandler: { _ in })
  }

  // UIKit now sends scene rather than application lifecycle callbacks.
  // Forward to Expo's existing app-delegate subscriber mechanism.
  func sceneDidBecomeActive(_ scene: UIScene) { app?.applicationDidBecomeActive(UIApplication.shared) }
  func sceneWillResignActive(_ scene: UIScene) { app?.applicationWillResignActive(UIApplication.shared) }
  func sceneWillEnterForeground(_ scene: UIScene) { app?.applicationWillEnterForeground(UIApplication.shared) }
  func sceneDidEnterBackground(_ scene: UIScene) { app?.applicationDidEnterBackground(UIApplication.shared) }
}

"""
source = source.replace(anchor, scene + anchor)
manifest = dict(UIApplicationSupportsMultipleScenes=False, UISceneConfigurations={
    "UIWindowSceneSessionRoleApplication": [{
        "UISceneConfigurationName": "TTC Default Scene",
        "UISceneClassName": "UIWindowScene",
        "UISceneDelegateClassName": "TTCSceneDelegate",
    }]
})
info = plistlib.loads(plist.read_bytes())
assert "UIApplicationSceneManifest" not in info, "Unexpected pre-existing scene manifest: inspect before overriding."
info["UIApplicationSceneManifest"] = manifest
delegate.write_text(source)
with plist.open("wb") as f:
    plistlib.dump(info, f, sort_keys=False)
assert source.count("UIWindow(windowScene: scene)") == 1 and "UIWindow(frame: UIScreen.main.bounds)" not in source
assert source.count("factory.startReactNative(") == 1
print("PASS generated AppDelegate: single UIWindowScene, named delegate, original Expo factory, lifecycle and URL callbacks")
