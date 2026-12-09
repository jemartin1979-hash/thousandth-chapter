"""Read-only App Store profile preflight; never prints signing material."""
import argparse
import base64
from datetime import datetime, timezone
import os
from pathlib import Path
import plistlib
import subprocess
import tempfile


def validate_profile(profile, expected_team, now=None):
    now = now or datetime.now(timezone.utc)
    entitlements = profile.get('Entitlements', {})
    identifier = entitlements.get('application-identifier', '')
    if not expected_team or identifier != expected_team + '.com.thethousandthchapter.app':
        raise ValueError('The existing profile does not match the expected Apple team and application identifier.')
    if entitlements.get('aps-environment') != 'production':
        raise ValueError('The existing App Store profile does not authorize production Push Notifications.')
    if 'Default' not in entitlements.get('com.apple.developer.applesignin', []):
        raise ValueError('Sign In With Apple is absent from the existing provisioning profile. The account holder must enable the capability and supply an updated App Store profile before release.')
    expiration = profile.get('ExpirationDate')
    if not isinstance(expiration, datetime):
        raise ValueError('The provisioning profile has no valid expiration date.')
    if expiration.tzinfo is None:
        expiration = expiration.replace(tzinfo=timezone.utc)
    if expiration <= now:
        raise ValueError('The existing provisioning profile has expired.')
    if entitlements.get('get-task-allow') is not False or profile.get('ProvisionsAllDevices') or profile.get('ProvisionedDevices'):
        raise ValueError('An App Store distribution profile is required for TestFlight.')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--plist', type=Path, help='An already decoded provisioning plist from the signing stage.')
    args = parser.parse_args()
    if args.plist:
        profile = plistlib.loads(args.plist.read_bytes())
    else:
        encoded = os.environ.get('PROFILE', '')
        if not encoded:
            raise ValueError('TTC_IOS_PROFILE_BASE64 is missing. The existing signing profile is required for this preflight.')
        try:
            data = base64.b64decode(''.join(encoded.split()), validate=True)
        except (ValueError, base64.binascii.Error):
            raise ValueError('The existing provisioning profile could not be decoded.') from None
        with tempfile.TemporaryDirectory(prefix='ttc-profile-check-') as folder:
            path = Path(folder) / 'profile.mobileprovision'
            path.write_bytes(data)
            path.chmod(0o600)
            decoded = subprocess.run(['security', 'cms', '-D', '-i', str(path)], capture_output=True)
            if decoded.returncode:
                raise ValueError('The existing provisioning profile could not be read by Apple security tools.')
            profile = plistlib.loads(decoded.stdout)
    validate_profile(profile, os.environ.get('APPLE_TEAM_ID', ''))
    print('PASS: Current App Store profile matches the app and authorizes Push Notifications and Sign In With Apple.')


if __name__ == '__main__':
    try:
        main()
    except (ValueError, OSError, plistlib.InvalidFileException) as error:
        raise SystemExit('::error::' + str(error)) from None
