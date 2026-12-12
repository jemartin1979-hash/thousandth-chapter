"""Configure the generated iOS target for all sign-in methods and TestFlight."""
import json
import os
import plistlib
import re
from pathlib import Path
from native_auth_config import configure_ios_facebook

root = Path('ios/App')
app = root / 'App'
version = json.loads(Path('package.json').read_text())['version']
base = int(''.join(f'{int(x):02d}' for x in version.split('.')))
build = os.environ.get('TTC_IOS_BUILD_NUMBER', str(base))
assert build.isdigit() and int(build) > 0
p = app / 'Info.plist'
info = plistlib.loads(p.read_bytes())
info.update({
    'CFBundleDisplayName': 'The Thousandth Chapter',
    'FirebaseMessagingAutoInitEnabled': False,
    'NSPhotoLibraryAddUsageDescription': 'Allow camera photos to be saved to Photos if you choose.',
    'NSCameraUsageDescription': 'Scan ISBN barcodes and take photos of book covers and signed pages.',
    'NSPhotoLibraryUsageDescription': 'Choose book cover and signature photographs for your personal library.',
})
configure_ios_facebook(info)
# Account holder confirmed the current App Store Connect answer is 'None of
# the algorithms mentioned above'. Reassess whenever cryptography or dependencies change.
export_exempt = os.environ.get('TTC_IOS_EXPORT_EXEMPT', 'true')
assert export_exempt in ('true', 'false'), 'Invalid export compliance setting'
if export_exempt == 'true':
    info['ITSAppUsesNonExemptEncryption'] = False
else:
    info.pop('ITSAppUsesNonExemptEncryption', None)
google = app / 'GoogleService-Info.plist'
if google.exists():
    cfg = plistlib.loads(google.read_bytes())
    assert cfg.get('PROJECT_ID') == 'thousandth-chapter-dev', 'Unexpected Firebase project'
    assert cfg.get('BUNDLE_ID') == 'com.thethousandthchapter.app', 'Unexpected iOS bundle ID'
    assert cfg.get('CLIENT_ID') and cfg.get('REVERSED_CLIENT_ID'), 'Download the updated Firebase plist after enabling Google sign-in'
    schemes = info.setdefault('CFBundleURLTypes', [])
    schemes.append({'CFBundleTypeRole': 'Editor', 'CFBundleURLSchemes': [cfg['REVERSED_CLIENT_ID']]})
    info['GIDClientID'] = cfg['CLIENT_ID']
if os.environ.get('TTC_IOS_TESTFLIGHT') == 'true':
    queries = info.setdefault('LSApplicationQueriesSchemes', [])
    if 'itms-beta' not in queries: queries.append('itms-beta')
info['UIApplicationSceneManifest'] = {
    'UIApplicationSupportsMultipleScenes': False,
    'UISceneConfigurations': {
        'UIWindowSceneSessionRoleApplication': [{
            'UISceneConfigurationName': 'Default Configuration',
            'UISceneDelegateClassName': '$(PRODUCT_MODULE_NAME).TTCSceneDelegate',
        }]
    },
}
p.write_bytes(plistlib.dumps(info))
project = root / 'App.xcodeproj/project.pbxproj'
s = project.read_text()
for key, val in [('MARKETING_VERSION', version), ('CURRENT_PROJECT_VERSION', build), ('IPHONEOS_DEPLOYMENT_TARGET', '15.0')]:
    s, n = re.subn(r'\b' + key + r' = [^;]+;', f'{key} = {val};', s)
    assert n, f'Missing {key}'
# Assign push entitlement to the generated App target; simulator is unsigned.
entitlements = app / 'App.entitlements'
entitlements.write_bytes(plistlib.dumps({'aps-environment': 'production', 'com.apple.developer.applesignin': ['Default']}))
# Filesystem exports read timestamps only within the private app container.
privacy_path = app / 'PrivacyInfo.xcprivacy'
privacy = plistlib.loads(privacy_path.read_bytes()) if privacy_path.exists() else {}
api_types = privacy.setdefault('NSPrivacyAccessedAPITypes', [])
category = 'NSPrivacyAccessedAPICategoryFileTimestamp'
entry = next((value for value in api_types if value.get('NSPrivacyAccessedAPIType') == category), None)
if entry is None:
    entry = {'NSPrivacyAccessedAPIType': category, 'NSPrivacyAccessedAPITypeReasons': []}
    api_types.append(entry)
if 'C617.1' not in entry['NSPrivacyAccessedAPITypeReasons']:
    entry['NSPrivacyAccessedAPITypeReasons'].append('C617.1')
privacy_path.write_bytes(plistlib.dumps(privacy))
s, n = re.subn(r'(\bPRODUCT_BUNDLE_IDENTIFIER = "?com\.thethousandthchapter\.app"?;)', r'\1\n\t\t\t\tCODE_SIGN_ENTITLEMENTS = App/App.entitlements;', s)
assert n, 'Missing application target bundle identifier'
project.write_text(s)
# Capacitor v7 uses CocoaPods; each social SDK is an opt-in subspec.
podfile = root / 'Podfile'
s = podfile.read_text()
marker = '  capacitor_pods'
assert marker in s, 'Unexpected Capacitor Podfile'
s = re.sub(r"platform :ios, '[^']+'", "platform :ios, '15.0'", s)
s = s.replace(marker, marker + "\n  pod 'CapacitorFirebaseAuthentication/Google', :path => '../../node_modules/@capacitor-firebase/authentication'\n  pod 'CapacitorFirebaseAuthentication/Facebook', :path => '../../node_modules/@capacitor-firebase/authentication'", 1)
# Xcode 27 rejects pod deployment targets below iOS 15. Preserve higher
# dependency targets, and keep the application minimum unchanged at iOS 15.
post_install = r'(?m)^(\s*post_install do \|installer\|[ \t]*\n)'
floor = """  installer.pods_project.targets.each do |target|
    target.build_configurations.each do |config|
      value = config.build_settings['IPHONEOS_DEPLOYMENT_TARGET']
      if value.nil? || Gem::Version.new(value) < Gem::Version.new('15.0')
        config.build_settings['IPHONEOS_DEPLOYMENT_TARGET'] = '15.0'
      end
    end
  end
"""
# Run after Capacitor's existing post-install hook rather than replacing it.
marker = re.search(r'(?m)^([ \t]*assertDeploymentTarget\(installer\)[ \t]*\n)', s)
if marker:
    s = s[:marker.end()] + floor + s[marker.end():]
else:
    s, count = re.subn(post_install, lambda m: m.group(1) + floor, s, count=1)
    assert count == 1, 'Unexpected Capacitor Podfile post_install hook'
podfile.write_text(s)
delegate = app / 'AppDelegate.swift'
s = delegate.read_text()
if 'import FirebaseCore' not in s:
    s = s.replace('import Capacitor', 'import Capacitor\nimport FirebaseCore', 1)
if 'import FBSDKCoreKit' not in s:
    s = s.replace('import Capacitor', 'import Capacitor\nimport FBSDKCoreKit', 1)
# The Firebase configuration is only available for the registered app. Never
# fabricate a firebase project or credentials for the compile-only build.
marker = '        return true'
assert marker in s
s = s.replace(marker, '''        ApplicationDelegate.shared.application(application, didFinishLaunchingWithOptions: launchOptions)
        if FirebaseApp.app() == nil, Bundle.main.path(forResource: "GoogleService-Info", ofType: "plist") != nil {
            FirebaseApp.configure()
        }
''' + marker, 1)
# Capawesome Firebase Messaging hooks.
marker = '    func application(_ app: UIApplication, open url: URL'
assert marker in s, 'Unexpected generated AppDelegate'
s = s.replace(marker, """    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
        NotificationCenter.default.post(name: .capacitorDidRegisterForRemoteNotifications, object: deviceToken)
    }

    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        NotificationCenter.default.post(name: .capacitorDidFailToRegisterForRemoteNotifications, object: error)
    }

    func application(_ application: UIApplication, didReceiveRemoteNotification userInfo: [AnyHashable: Any], fetchCompletionHandler completionHandler: @escaping (UIBackgroundFetchResult) -> Void) {
        NotificationCenter.default.post(name: Notification.Name("didReceiveRemoteNotification"), object: completionHandler, userInfo: userInfo)
    }

""" + marker, 1)
# Preserve Capacitor's callback for Google and other native plugins.
callback = '        return ApplicationDelegateProxy.shared.application(app, open: url, options: options)'
assert callback in s, 'Unexpected generated URL callback'
s = s.replace(callback, '        if ApplicationDelegate.shared.application(app, open: url, sourceApplication: options[.sourceApplication] as? String, annotation: options[.annotation]) {\n            return true\n        }\n' + callback, 1)
if 'class TTCSceneDelegate:' not in s:
    s += "\n// UIScene lifecycle. This is intentionally compiled in AppDelegate.swift so\n// fresh Capacitor-generated projects need no additional Xcode source phase.\n@available(iOS 13.0, *)\nclass TTCSceneDelegate: UIResponder, UIWindowSceneDelegate {\n    var window: UIWindow?\n\n    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {\n        guard let windowScene = scene as? UIWindowScene else { return }\n        let storyboard = UIStoryboard(name: \"Main\", bundle: nil)\n        guard let rootController = storyboard.instantiateInitialViewController() else {\n            assertionFailure(\"Capacitor Main storyboard has no root view controller\")\n            return\n        }\n        let appWindow = UIWindow(windowScene: windowScene)\n        appWindow.rootViewController = rootController\n        self.window = appWindow\n        appWindow.makeKeyAndVisible()\n    }\n\n    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {\n        for context in URLContexts {\n            _ = ApplicationDelegateProxy.shared.application(\n                UIApplication.shared, open: context.url, options: [:]\n            )\n        }\n    }\n}\n"
delegate.write_text(s)
from install_ios_billing import install_billing
install_billing(app)
print(f'iOS version {version}, build {build}; Firebase configuration present: {google.exists()}')
