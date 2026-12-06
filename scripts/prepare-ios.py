"""Run only in an isolated iOS build checkout, prior to cap add."""
import json
from pathlib import Path

p = Path('capacitor.config.json')
data = json.loads(p.read_text())
data.update(appId='com.thethousandthchapter.app', appName='The Thousandth Chapter')
p.write_text(json.dumps(data, indent=2) + '\n')
