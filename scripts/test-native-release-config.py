"""Regression tests for native project preparation before signed builds."""
import re
import textwrap
from pathlib import Path
from xml.etree import ElementTree as ET

android = Path('scripts/configure-play-android.py').read_text()
start = android.index('    # Enforce adjustResize')
end = android.index("    assert '</application>' in s", start)
patch = textwrap.dedent(android[start:end])
ns = 'http://schemas.android.com/apk/res/android'
for attribute in ('', ' android:windowSoftInputMode="adjustPan"'):
    original = f'<manifest xmlns:android="{ns}"><application><activity android:name=".MainActivity"{attribute}/></application></manifest>'
    env = {'s': original, 're': re}
    exec(patch, env)
    node = ET.fromstring(env['s']).find('./application/activity')
    assert node.attrib['{'+ns+'}windowSoftInputMode'] == 'adjustResize'
    assert node.attrib['{'+ns+'}name'] == '.MainActivity'

ios = Path('scripts/configure-ios-testflight.py').read_text()
start = ios.index('# Xcode 27 rejects')
end = ios.index('podfile.write_text(s)', start)
patch = ios[start:end]
for hook in ('  assertDeploymentTarget(installer)\n', ''):
    env = {'s': 'platform :ios, \'15.0\'\npost_install do |installer|\n' + hook + 'end\n', 're': re}
    exec(patch, env)
    result = env['s']
    assert result.count('post_install do |installer|') == 1
    assert "config.build_settings['IPHONEOS_DEPLOYMENT_TARGET'] = '15.0'" in result
    if hook:
        assert result.index(hook) < result.index('installer.pods_project.targets.each')
print('PASS: manifest keyboard setting with and without existing attribute; CocoaPods minimum target preserves existing hook')

# Guard the restored scene manifest and actual native window setup.
scene_start = ios.index("info['UIApplicationSceneManifest'] =")
scene_end = ios.index('p.write_bytes(plistlib.dumps(info))', scene_start)
scene_info = {}
exec(ios[scene_start:scene_end], {'info': scene_info})
roles = scene_info['UIApplicationSceneManifest']['UISceneConfigurations']['UIWindowSceneSessionRoleApplication']
assert roles[0]['UISceneDelegateClassName'] == '$(PRODUCT_MODULE_NAME).TTCSceneDelegate'
for fragment in ('class TTCSceneDelegate:', 'UIWindow(windowScene: windowScene)', 'instantiateInitialViewController()', 'appWindow.makeKeyAndVisible()'):
    assert fragment in ios, fragment
print('PASS: native iPad scene manifest and Capacitor window wiring')
