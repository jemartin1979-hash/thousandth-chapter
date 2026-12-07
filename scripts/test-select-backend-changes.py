"""Check selection across skipped, failed and independently successful deployments."""
from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path
import unittest

spec = spec_from_file_location("select_backend_changes", Path(__file__).with_name("select-backend-changes.py"))
selector = module_from_spec(spec)
spec.loader.exec_module(selector)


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


if __name__ == "__main__":
    unittest.main()
