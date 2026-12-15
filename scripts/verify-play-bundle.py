"""Reject a Play bundle if its embedded app files differ from the staged build."""
import json
import sys
import zipfile
from pathlib import Path
from android_manifest_privacy import release_manifest_path, validate_merged_manifest

bundle = Path(sys.argv[1])
validate_merged_manifest(release_manifest_path())
dist = Path("dist")
version = json.loads(Path("package.json").read_text())["version"]
with zipfile.ZipFile(bundle) as archive:
    for name in ("app.js", "style.css", "index.html", "sw.js", "manifest.json", "update-policy.json"):
        embedded = archive.read("base/assets/public/" + name)
        assert embedded == (dist / name).read_bytes(), f"Packaged {name} differs from staged build"
    source = archive.read("base/assets/public/app.js").decode()
    assert f"const nativeUpdateVersion='{version}';" in source
    assert "const playDistribution=true;" in source
    if version in ("1.23.1","1.23.2","1.23.3","1.23.4","1.23.5","1.23.6","1.24.0","1.24.1","1.24.2","1.24.3","1.24.4"):
        assert "const storePurchasesEnabled=false;" in source, "Unexpected checkout in tester bundle"
        assert not any(name.endswith(".storekit") for name in archive.namelist())
print(f"PASS: release input bundle contains the exact v{version} staged app assets; its merged manifest excludes advertising permissions/configuration.")
