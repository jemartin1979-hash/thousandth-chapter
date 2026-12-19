"""Exercise the release safeguards without connecting to Firebase."""
import importlib.util
import io
import os
import subprocess
import unittest
from unittest.mock import patch
from pathlib import Path
from urllib.error import HTTPError

spec = importlib.util.spec_from_file_location("rules", "scripts/check-beta-rules.py")
rules = importlib.util.module_from_spec(spec)
spec.loader.exec_module(rules)
legacy, target = (Path(path).read_text() for path in (rules.LEGACY, rules.TARGET))
release = dict(GITHUB_REPOSITORY="jemartin1979-hash/thousandth-chapter",
               GITHUB_REF="refs/heads/backend-release", GITHUB_EVENT_NAME="push")


@patch.dict(os.environ, release, clear=True)
class Rollout(unittest.TestCase):
    def test_reviewed_sources(self):
        rules.check_files()
        self.assertEqual(rules.classify(legacy.replace("\n","\r\n")), rules.LEGACY)
        self.assertEqual(rules.classify(target), rules.TARGET)
        with self.assertRaises(SystemExit):
            rules.classify(target.replace("activePaidCloudAccess(uid);", "true;"))

    def test_authentication_required(self):
        def deny(req, timeout):
            self.assertEqual(req.data, b'{"data":{}}')
            raise HTTPError(req.full_url, 403, "", {},
                            io.BytesIO(b'{"error":{"status":"PERMISSION_DENIED"}}'))
        with patch.object(rules, "urlopen", side_effect=deny) as request:
            rules.check_callables()
            self.assertEqual(request.call_count, 3)
        with patch.object(rules, "urlopen"):
            with self.assertRaises(SystemExit):
                rules.check_callables()

    def test_preflight_is_read_only(self):
        with patch.object(rules, "live_rules", side_effect=[legacy, target]), \
             patch.object(rules.subprocess, "run") as run:
            rules.preflight()
            rules.preflight()
            run.assert_called_once_with(["node", "scripts/verify-beta-grants.cjs"], check=True)

    def test_branch(self):
        for key in release:
            with patch.dict(os.environ, {key: "other"}), self.assertRaises(SystemExit):
                rules.rollout()

    def simulate(self, states, failure=None, stop=False):
        calls = []
        def command(cmd, check):
            self.assertTrue(check)
            calls.append(cmd)
            if failure in cmd:
                raise subprocess.CalledProcessError(1, cmd)
        with patch.object(rules, "live_rules", side_effect=states), \
             patch.object(rules, "check_callables", side_effect=lambda: calls.append(["probe"])), \
             patch.object(rules.subprocess, "run", side_effect=command):
            if stop:
                with self.assertRaises((SystemExit, subprocess.CalledProcessError)):
                    rules.rollout()
            else:
                rules.rollout()
        return calls

    def test_no_publish_if_changed_or_uncovered(self):
        self.assertEqual(self.simulate([target]), [["node", "scripts/verify-current-beta-access.cjs", "--allow-enabled"]])
        self.assertEqual(self.simulate(["unknown"], stop=True), [])
        for failure in ("scripts/verify-beta-grants.cjs", "--require-active", None):
            calls = self.simulate([legacy, "unknown"], failure, stop=True)
            self.assertFalse(any("deploy" in c for c in calls))

    def test_access_controls_upgrade(self):
        previous = Path(rules.PREVIOUS).read_text()
        self.assertEqual(rules.classify(previous), rules.PREVIOUS)
        self.assertIn("npx", [cmd[0] for cmd in self.simulate([previous, previous, target])])
        calls = self.simulate([previous, legacy, legacy], stop=True)
        self.assertFalse(any("deploy" in c for c in calls))

    def test_maintenance_upgrade_checks_current_accounts_not_original_beta_cohort(self):
        current = Path(rules.PRE_MAINTENANCE).read_text()
        calls = self.simulate([current, current, target])
        self.assertEqual([cmd[0] for cmd in calls], ["probe","node","npx","node"])
        self.assertEqual(calls[1], ["node","scripts/verify-current-beta-access.cjs"])
        self.assertEqual(calls[1], calls[-1])
        failed = self.simulate([current, current, target], "scripts/verify-current-beta-access.cjs", stop=True)
        self.assertFalse(any("deploy" in cmd for cmd in failed))
        changed = self.simulate([current, legacy, legacy], stop=True)
        self.assertFalse(any("deploy" in cmd for cmd in changed))

    def test_phase2_upgrade_recognizes_exact_previous_rules(self):
        current = Path(rules.PRE_PHASE2).read_text()
        self.assertEqual(rules.classify(current), rules.PRE_PHASE2)
        calls = self.simulate([current, current, target])
        self.assertEqual([cmd[0] for cmd in calls], ["probe", "node", "npx", "node"])
        self.assertEqual(calls[1], ["node", "scripts/verify-current-beta-access.cjs"])
        self.assertEqual(calls[1], calls[-1])
        changed = self.simulate([current, "unknown"], stop=True)
        self.assertFalse(any("deploy" in cmd for cmd in changed))

    def test_108_upgrade_checks_existing_grants_and_rechecks_live_hash(self):
        current = Path(rules.PRE_108).read_text()
        self.assertEqual(rules.classify(current), rules.PRE_108)
        calls = self.simulate([current, current, target])
        self.assertEqual([cmd[0] for cmd in calls], ["probe", "node", "npx", "node"])
        self.assertEqual(calls[1], ["node", "scripts/verify-current-beta-access.cjs"])
        self.assertEqual(calls[1], calls[-1])
        rejected = self.simulate([current, current, target], "scripts/verify-current-beta-access.cjs", stop=True)
        self.assertFalse(any("deploy" in cmd for cmd in rejected))
        changed = self.simulate([current, "unrecognized concurrent change"], stop=True)
        self.assertFalse(any("deploy" in cmd for cmd in changed))
        self.simulate([current, current, current], stop=True)
        with patch.dict(os.environ, {"GITHUB_REF": "refs/heads/review/backend-108-efficiency"}), \
             patch.object(rules, "live_rules") as live, patch.object(rules.subprocess, "run") as run:
            with self.assertRaises(SystemExit):
                rules.rollout()
            live.assert_not_called()
            run.assert_not_called()

    def test_108_source_tampering_is_not_accepted(self):
        original = Path.read_text
        for filename in (rules.PRE_108, rules.TARGET):
            def tampered(path, *args, **kwargs):
                source = original(path, *args, **kwargs)
                return source + "\n// unreviewed" if str(path) == filename else source
            with patch.object(Path, "read_text", tampered), self.assertRaisesRegex(SystemExit, "Unreviewed change"):
                rules.check_files()

    def test_publish_rules_only_and_confirm(self):
        calls = self.simulate([legacy, legacy, target])
        self.assertEqual([cmd[0] for cmd in calls], ["probe","node","node","npx","node"])
        self.assertIn("--require-active", calls[2])
        self.assertEqual(calls[1], ["node", "scripts/verify-beta-grants.cjs"])
        self.assertEqual(calls[1], calls[-1])
        self.assertEqual(calls[3][-6:], ["--project", rules.PROJECT, "--config",
                                         rules.CONFIG, "--only", "firestore:rules"])
        self.simulate([legacy, legacy, legacy], stop=True)


if __name__ == "__main__":
    unittest.main()
