"""Generate provider configuration without storing or changing credentials."""
import os
import re
from pathlib import Path
from xml.etree import ElementTree as ET
from android_manifest_privacy import configure_manifest_privacy


def facebook_config(environ=None):
    environ = os.environ if environ is None else environ
    app_id = environ.get('TTC_FACEBOOK_APP_ID', '').strip()
    client_token = environ.get('TTC_FACEBOOK_CLIENT_TOKEN', '').strip()
    if not re.fullmatch(r'[0-9]{5,30}', app_id):
        raise ValueError('Configure TTC_FACEBOOK_APP_ID for the existing approved Meta app before building v1.21.0.')
    if not re.fullmatch(r'[A-Za-z0-9_-]{16,256}', client_token):
        raise ValueError('Configure TTC_FACEBOOK_CLIENT_TOKEN for the same Meta app before building v1.21.0. Never use the app secret in a client build.')
    return app_id, client_token


def configure_android_facebook(root=Path('android'), environ=None):
    app_id, client_token = facebook_config(environ)
    variables = root / 'variables.gradle'
    source = variables.read_text()
    if re.search(r'\brgcfaIncludeFacebook\s*=', source):
        source = re.sub(r'\brgcfaIncludeFacebook\s*=\s*\w+', 'rgcfaIncludeFacebook = true', source)
    else:
        source += '\next { rgcfaIncludeFacebook = true }\n'
    variables.write_text(source)
    resources = root / 'app/src/main/res/values/ttc_auth.xml'
    resources.parent.mkdir(parents=True, exist_ok=True)
    doc = ET.Element('resources')
    for name, value in [('facebook_app_id', app_id), ('fb_login_protocol_scheme', 'fb' + app_id), ('facebook_client_token', client_token)]:
        ET.SubElement(doc, 'string', {'name': name, 'translatable': 'false'}).text = value
    ET.ElementTree(doc).write(resources, encoding='utf-8', xml_declaration=True)
    manifest = root / 'app/src/main/AndroidManifest.xml'
    source = manifest.read_text()
    assert 'com.facebook.sdk.ApplicationId' not in source, 'Facebook manifest configuration already exists; review it before replacing.'
    assert '</application>' in source
    source = source.replace('</application>', '''
        <meta-data android:name="com.facebook.sdk.ApplicationId" android:value="@string/facebook_app_id" />
        <meta-data android:name="com.facebook.sdk.ClientToken" android:value="@string/facebook_client_token" />
        <meta-data android:name="com.facebook.sdk.AutoLogAppEventsEnabled" android:value="false" />
        <meta-data android:name="com.facebook.sdk.AdvertiserIDCollectionEnabled" android:value="false" />
        <activity android:name="com.facebook.FacebookActivity" android:configChanges="keyboard|keyboardHidden|screenLayout|screenSize|orientation" android:label="@string/app_name" />
        <activity android:name="com.facebook.CustomTabActivity" android:exported="true">
            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="@string/fb_login_protocol_scheme" />
            </intent-filter>
        </activity>
    </application>''')
    manifest.write_text(configure_manifest_privacy(source))


def configure_ios_facebook(info, environ=None):
    app_id, client_token = facebook_config(environ)
    info.update({
        'FacebookAppID': app_id,
        'FacebookClientToken': client_token,
        'FacebookDisplayName': 'The Thousandth Chapter',
        'FacebookAutoLogAppEventsEnabled': False,
        'FacebookAdvertiserIDCollectionEnabled': False,
    })
    schemes = info.setdefault('CFBundleURLTypes', [])
    if not any('fb' + app_id in entry.get('CFBundleURLSchemes', []) for entry in schemes):
        schemes.append({'CFBundleTypeRole': 'Editor', 'CFBundleURLSchemes': ['fb' + app_id]})
    queries = info.setdefault('LSApplicationQueriesSchemes', [])
    for scheme in ['fbapi', 'fb-messenger-share-api', 'fbauth2', 'fbshareextension']:
        if scheme not in queries:
            queries.append(scheme)
