"""Check selection across skipped, failed and independently successful deployments."""
from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path
import os
import subprocess
import tempfile
import unittest
from unittest.mock import patch

spec = spec_from_file_location("select_backend_changes", Path(__file__).with_name("select-backend-changes.py"))
selector = module_from_spec(spec)
spec.loader.exec_module(selector)
WORKFLOW = (Path(__file__).resolve().parents[1]/'.github/workflows/firebase-functions.yml').read_text()


class Deployments(unittest.TestCase):
    def test_skipped_steps_do_not_advance_baseline(self):
        def get(path):
            if "/workflows/" in path:
                return {"workflow_runs": [dict(id=n, head_branch="backend-release", conclusion="success",
                                               head_sha=str(n) * 40) for n in (4, 3, 2, 1)]}
            number = int(path.split("/")[-2])
            names = ["Deploy affected mail functions with their existing secret bindings",
                     "Deploy beta management and push functions"]
            statuses = {4: ["skipped", "skipped"], 3: ["success", "skipped"],
                        2: ["skipped", "success"], 1: ["success", "success"]}[number]
            steps = [dict(name=n, conclusion=s) for n, s in zip(names, statuses)]
            return {"jobs": [dict(name="deploy", conclusion="success", steps=steps)]}
        self.assertEqual(selector.deployed_revisions("owner/repo", get),
                         {"functions": "3" * 40, "functions-push": "2" * 40})

    def test_isolated_success_survives_later_failure_without_advancing_legacy_baselines(self):
        steps = {
            6: [("Deploy isolated account session callable", "success"),
                ("Deploy isolated replacement quote callable", "failure"),
                ("Deploy beta enrollment and notification functions", "success")],
            5: [("Deploy isolated account session callable", "skipped"),
                ("Deploy isolated replacement quote callable", "skipped")],
            4: [("Deploy affected mail functions with their existing secret bindings", "success")],
            3: [("Deploy isolated replacement quote callable", "success")],
            2: [("Deploy beta enrollment and notification functions", "success")],
        }
        def get(path):
            if "/workflows/" in path:
                self.assertIn("status=completed", path)
                return {"workflow_runs": [
                    dict(id=n, head_branch="backend-release", status="completed",
                         conclusion="failure" if n == 6 else "success", head_sha=str(n) * 40)
                    for n in steps
                ]}
            number = int(path.split("/")[-2])
            return {"jobs": [dict(name="deploy", conclusion="failure" if number == 6 else "success",
                                 steps=[dict(name=n, conclusion=s) for n, s in steps[number]])]}
        self.assertEqual(selector.deployed_revisions("owner/repo", get), {
            "functions-account": "6" * 40,
            "functions-pricing": "3" * 40,
            "functions": "4" * 40,
            "functions-push": "2" * 40,
        })

    def test_wrong_branch_running_or_verification_job_never_becomes_baseline(self):
        def get(path):
            if "/workflows/" in path:
                return {"workflow_runs": [
                    dict(id=3, head_branch="work-v1.21.0", status="completed",
                         conclusion="success", head_sha="3" * 40),
                    dict(id=2, head_branch="backend-release", status="in_progress",
                         conclusion=None, head_sha="2" * 40),
                    dict(id=1, head_branch="backend-release", status="completed",
                         conclusion="success", head_sha="1" * 40),
                ]}
            self.assertIn("/runs/1/jobs", path)
            return {"jobs": [dict(name="verify", conclusion="success", steps=[
                dict(name="Deploy isolated account session callable", conclusion="success")
            ])]}
        self.assertEqual(selector.deployed_revisions("owner/repo", get), {})

    def test_invalid_revision_fails_closed(self):
        def get(_):
            return {"workflow_runs": [dict(id=1, head_branch="backend-release",
                                           conclusion="success", head_sha="not-a-sha")]}
        with self.assertRaisesRegex(ValueError, "Unexpected backend release revision"):
            selector.deployed_revisions("owner/repo", get)

    def test_recent_failures_do_not_hide_existing_successful_legacy_baselines(self):
        def get(path):
            if "/workflows/" in path:
                failed = "status=completed" in path
                return {"workflow_runs": [dict(id=2 if failed else 1, head_branch="backend-release",
                                               conclusion="failure" if failed else "success",
                                               head_sha=("2" if failed else "1") * 40)]}
            if "/runs/2/jobs" in path:
                return {"jobs": [dict(name="deploy", conclusion="failure", steps=[])]}
            return {"jobs": [dict(name="deploy", conclusion="success", steps=[
                dict(name="Deploy affected mail functions with their existing secret bindings",
                     conclusion="success"),
                dict(name="Deploy beta enrollment and notification functions", conclusion="success"),
            ])]}
        self.assertEqual(selector.deployed_revisions("owner/repo", get),
                         {"functions": "1" * 40, "functions-push": "1" * 40})


class SourceSelection(unittest.TestCase):
    def setUp(self):
        self.scratch = tempfile.TemporaryDirectory()
        self.addCleanup(self.scratch.cleanup)
        self.root = Path(self.scratch.name)
        self.previous_cwd = Path.cwd()
        os.chdir(self.root)
        self.addCleanup(os.chdir, self.previous_cwd)
        self.git("init", "--quiet")
        self.git("config", "user.name", "Selector test")
        self.git("config", "user.email", "selector@example.invalid")
        for path in ("functions/index.js", "functions-push/index.js",
                     "functions-account/index.js", "functions-pricing/index.js",
                     "firebase.account.json", "firebase.pricing.json",
                     "scripts/deploy-isolated-function.sh", "scripts/update-invitation-source.py",
                     "scripts/test-native-account-session.cjs",
                     "scripts/test-replacement-quote.cjs", ".github/workflows/firebase-functions.yml"):
            target = Path(path)
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_text("initial\n")
        Path('functions/package.json').write_text('{"name":"mail-test","scripts":{"test":"node test.cjs"}}\n')
        self.commit()
        self.base = self.git("rev-parse", "HEAD").strip()
        self.revisions = dict.fromkeys(selector.DEPLOY_STEPS, self.base)

    def git(self, *args):
        return subprocess.check_output(["git", *args], text=True)

    def commit(self):
        self.git("add", "-A")
        self.git("commit", "--quiet", "-m", "Test source selection")

    def change(self, *paths):
        for path in paths:
            with Path(path).open("a") as target:
                target.write("changed\n")
        self.commit()

    def assert_selected(self, *expected):
        actual = selector.select_codebases(self.revisions)
        self.assertEqual({unit for unit, selected in actual.items() if selected}, set(expected))

    def test_account_source_selects_only_account(self):
        self.change("functions-account/index.js")
        self.assert_selected("functions-account")

    def test_account_config_selects_only_account(self):
        self.change("firebase.account.json")
        self.assert_selected("functions-account")

    def test_pricing_source_and_config_select_only_pricing(self):
        self.change("functions-pricing/index.js", "firebase.pricing.json")
        self.assert_selected("functions-pricing")

    def test_shared_deployment_helper_selects_both_isolated_codebases(self):
        self.change("scripts/deploy-isolated-function.sh")
        self.assert_selected("functions-account", "functions-pricing")

    def selected_mail_functions(self):
        # Execute the real workflow's read-only selection prefix, stopping before
        # capture/deploy. This checks the shell paths instead of duplicating them.
        lines = WORKFLOW.splitlines()
        start = next(i for i,line in enumerate(lines) if line.startswith('          for name in libraryConnections '))
        end = next(i for i in range(start,len(lines)) if lines[i].startswith('            baseline='))
        script = '\n'.join(line[10:] for line in lines[start:end])
        script = script.replace('${{ github.event_name }}','push')
        script += '\n  printf "SELECTED:%s\\n" "$name"\ndone\n'
        output = subprocess.check_output(['bash','-euo','pipefail','-c',script], text=True,
                                         env={**os.environ,'BEFORE':self.base})
        return [line.removeprefix('SELECTED:') for line in output.splitlines() if line.startswith('SELECTED:')]

    def test_mail_helper_change_selects_only_existing_account_approval_trigger(self):
        self.change('scripts/update-invitation-source.py')
        self.assert_selected('functions')
        self.assertEqual(self.selected_mail_functions(), ['notifyAccountApproval'])

    def test_unchanged_mail_source_does_not_redeploy_any_endpoint(self):
        self.assert_selected()
        self.assertEqual(self.selected_mail_functions(), [])

    def test_shared_mail_source_change_preserves_all_existing_targets(self):
        self.change('functions/index.js')
        self.assert_selected('functions')
        self.assertEqual(self.selected_mail_functions(),
                         ['libraryConnections','submitFeedback','notifyAdminIssue','sendInvitation','sendAccountEmail','notifyAccessRequest','notifyAccountApproval','notifyInvitationResponse','notifyAdminEmailLimit'])

    def test_verification_only_changes_do_not_redeploy(self):
        self.change("scripts/test-native-account-session.cjs", "scripts/test-replacement-quote.cjs",
                    ".github/workflows/firebase-functions.yml")
        self.assert_selected()

    def test_successful_account_is_not_redeployed_when_pricing_changes(self):
        self.change("functions-account/index.js")
        self.revisions["functions-account"] = self.git("rev-parse", "HEAD").strip()
        self.change("functions-pricing/index.js")
        self.assert_selected("functions-pricing")

    def test_first_isolated_deploy_does_not_select_known_legacy_code(self):
        self.revisions.pop("functions-account")
        self.revisions.pop("functions-pricing")
        self.assert_selected("functions-account", "functions-pricing")

    def test_legacy_source_selection_is_preserved(self):
        self.change("functions/index.js", "functions-push/index.js")
        self.assert_selected("functions", "functions-push")

    def test_timer_only_does_not_deploy_new_callables_even_without_baselines(self):
        selected = selector.select_codebases({}, timer_only=True)
        self.assertEqual({unit for unit, value in selected.items() if value}, {"functions-push"})

    def test_explicit_manual_dispatch_retains_full_selection(self):
        self.assertTrue(all(selector.select_codebases(self.revisions, dispatch=True).values()))

    def test_git_comparison_failure_fails_closed(self):
        with patch.object(selector.subprocess, "run", return_value=subprocess.CompletedProcess([], 128)):
            with self.assertRaisesRegex(ValueError, "Could not compare functions-account"):
                selector.has_deployment_changes("functions-account", self.base)


if __name__ == "__main__":
    unittest.main()
