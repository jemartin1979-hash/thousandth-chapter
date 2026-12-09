"""Reject a Play bundle if its embedded app files differ from the staged build."""
import json
import sys
import zipfile
from pathlib import Path

bundle = Path(sys.argv[1])
dist = Path("dist")
version = json.loads(Path("package.json").read_text())["version"]
with zipfile.ZipFile(bundle) as archive:
    for name in ("app.js", "style.css", "index.html", "sw.js", "manifest.json", "update-policy.json"):
        embedded = archive.read("base/assets/public/" + name)
        assert embedded == (dist / name).read_bytes(), f"Packaged {name} differs from staged build"
    source = archive.read("base/assets/public/app.js").decode()
    assert f"const nativeUpdateVersion='{version}';" in source
    assert "const playDistribution=true;" in source
print(f"PASS: signed-release input bundle contains the exact v{version} staged app assets.")
