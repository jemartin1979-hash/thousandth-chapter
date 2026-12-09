"""Verify the actual merged Release manifest without provider secrets or signing."""
import sys
from pathlib import Path
from android_manifest_privacy import release_manifest_path, validate_merged_manifest

if len(sys.argv) > 2:
    raise ValueError('Pass at most one merged Android manifest path.')
path = Path(sys.argv[1]) if len(sys.argv) == 2 else release_manifest_path()
validate_merged_manifest(path)
print('PASS: merged Release manifest excludes advertising permissions/configuration and disables Facebook collection.')
