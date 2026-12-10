"""Keep Facebook's advertising declarations out of the login-only Android app."""
from pathlib import Path
from xml.etree import ElementTree as ET

ANDROID = '{http://schemas.android.com/apk/res/android}'
TOOLS = '{http://schemas.android.com/tools}'
AD_PERMISSIONS = (
    'com.google.android.gms.permission.AD_ID',
    'android.permission.ACCESS_ADSERVICES_ATTRIBUTION',
    'android.permission.ACCESS_ADSERVICES_AD_ID',
    'android.permission.ACCESS_ADSERVICES_CUSTOM_AUDIENCE',
)
AD_APPLICATION_ENTRIES = (
    ('property', 'android.adservices.AD_SERVICES_CONFIG'),
    ('uses-library', 'android.ext.adservices'),
)
DISABLED_FACEBOOK_FLAGS = (
    'com.facebook.sdk.AutoLogAppEventsEnabled',
    'com.facebook.sdk.AdvertiserIDCollectionEnabled',
)


def configure_manifest_privacy(source):
    """Remove only ad-related SDK declarations during Android manifest merging."""
    ET.register_namespace('android', ANDROID[1:-1])
    ET.register_namespace('tools', TOOLS[1:-1])
    parser = ET.XMLParser(target=ET.TreeBuilder(insert_comments=True))
    manifest = ET.fromstring(source, parser=parser)
    if manifest.tag != 'manifest':
        raise ValueError('Expected an Android manifest.')
    application = manifest.find('application')
    if application is None:
        raise ValueError('Android application configuration is missing.')
    for name in AD_PERMISSIONS:
        for entry in list(manifest):
            if entry.tag in ('uses-permission', 'uses-permission-sdk-23', 'uses-permission-sdk-m') and entry.get(ANDROID + 'name') == name:
                manifest.remove(entry)
        ET.SubElement(manifest, 'uses-permission', {
            ANDROID + 'name': name,
            TOOLS + 'node': 'remove',
        })
    for tag, name in AD_APPLICATION_ENTRIES:
        for entry in list(application.findall(tag)):
            if entry.get(ANDROID + 'name') == name:
                application.remove(entry)
        ET.SubElement(application, tag, {
            ANDROID + 'name': name,
            TOOLS + 'node': 'remove',
        })
    return ET.tostring(manifest, encoding='unicode') + '\n'


def validate_merged_manifest(path, expected_package='com.thethousandthchapter.app'):
    """Check the real package-stage manifest, after all library manifests merge."""
    manifest = ET.parse(path).getroot()
    if manifest.tag != 'manifest' or manifest.get('package') != expected_package:
        raise ValueError('Merged Android manifest does not identify the expected app.')
    for entry in manifest:
        if entry.tag in ('uses-permission', 'uses-permission-sdk-23', 'uses-permission-sdk-m') and entry.get(ANDROID + 'name') in AD_PERMISSIONS:
            raise ValueError('Advertising permission survived manifest merging: ' + entry.get(ANDROID + 'name'))
    application = manifest.find('application')
    if application is None:
        raise ValueError('Merged Android application configuration is missing.')
    for tag, name in AD_APPLICATION_ENTRIES:
        if any(entry.get(ANDROID + 'name') == name for entry in application.findall(tag)):
            raise ValueError('Advertising configuration survived manifest merging: ' + name)
    for name in DISABLED_FACEBOOK_FLAGS:
        entries = [entry for entry in application.findall('meta-data') if entry.get(ANDROID + 'name') == name]
        if len(entries) != 1 or entries[0].get(ANDROID + 'value') != 'false':
            raise ValueError('Merged Android manifest must disable ' + name)


def release_manifest_path(app_root=Path('android/app')):
    """Fail closed if AGP's package-stage Release manifest is absent or ambiguous."""
    directory = app_root / 'build/intermediates/packaged_manifests/release'
    paths = list(directory.glob('*/AndroidManifest.xml'))
    direct = directory / 'AndroidManifest.xml'
    if direct.is_file():
        paths.append(direct)
    if len(paths) != 1:
        raise ValueError('Expected exactly one package-stage Release AndroidManifest.xml; found ' + str(len(paths)))
    return paths[0]
