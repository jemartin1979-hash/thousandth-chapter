"""Exercise the deployment command boundary without any cloud or network calls."""
import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parent.parent
SCRIPT = ROOT / "scripts/deploy-isolated-function.sh"
MOCK = """#!/usr/bin/env python3
import json, os, sys
from pathlib import Path
name = Path(sys.argv[0]).name
with open(os.environ['CALL_LOG'], 'a') as target:
    target.write(json.dumps([name, *sys.argv[1:]]) + '\\n')
if name == 'gcloud':
    print(os.environ.get('FUNCTION_STATE', 'ACTIVE'))
sys.exit(int(os.environ.get(name.upper() + '_EXIT', '0')))
"""


class DeployIsolatedFunction(unittest.TestCase):
    def execute(self, *arguments, **settings):
        with tempfile.TemporaryDirectory() as scratch:
            root = Path(scratch)
            for command in ("npm", "npx", "gcloud"):
                executable = root / command
                executable.write_text(MOCK)
                executable.chmod(0o700)
            log = root / "calls.jsonl"
            environment = dict(os.environ, PATH=str(root) + os.pathsep + os.environ["PATH"],
                               CALL_LOG=str(log), **settings)
            result = subprocess.run(["bash", str(SCRIPT), *arguments], cwd=ROOT,
                                    env=environment, text=True, capture_output=True)
            calls = [json.loads(line) for line in log.read_text().splitlines()] if log.exists() else []
        return result, calls

    def assert_target(self, argument, source, config, codebase, function):
        result, calls = self.execute(argument)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(calls, [
            ["npm", "ci", "--prefix", source],
            ["npx", "--yes", "firebase-tools@14", "deploy", "--non-interactive",
             "--project", "thousandth-chapter-dev", "--config", config,
             "--only", f"functions:{codebase}:{function}"],
            ["gcloud", "functions", "describe", function, "--gen2", "--region", "us-central1",
             "--project", "thousandth-chapter-dev", "--format=value(state)"],
        ])
        self.assertIn(f"Confirmed deployment: {function} is ACTIVE", result.stdout)
        configured = json.loads((ROOT / config).read_text())
        self.assertEqual(configured, {"functions": {
            "source": source, "codebase": codebase, "runtime": "nodejs22"
        }})

    def test_account_target_uses_only_its_isolated_codebase(self):
        self.assert_target("account-auth", "functions-account", "firebase.account.json",
                           "account-auth", "nativeAccountSession")

    def test_pricing_target_uses_only_its_isolated_codebase(self):
        self.assert_target("pricing", "functions-pricing", "firebase.pricing.json",
                           "pricing", "getReplacementQuote")

    def test_unknown_and_additional_targets_fail_before_running_external_commands(self):
        for arguments in ((), ("functions",), ("account-auth,pricing",), ("--force",),
                          ("account-auth", "pricing"), ("pricing", "--force")):
            with self.subTest(arguments=arguments):
                result, calls = self.execute(*arguments)
                self.assertEqual(result.returncode, 2)
                self.assertEqual(calls, [])

    def test_dependency_install_failure_does_not_deploy(self):
        result, calls = self.execute("account-auth", NPM_EXIT="7")
        self.assertEqual(result.returncode, 7)
        self.assertEqual([call[0] for call in calls], ["npm"])
        self.assertNotIn("Confirmed deployment:", result.stdout)

    def test_deploy_failure_does_not_report_availability(self):
        result, calls = self.execute("pricing", NPX_EXIT="8")
        self.assertEqual(result.returncode, 8)
        self.assertEqual([call[0] for call in calls], ["npm", "npx"])
        self.assertNotIn("Confirmed deployment:", result.stdout)

    def test_inactive_function_fails_verification(self):
        result, calls = self.execute("pricing", FUNCTION_STATE="FAILED")
        self.assertEqual(result.returncode, 1)
        self.assertEqual([call[0] for call in calls], ["npm", "npx", "gcloud"])
        self.assertNotIn("Confirmed deployment:", result.stdout)

    def test_denied_status_read_is_not_treated_as_availability(self):
        result, _ = self.execute("account-auth", GCLOUD_EXIT="9")
        self.assertEqual(result.returncode, 9)
        self.assertNotIn("Confirmed deployment:", result.stdout)


if __name__ == "__main__":
    unittest.main()
