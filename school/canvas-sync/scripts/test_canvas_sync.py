"""Run with: python3 -m unittest discover -s scripts"""

import contextlib
import io
import json
import os
import shutil
import sys
import tempfile
import threading
import unittest
from http.server import BaseHTTPRequestHandler
from pathlib import Path
from socketserver import TCPServer
from unittest import mock

sys.path.insert(0, str(Path(__file__).parent))
import canvas_sync as cs


class Base(unittest.TestCase):
    def setUp(self):
        t = tempfile.TemporaryDirectory()
        self.addCleanup(t.cleanup)
        self.tmp = Path(t.name).resolve()
        self.dest, self.log, self.n = self.tmp / "Stats", self.tmp / "log.jsonl", 0

    def run_cli(self, *args):
        out = io.StringIO()
        with mock.patch.object(sys, "argv", ["canvas_sync", *map(str, args)]), contextlib.redirect_stdout(out):
            code = cs.main()
        return code, out.getvalue()

    def f(self, id, path, body, at="2026-01-01T00:00:00Z", **kw):
        return {"id": id, "path": path, "size": len(body), "modified_at": at, "body": body, **kw}

    def plan(self, files, *extra, **listing):
        self.n += 1
        lst, plan = self.tmp / f"l{self.n}.json", self.tmp / f"p{self.n}.json"
        lst.write_text(json.dumps({**listing, "files": [{k: v for k, v in f.items() if k != "body"} for f in files]}))
        self.run_cli("plan", "--map", f"1={self.dest}", "--listing", f"1={lst}", "--log", self.log, "--out", plan, *extra)
        return plan, {i["key"]: i["action"] for i in json.loads(plan.read_text())["items"]}

    def sync(self, files, *extra, **listing):
        """Plan, put bytes in staging the way any fetch method would, apply."""
        plan, actions = self.plan(files, *extra, **listing)
        stage = self.tmp / f"s{self.n}"
        stage.mkdir()
        bodies = {str(f["id"] or f["path"]): f["body"] for f in files}
        for i in json.loads(plan.read_text())["items"]:
            if i.get("stage_as"):
                (stage / i["stage_as"]).write_text(bodies[i["key"]])
        code, _ = self.run_cli("apply", "--plan", plan, "--staging", stage)
        self.assertEqual(code, 0)
        return actions

    def read(self, rel):
        return (self.dest / rel).read_text()


class SyncTest(Base):
    def test_add_then_unchanged_then_update(self):
        self.assertEqual(self.sync([self.f("7", "W1/a.txt", "one")]), {"7": "added"})
        self.assertEqual(self.sync([self.f("7", "W1/a.txt", "one")]), {"7": "unchanged"})
        self.assertEqual(self.sync([self.f("7", "W1/a.txt", "two", "2026-02-01T00:00:00Z")]), {"7": "updated"})
        self.assertEqual(self.read("W1/a.txt"), "two")
        self.assertEqual([p.name for p in self.dest.rglob("*") if p.name.startswith(".")], [])

    def test_log_beside_the_folders_survives_a_move(self):
        self.sync([self.f("7", "a.txt", "one")])
        (self.dest / "a.txt").write_text("my notes")
        moved = self.tmp.parent / (self.tmp.name + "-moved")
        moved.mkdir()
        self.addCleanup(shutil.rmtree, moved, True)
        for p in (self.dest, self.log):
            p.rename(moved / p.name)
        self.dest, self.log = moved / self.dest.name, moved / self.log.name
        self.assertEqual(self.sync([self.f("7", "a.txt", "one")]), {"7": "unchanged"})
        self.assertEqual(self.sync([]), {"7": "gone"})
        self.assertEqual(json.loads(self.log.read_text().splitlines()[0])["folder"], "./Stats")

    def test_size_limit_lists_but_does_not_fetch(self):
        big = [self.f("7", "a.mp4", "x" * 2000)]
        for _ in range(2):
            self.assertEqual(self.sync(big, "--max-mb", "0.001"), {"7": "too_big"})
        self.assertFalse((self.dest / "a.mp4").exists())
        self.assertEqual(self.sync(big, "--max-mb", "0.001", "--restore", "7"), {"7": "added"})

    def test_edited_file_is_never_overwritten(self):
        self.sync([self.f("7", "a.txt", "one")])
        (self.dest / "a.txt").write_text("my notes")
        self.assertEqual(self.sync([self.f("7", "a.txt", "one")]), {"7": "unchanged"})
        self.assertEqual(self.sync([self.f("7", "a.txt", "two", "2026-02-01")]), {"7": "conflict"})
        self.assertEqual(self.read("a.txt"), "my notes")
        self.assertEqual(self.read("a (Canvas copy).txt"), "two")
        self.assertEqual(self.sync([self.f("7", "a.txt", "three", "2026-03-01")]), {"7": "updated"})
        self.assertEqual(self.read("a.txt"), "my notes")
        self.assertEqual(self.read("a (Canvas copy).txt"), "three")

    def test_first_run_adopts_matches_and_keeps_differences(self):
        (self.dest / "Mine").mkdir(parents=True)
        (self.dest / "Mine/a.txt").write_text("one")
        (self.dest / "b.txt").write_text("annotated")
        files = [self.f("1", "W1/a.txt", "one"), self.f("2", "b.txt", "bb")]
        self.assertEqual(self.sync(files), {"1": "adopted", "2": "conflict"})
        self.assertFalse((self.dest / "W1").exists())
        self.assertEqual(self.read("b.txt"), "annotated")
        self.assertEqual(self.sync(files), {"1": "unchanged", "2": "unchanged"})

    def test_moved_file_is_followed(self):
        self.sync([self.f("7", "a.txt", "one")])
        (self.dest / "sub").mkdir()
        (self.dest / "a.txt").rename(self.dest / "sub/a.txt")
        self.assertEqual(self.sync([self.f("7", "a.txt", "one")]), {"7": "adopted"})
        self.assertEqual(self.sync([self.f("7", "a.txt", "two!", "2026-02-01")]), {"7": "updated"})
        self.assertEqual(self.read("sub/a.txt"), "two!")
        self.assertFalse((self.dest / "a.txt").exists())

    def test_edits_survive_delete_and_return(self):
        self.sync([self.f("7", "a.txt", "one")])
        (self.dest / "a.txt").unlink()
        self.sync([self.f("7", "a.txt", "one")])
        (self.dest / "a.txt").write_text("edited")
        self.assertEqual(self.sync([self.f("7", "a.txt", "one")]), {"7": "adopted"})
        self.assertEqual(self.sync([self.f("7", "a.txt", "two", "2026-02-01")]), {"7": "conflict"})
        self.assertEqual(self.read("a.txt"), "edited")

    def test_deleted_file_stays_deleted_until_restored_or_changed(self):
        self.sync([self.f("7", "a.txt", "one")])
        (self.dest / "a.txt").unlink()
        self.assertEqual(self.sync([self.f("7", "a.txt", "one")]), {"7": "removed"})
        self.assertEqual(self.sync([self.f("7", "a.txt", "one")]), {"7": "unchanged"})
        self.assertEqual(self.plan([self.f("7", "a.txt", "two", "2026-02-01")])[1], {"7": "added"})
        self.assertEqual(self.sync([self.f("7", "a.txt", "one")], "--restore", "7"), {"7": "added"})
        self.assertEqual(self.read("a.txt"), "one")

    def names(self):
        return sorted(p.relative_to(self.dest).as_posix() for p in self.dest.rglob("*") if p.is_file())

    def last(self):
        return [e for e in cs.read_log(self.log) if e["event"] == "file"][-1]

    def test_new_date_with_same_bytes_places_nothing(self):
        self.sync([self.f("7", "a.txt", "one")])
        before = (self.dest / "a.txt").stat()
        self.sync([self.f("7", "a.txt", "one", "2026-02-01T00:00:00Z")])
        self.assertEqual((self.names(), self.last()["action"]), (["a.txt"], "redated"))
        self.assertEqual((self.dest / "a.txt").stat().st_ino, before.st_ino)
        # The new date is recorded, so it is not fetched again.
        self.assertEqual(self.sync([self.f("7", "a.txt", "one", "2026-02-01T00:00:00Z")]), {"7": "unchanged"})

    def test_new_date_with_same_bytes_leaves_an_edited_file_alone(self):
        self.sync([self.f("7", "a.txt", "one")])
        (self.dest / "a.txt").write_text("my notes")
        for day in "234":
            self.sync([self.f("7", "a.txt", "one", f"2026-02-0{day}T00:00:00Z")])
        self.assertEqual((self.names(), self.read("a.txt")), (["a.txt"], "my notes"))
        # A real change afterwards is still kept apart from the edits.
        self.sync([self.f("7", "a.txt", "two", "2026-03-01T00:00:00Z")])
        self.assertEqual((self.names(), self.read("a.txt")), (["a (Canvas copy).txt", "a.txt"], "my notes"))

    def test_new_date_with_same_bytes_does_not_revive_a_deleted_file(self):
        self.sync([self.f("7", "a.txt", "one")])
        (self.dest / "a.txt").unlink()
        self.sync([self.f("7", "a.txt", "one", "2026-02-01T00:00:00Z")])
        self.assertEqual((self.names(), self.last()["action"]), ([], "removed"))
        self.sync([self.f("7", "a.txt", "one", "2026-02-01T00:00:00Z")], "--restore", "7")
        self.assertEqual(self.names(), ["a.txt"])

    def test_version_the_student_already_fetched_is_adopted(self):
        self.sync([self.f("7", "a.txt", "one")])
        (self.dest / "a.txt").write_text("two")
        self.sync([self.f("7", "a.txt", "two", "2026-02-01T00:00:00Z")])
        self.assertEqual((self.names(), self.last()["action"]), (["a.txt"], "adopted"))
        self.assertEqual(self.sync([self.f("7", "a.txt", "three", "2026-03-01T00:00:00Z")]), {"7": "updated"})

    def test_dates_that_go_backwards_are_flagged(self):
        self.sync([self.f("7", "a.txt", "one", "2026-02-01T00:00:00Z")])
        for at, flagged in (("2026-01-01T00:00:00Z", True), ("2026-03-01T00:00:00Z", False)):
            lst = self.tmp / "dates.json"
            lst.write_text(json.dumps({"files": [{"id": "7", "path": "a.txt", "size": 3, "modified_at": at}]}))
            _, out = self.run_cli("plan", "--map", f"1={self.dest}", "--listing", f"1={lst}", "--log", self.log,
                                  "--out", self.tmp / "dates-plan.json")
            self.assertEqual("WARNING" in out, flagged)

    def test_skip_is_remembered_until_a_new_version(self):
        f = self.f("9", "lecture.mp4", "big")
        self.assertEqual(self.sync([f], "--skip", "9"), {"9": "declined"})
        self.assertEqual(self.sync([f]), {"9": "unchanged"})
        self.assertEqual(self.plan([f], "--restore", "9")[1], {"9": "added"})
        self.assertEqual(self.plan([self.f("9", "lecture.mp4", "big2", "2026-02-01")])[1], {"9": "added"})

    def test_reupload_under_new_id_updates_in_place(self):
        self.sync([self.f("7", "a.txt", "one")])
        self.assertEqual(self.sync([self.f("8", "a.txt", "two", "2026-02-01")]), {"8": "updated"})
        self.assertEqual([p.name for p in self.dest.iterdir()], ["a.txt"])
        self.assertEqual(self.sync([self.f("8", "a.txt", "two", "2026-02-01")]), {"8": "unchanged"})

    def test_same_name_twice_gets_two_files(self):
        files = [self.f("1", "a.txt", "one"), self.f("2", "A.txt", "two")]
        self.sync(files)
        self.assertEqual({p.name: p.read_text() for p in self.dest.iterdir()}, {"A.txt": "two", "a (1).txt": "one"})
        self.assertEqual(self.sync(files), {"1": "unchanged", "2": "unchanged"})

    def test_twin_in_another_folder_is_not_a_moved_copy(self):
        (self.dest / "unfiled").mkdir(parents=True)
        (self.dest / "unfiled/a.txt").write_text("one")
        files = [self.f("1", "W1/a.txt", "one"), self.f("2", "unfiled/a.txt", "one")]
        self.assertEqual(self.sync(files), {"1": "added", "2": "adopted"})
        self.assertEqual(len([p for p in self.dest.rglob("*") if p.is_file()]), 2)

    def test_gone_is_reported_once_and_kept(self):
        self.sync([self.f("7", "a.txt", "one")])
        self.assertEqual(self.sync([], partial=True), {})
        self.assertEqual(self.sync([]), {"7": "gone"})
        self.assertEqual(self.sync([]), {})
        self.assertEqual(self.read("a.txt"), "one")

    def test_locked_is_not_recorded(self):
        self.assertEqual(self.sync([self.f("7", "a.txt", "one", locked="2026-05-01")]), {"7": "locked"})
        self.assertEqual(self.sync([self.f("7", "a.txt", "one")]), {"7": "added"})

    def test_hostile_names_stay_inside(self):
        self.sync([self.f("7", "../../evil.txt", "x")])
        self.assertFalse((self.tmp.parent / "evil.txt").exists())
        self.assertEqual(self.read("_/_/evil.txt"), "x")

    def test_symlink_out_of_the_folder_is_refused(self):
        self.dest.mkdir()
        (self.dest / "W1").symlink_to(self.tmp)
        with self.assertRaises(SystemExit):
            self.plan([self.f("7", "W1/a.txt", "x")])

    def test_bad_or_late_files_are_not_applied(self):
        plan, _ = self.plan([self.f("1", "a.txt", "one"), self.f("2", "b.txt", "two"), self.f("3", "c.txt", "six")])
        items = {i["key"]: i for i in json.loads(plan.read_text())["items"]}
        stage = self.tmp / "stage"
        stage.mkdir()
        (stage / items["1"]["stage_as"]).write_text("<html>sign in")
        (stage / items["2"]["stage_as"]).write_text("two")
        self.dest.mkdir()
        (self.dest / "b.txt").write_text("saved after the plan")
        code, out = self.run_cli("apply", "--plan", plan, "--staging", stage)
        self.assertEqual((code, out.count("  failed")), (1, 3))
        self.assertEqual([p.name for p in self.dest.iterdir()], ["b.txt"])
        self.assertEqual(self.read("b.txt"), "saved after the plan")

    def test_mapping_is_required(self):
        with contextlib.redirect_stderr(io.StringIO()), self.assertRaises(SystemExit):
            self.run_cli("plan", "--listing", "1=x.json", "--out", self.tmp / "p.json")

    def test_one_log_for_two_courses_and_history(self):
        a, b = self.tmp / "a.json", self.tmp / "b.json"
        for p in (a, b):
            p.write_text(json.dumps({"files": [{"id": "1", "path": "x.txt", "size": 1}]}))
        plan = self.tmp / "p.json"
        self.run_cli("plan", "--map", f"1={self.tmp}/A", "--map", f"2={self.tmp}/B", "--listing", f"1={a}",
                     "--listing", f"2={b}", "--log", self.log, "--skip", "1", "--out", plan)
        self.run_cli("apply", "--plan", plan, "--staging", self.tmp)
        out = self.run_cli("history", "--log", self.log)[1]
        self.assertEqual(out.count("declined  "), 2)
        self.assertEqual(self.log.stat().st_mode & 0o777, 0o600)
        self.assertNotIn("url", self.log.read_text())

    def test_hand_downloaded_directory(self):
        src = self.tmp / "unzipped"
        (src / "W1").mkdir(parents=True)
        (src / "W1/a.txt").write_text("one")
        self.sync([self.f("7", "W1/a.txt", "one")])  # earlier run used ids
        for body, want in (("one", "unchanged"), ("two", "updated")):
            (src / "W1/a.txt").write_text(body)
            lst, plan = self.tmp / "scan.json", self.tmp / "scanplan.json"
            self.run_cli("scan", src, "--out", lst)
            self.run_cli("plan", "--map", f"1={self.dest}", "--listing", f"1={lst}", "--log", self.log, "--out", plan)
            self.assertEqual(json.loads(plan.read_text())["items"][0]["action"], want)
        self.run_cli("download", "--plan", plan, "--staging", self.tmp / "st")
        self.assertEqual(self.run_cli("apply", "--plan", plan, "--staging", self.tmp / "st")[0], 0)
        self.assertEqual(self.read("W1/a.txt"), "two")


class ApiTest(Base):
    def serve(self, handler):
        class H(BaseHTTPRequestHandler):
            def do_GET(self):
                code, headers, body = handler(self)
                self.send_response(code)
                for k, v in headers.items():
                    self.send_header(k, v)
                self.end_headers()
                self.wfile.write(body if isinstance(body, bytes) else json.dumps(body).encode())

            def log_message(self, *a):
                pass

        s = TCPServer(("127.0.0.1", 0), H)
        threading.Thread(target=s.serve_forever, daemon=True).start()
        self.addCleanup(s.server_close)
        self.addCleanup(s.shutdown)
        return f"http://127.0.0.1:{s.server_address[1]}"

    def go(self, files_closed):
        cdn_auth = []

        def cdn(req):
            cdn_auth.append(req.headers.get("Authorization"))
            return 200, {}, b"slides"

        cdn_url = self.serve(cdn)

        def canvas(req):
            if req.headers.get("Authorization") != "Bearer sekrit":
                return 401, {}, {}
            meta = {"id": 5, "folder_id": 2, "display_name": "a.txt", "size": 6, "modified_at": "m",
                    "url": f"{base}/files/5/download"}
            p = req.path
            if p.startswith("/files/5"):
                return 302, {"Location": f"{cdn_url}/blob"}, b""
            if "/modules/3/items" in p:
                return 200, {}, [{"type": "File", "content_id": 5}, {"type": "Page"}]
            if "/modules" in p:
                return 200, {}, [{"id": 3, "name": "Week 1"}]
            if "/files/5" in p:
                return 200, {}, meta
            if files_closed:
                return 403, {}, {}
            if "/folders" in p and "page=2" not in p:
                return 200, {"link": f'<{base}/api/v1/courses/1/folders?page=2>; rel="next"'}, \
                    [{"id": 1, "full_name": "course files"}]
            if "/folders" in p:
                return 200, {}, [{"id": 2, "full_name": "course files/Week 1"}]
            return 200, {}, [meta]

        base = self.serve(canvas)
        lst, plan, st = self.tmp / "l.json", self.tmp / "p.json", self.tmp / "st"
        with mock.patch.dict(os.environ, {"CANVAS_TOKEN": "sekrit"}):
            out = self.run_cli("list", "--base-url", base, "--course", "1", "--out", lst)[1]
            self.run_cli("plan", "--map", f"1={self.dest}", "--listing", f"1={lst}", "--log", self.log, "--out", plan)
            self.assertEqual(self.run_cli("download", "--plan", plan, "--staging", st, "--base-url", base)[0], 0)
        self.assertEqual(self.run_cli("apply", "--plan", plan, "--staging", st)[0], 0)
        self.assertEqual(self.read("Week 1/a.txt"), "slides")
        self.assertEqual(cdn_auth, [None])  # the token never follows a redirect
        for p in (lst, plan, self.log):
            self.assertNotIn("sekrit", p.read_text())
            self.assertEqual(p.stat().st_mode & 0o777, 0o600)
        self.assertNotIn("sekrit", out)

    def test_api_with_files_area(self):
        self.go(files_closed=False)

    def test_api_falls_back_to_modules(self):
        self.go(files_closed=True)

    def test_plain_http_is_refused(self):
        with self.assertRaises(ValueError):
            cs.open_url("http://canvas.example.edu/x", "t", "http://canvas.example.edu")


if __name__ == "__main__":
    unittest.main()
