"""Offline tests: only internal track changes; refuse duplicate/draft versions."""
import importlib.util
import tempfile
from pathlib import Path
from unittest import TestCase, main

spec = importlib.util.spec_from_file_location("play_upload", Path(__file__).with_name("upload-play-internal.py"))
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)


class Response:
    ok = True
    content = b"{}"
    status_code = 200
    def __init__(self, data):
        self.data = data
    def json(self):
        return self.data


class Session:
    def __init__(self, code=112041, status="completed", result_code=113001):
        self.calls = []
        self.code = code
        self.status = status
        self.result_code = result_code
    def request(self, method, url, **kwargs):
        self.calls.append((method, url, kwargs.get("json")))
        if url == mod.API:
            return Response({"id": "test-edit"})
        if url.endswith("/tracks"):
            return Response({"tracks": [{"track": "internal", "releases": [
                {"versionCodes": [str(self.code)], "status": self.status}]}]})
        if "bundles?uploadType=media" in url:
            return Response({"versionCode": self.result_code})
        return Response({})


class UploadTests(TestCase):
    def run_release(self, session):
        with tempfile.TemporaryDirectory() as d:
            bundle = Path(d) / "test.aab"
            bundle.write_bytes(b"test")
            mod.publish(session, bundle, "1.13.0", 113001)
    def test_preflight_no_release(self):
        s = Session()
        mod.preflight(s)
        self.assertEqual([method for method, _, _ in s.calls], ["POST", "GET", "DELETE"])
    def test_safe_error_reason(self):
        class Denied:
            def request(self, *args, **kwargs):
                r = Response({"error": {"status": "PERMISSION_DENIED", "details": [
                    {"reason": "SERVICE_DISABLED", "metadata": {"secret": "never-print"}}],
                    "message": "never-print"}})
                r.ok = False
                r.status_code = 403
                return r
        with self.assertRaisesRegex(RuntimeError, "HTTP 403 .*SERVICE_DISABLED") as cm:
            mod.preflight(Denied())
        self.assertNotIn("never-print", str(cm.exception))
    def test_only_internal(self):
        s = Session()
        self.run_release(s)
        changes = [(url, data) for method, url, data in s.calls if method == "PUT"]
        self.assertEqual(len(changes), 1)
        self.assertTrue(changes[0][0].endswith("/tracks/internal"))
        self.assertEqual(changes[0][1]["releases"][0]["status"], "completed")
        self.assertTrue(s.calls[-1][1].endswith(":commit"))
    def test_only_known_setup_draft_can_be_replaced_by_its_tested_successor(self):
        draft = {"name":"1.23.0 billing setup (draft only)","versionCodes":["123000"],"status":"draft"}
        live = {"versionCodes":["122121"],"status":"completed"}
        successor = {"name":"1.23.0","versionCodes":["123001"],"status":"completed"}
        class Play(Session):
            def request(self, method, url, **kwargs):
                response = super().request(method, url, **kwargs)
                if url.endswith("/tracks"):
                    return Response({"tracks":[{"track":"internal","releases":self.before}]})
                if url.endswith("/tracks/internal") and method == "GET":
                    return Response({"releases":self.after})
                return response
        for before,after,ok in [
            ([live,draft],[successor],True), ([draft],[successor],False),
            ([live,{**draft,"name":"another draft"}],[successor],False),
            ([live,{**draft,"status":"inProgress"}],[successor],False),
            ([live,{**draft,"versionCodes":["122998"]}],[successor],False),
            ([live,draft,draft],[successor],False), ([live,draft],[draft],False),
            ([live,draft],[successor,draft],False)]:
            with self.subTest(before=before,after=after):
                session=Play(result_code=123001)
                session.before,session.after=before,after
                def run():
                    mod.publish(session,Path(__file__),"1.23.0",123001)
                if ok:
                    run()
                    updates=[data for method,url,data in session.calls if method=="PUT"]
                    self.assertEqual(updates,[{"track":"internal","releases":[successor]}])
                    self.assertTrue(session.calls[-1][1].endswith(":commit"))
                else:
                    with self.assertRaises(RuntimeError):
                        run()
                    self.assertEqual(session.calls[-1][0],"DELETE")
                    self.assertFalse(any(url.endswith(":commit") for _,url,_ in session.calls))
    def test_duplicate_draft_and_mismatch(self):
        for s in (Session(code=113001), Session(status="draft"), Session(result_code=1)):
            with self.assertRaises(RuntimeError):
                self.run_release(s)
            self.assertFalse(any(url.endswith(":commit") for _, url, _ in s.calls))
            self.assertEqual(s.calls[-1][0], "DELETE")


if __name__ == "__main__":
    main()
