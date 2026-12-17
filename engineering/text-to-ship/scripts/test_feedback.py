"""Run with: python3 -m unittest discover -s scripts"""

import base64
import contextlib
import io
import json
import os
import sqlite3
import sys
import tempfile
import threading
import time
import unittest
from http.server import BaseHTTPRequestHandler
from pathlib import Path
from socketserver import TCPServer
from unittest import mock

sys.path.insert(0, str(Path(__file__).parent))
import feedback as fb

# Real NSArchiver output for "the garden app wont save 🌱".
PLAIN = base64.b64decode("BAtzdHJlYW10eXBlZIHoA4QBQISEhBJOU0F0dHJpYnV0ZWRTdHJpbmcAhIQITlNPYmplY3QAhZKEhIQITlNTdHJpbmcBlIQBKx10aGUg"
                         "Z2FyZGVuIGFwcCB3b250IHNhdmUg8J+MsYaEAmlJARuShISEDE5TRGljdGlvbmFyeQCUhAFpAIaG")
MUTABLE = base64.b64decode("BAtzdHJlYW10eXBlZIHoA4QBQISEhBlOU011dGFibGVBdHRyaWJ1dGVkU3RyaW5nAISEEk5TQXR0cmlidXRlZFN0cmluZwCEhAhOU09i"
                           "amVjdACFkoSEhA9OU011dGFibGVTdHJpbmcBhIQITlNTdHJpbmcBlYQBKx10aGUgZ2FyZGVuIGFwcCB3b250IHNhdmUg8J+MsYaEAmlJ"
                           "ARuShISEDE5TRGljdGlvbmFyeQCVhAFpAIaG")
NOW = int(time.time() * 1000)
MIN = 60_000


class Base(unittest.TestCase):
    def setUp(self):
        t = tempfile.TemporaryDirectory()
        self.addCleanup(t.cleanup)
        self.tmp = Path(t.name)
        p = mock.patch.object(fb, "HOME", self.tmp)
        p.start()
        self.addCleanup(p.stop)
        self.config()

    def config(self, **kw):
        self.cfg = {"person": "Sam", "handles": ["+1 (555) 555-0123"], "keywords": ["planter", "the app", "watering"], **kw}
        (self.tmp / "config.json").write_text(json.dumps({"garden": self.cfg}))

    def cli(self, *args):
        out = io.StringIO()
        with mock.patch.object(sys, "argv", ["feedback", *map(str, args)]), contextlib.redirect_stdout(out):
            fb.main()
        return out.getvalue()

    def read(self, *args):
        return json.loads(self.cli("read", *args))


class FileSource(Base):
    def put(self, *rows):
        p = self.tmp / "in.json"
        p.write_text(json.dumps([{"ts": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime((NOW - ago * MIN) / 1000)),
                                  "from": who, "text": text} for ago, who, text in rows]))
        return p

    def test_shows_only_feedback_and_near_context(self):
        r = self.read("--input", self.put(
            (900, "them", "doctor said it is fine"), (600, "them", "the app wont save"), (599, "me", "which page"),
            (598, "them", "the second one"), (300, "them", "love you"), (200, "me", "the app is fixed")))
        self.assertEqual([(m["text"], m["feedback"]) for m in r["messages"]],
                         [("the app wont save", True), ("which page", False), ("the second one", True)])
        self.assertEqual((r["feedback_messages"], r["other_messages_not_shown"]), (2, 2))
        self.assertNotIn("doctor", json.dumps(r))

    def test_misspelled_app_name_matches_but_parts_of_words_do_not(self):
        r = self.read("--input", self.put((90, "them", "plantr is slow"), (50, "them", "the appointment moved")))
        self.assertEqual([m["text"] for m in r["messages"]], ["plantr is slow"])

    def test_mark_moves_the_start_and_never_back(self):
        p = self.put((90, "them", "the app is slow"), (30, "them", "the app crashed"))
        first = self.read("--input", p)
        self.cli("mark", first["latest_ms"])
        self.assertEqual(self.read("--input", p)["feedback_messages"], 0)
        self.cli("mark", first["latest_ms"] - 80 * MIN)
        self.assertEqual(self.read("--input", p)["feedback_messages"], 0)
        self.assertEqual(self.read("--input", p, "--days", 1)["feedback_messages"], 2)
        with self.assertRaises(SystemExit):
            self.cli("mark", NOW * 1000)

    def test_bad_input_and_config_explain_themselves(self):
        p = self.tmp / "bad.json"
        p.write_text('[{"ts": "2026-01-01T00:00:00Z", "from": "Sam"}]')
        with self.assertRaisesRegex(SystemExit, "'me' or 'them'"):
            self.read("--input", p)
        self.config(keywords=[])
        with self.assertRaisesRegex(SystemExit, "keywords"):
            self.read("--input", p)


class MessagesSource(Base):
    def setUp(self):
        super().setUp()
        self.db = self.tmp / "chat.db"
        self.config(chat_db=str(self.db))
        c = sqlite3.connect(self.db)
        c.executescript("""
            CREATE TABLE handle (ROWID INTEGER PRIMARY KEY, id TEXT);
            CREATE TABLE chat (ROWID INTEGER PRIMARY KEY, style INTEGER);
            CREATE TABLE chat_handle_join (chat_id INTEGER, handle_id INTEGER);
            CREATE TABLE message (ROWID INTEGER PRIMARY KEY, guid TEXT, text TEXT, attributedBody BLOB, date INTEGER,
                                  is_from_me INTEGER, associated_message_type INTEGER);
            CREATE TABLE chat_message_join (chat_id INTEGER, message_id INTEGER);
            CREATE TABLE attachment (ROWID INTEGER PRIMARY KEY, guid TEXT, filename TEXT, transfer_name TEXT);
            CREATE TABLE message_attachment_join (message_id INTEGER, attachment_id INTEGER);
            INSERT INTO handle VALUES (1, '+15555550123'), (2, '+15555550999');
            INSERT INTO chat VALUES (1, 45), (2, 45), (3, 43);
            INSERT INTO chat_handle_join VALUES (1, 1), (2, 2), (3, 1);
        """)
        self.c, self.n = c, 0

    def add(self, chat, ago, text=None, body=None, me=0, reaction=0, file=None):
        self.n += 1
        ns = (NOW - ago * MIN - fb.APPLE_EPOCH * 1000) * 1_000_000
        self.c.execute("INSERT INTO message VALUES (?,?,?,?,?,?,?)", (self.n, f"g{self.n}", text, body, ns, me, reaction))
        self.c.execute("INSERT INTO chat_message_join VALUES (?,?)", (chat, self.n))
        if file:
            self.c.execute("INSERT INTO attachment VALUES (?,?,?,?)", (self.n, f"att-{self.n}", str(file), file.name))
            self.c.execute("INSERT INTO message_attachment_join VALUES (?,?)", (self.n, self.n))
        self.c.commit()

    def test_reads_only_the_one_to_one_chat(self):
        self.config(chat_db=str(self.db), keywords=["garden app"])
        self.add(1, 60, body=PLAIN)
        self.add(2, 60, "the garden app: someone else")
        self.add(3, 60, "the garden app: a group")
        self.add(1, 59, "Loved “the garden app wont save”", reaction=2000)
        r = self.read()
        self.assertEqual([m["text"] for m in r["messages"]], ["the garden app wont save 🌱"])

    def test_decodes_archived_text(self):
        long = "é" * 200
        raw = long.encode()
        self.assertEqual(fb.decode_body(MUTABLE), "the garden app wont save 🌱")
        self.assertEqual(fb.decode_body(b"xNSString\x01\x94\x84\x01+\x81" + len(raw).to_bytes(2, "little") + raw + b"\x86"), long)
        for junk in (None, b"", b"NSString", b"NSString\x84\x01+"):
            self.assertEqual(fb.decode_body(junk), "")

    def test_screenshot_after_a_match_is_kept_and_fetched(self):
        shot = self.tmp / "IMG.png"
        shot.write_bytes(b"\x89PNG data")
        self.add(1, 10, "the app looks wrong")
        self.add(1, 9, "￼", file=shot)
        self.add(2, 9, "x", file=shot)
        r = self.read()
        self.assertEqual(r["messages"][1]["attachments"], [{"id": "att-2", "name": "IMG.png"}])
        self.assertTrue(r["messages"][1]["feedback"])
        path = Path(self.cli("fetch", "att-2", self.tmp / "out").strip())
        self.assertEqual((path.name, path.read_bytes()), ("att-2.png", b"\x89PNG data"))
        with self.assertRaisesRegex(SystemExit, "not in this conversation"):
            self.cli("fetch", "att-3", self.tmp / "out")  # someone else's chat

    def test_missing_database_explains_access(self):
        self.config(chat_db=str(self.tmp / "nope.db"))
        with self.assertRaisesRegex(SystemExit, "Full Disk Access"):
            self.read()


class BlueBubblesSource(Base):
    def setUp(self):
        super().setUp()
        seen = self.seen = []

        class H(BaseHTTPRequestHandler):
            def do_POST(self):
                self.rfile.read(int(self.headers["Content-Length"]))
                self.reply([{"guid": "one", "participants": [{"address": "+15555550123"}]},
                            {"guid": "group", "participants": [{"address": "+15555550123"}, {"address": "x@y.z"}]}])

            def do_GET(self):
                if "wrong" in self.path:
                    self.send_response(401)
                    self.end_headers()
                    return
                self.reply([{"guid": "a", "dateCreated": NOW - MIN, "isFromMe": False, "text": "watering is off by a day"},
                            {"guid": "b", "dateCreated": NOW, "isFromMe": False, "text": "Liked “watering”", "associatedMessageGuid": "a"}])

            def reply(self, data):
                seen.append(self.path)
                self.send_response(200)
                self.end_headers()
                self.wfile.write(json.dumps({"data": data}).encode())

            def log_message(self, *a):
                pass

        srv = TCPServer(("127.0.0.1", 0), H)
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        self.addCleanup(srv.server_close)
        self.addCleanup(srv.shutdown)
        self.url = f"http://127.0.0.1:{srv.server_address[1]}"

    def test_reads_one_to_one_chat_with_password_command(self):
        self.config(source="bluebubbles", url=self.url, password_command=[sys.executable, "-c", "print('p&w')"])
        self.assertEqual([m["text"] for m in self.read()["messages"]], ["watering is off by a day"])
        self.assertTrue(all("password=p%26w" in p for p in self.seen))
        self.assertFalse(any("group" in p for p in self.seen))

    def test_password_stays_out_of_errors_and_plain_http(self):
        with mock.patch.dict(os.environ, {"BLUEBUBBLES_PASSWORD": "wrong"}):
            self.config(source="bluebubbles", url=self.url)
            with self.assertRaises(SystemExit) as e:
                self.read()
            self.assertNotIn("wrong", str(e.exception))
            self.config(source="bluebubbles", url="http://example.com")
            with self.assertRaisesRegex(SystemExit, "https"):
                self.read()


class Handles(unittest.TestCase):
    def test_matching(self):
        for a, b, want in (("+15555550123", "(555) 555-0123", True), ("Sam@Example.com", "sam@example.com", True),
                           ("+15555550123", "+445555550123", False), ("12345", "5550012345", False), ("", "5555550123", False)):
            self.assertEqual(fb.same_handle(a, b), want, (a, b))


if __name__ == "__main__":
    unittest.main()
