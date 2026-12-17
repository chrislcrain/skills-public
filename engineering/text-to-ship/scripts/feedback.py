#!/usr/bin/env python3
"""text-to-ship: find one named person's texts about one app. See ../SKILL.md.
Python 3.9+, stdlib only.

  read   print the texts that look like feedback, with a little context, as JSON
  fetch  save one attachment, such as a screenshot
  mark   record that feedback up to a point has been handled

It only reads one-to-one conversations with the configured person, prints only
messages that look related to the app, and cannot send anything.
"""

from __future__ import annotations

import argparse
import difflib
import json
import os
import re
import shutil
import sqlite3
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime
from pathlib import Path

HOME = Path(os.environ.get("TEXT_TO_SHIP_HOME", "~/.config/text-to-ship")).expanduser()
CHAT_DB = Path("~/Library/Messages/chat.db").expanduser()
APPLE_EPOCH = 978307200  # 2001-01-01, where Messages starts counting
FOLLOW_MS = 10 * 60 * 1000  # "maybe make it bigger" sent soon after a match is part of it
CONTEXT = 2  # messages shown either side of a match
FIRST_DAYS = 7  # how far back the first run looks


def die(msg: str):
    sys.exit(f"text-to-ship: {msg}")


# --- settings ---------------------------------------------------------------

def load_app(name: str | None) -> tuple[str, dict]:
    path = HOME / "config.json"
    if not path.exists():
        die(f"{path} is missing; see Setup in SKILL.md")
    try:
        apps = json.loads(path.read_text(encoding="utf-8"))
    except ValueError as e:
        die(f"{path} is not valid JSON: {e}")
    if name is None:
        if len(apps) != 1:
            die("say which app with --app: " + ", ".join(sorted(apps)))
        name = next(iter(apps))
    if name not in apps:
        die(f"no app called {name!r}; configured: " + ", ".join(sorted(apps)))
    cfg = apps[name]
    for k in ("person", "handles", "keywords"):
        if not cfg.get(k):
            die(f"{name}: {k!r} is missing from {path}")
    for k in ("handles", "keywords"):
        if not isinstance(cfg[k], list):
            die(f"{name}: {k!r} must be a list")
    return name, cfg


def load_state() -> dict:
    p = HOME / "state.json"
    return json.loads(p.read_text(encoding="utf-8")) if p.exists() else {}


def same_handle(a: str, b: str) -> bool:
    """Compare phone numbers or email addresses, allowing a missing country code."""
    if "@" in a or "@" in b:
        return a.strip().lower() == b.strip().lower()
    x, y = re.sub(r"\D", "", a), re.sub(r"\D", "", b)
    if not x or not y:
        return False
    return x == y or (min(len(x), len(y)) >= 10 and (x.endswith(y) or y.endswith(x)))


def is_person(address: str, cfg: dict) -> bool:
    return any(same_handle(address or "", h) for h in cfg["handles"])


# --- where messages come from -----------------------------------------------
# Each source returns [{id, ms, me, text, attachments: [{id, name}]}].

def decode_body(blob: bytes | None) -> str:
    """Text of an archived attributed string; newer macOS leaves the text column empty."""
    if not blob or b"NSString" not in blob:
        return ""
    rest = blob.split(b"NSString", 1)[1]
    at = rest.find(b"\x84\x01+")
    if at < 0:
        return ""
    rest = rest[at + 3:]
    size, skip = rest[0] if rest else 0, 1
    for tag, width in ((0x81, 2), (0x82, 4)):
        if size == tag:
            size, skip = int.from_bytes(rest[1:1 + width], "little"), 1 + width
            break
    return rest[skip:skip + size].decode("utf-8", "replace")


def open_chat_db(cfg: dict) -> tuple[sqlite3.Connection, list[int]]:
    path = Path(cfg.get("chat_db", CHAT_DB)).expanduser()
    try:
        db = sqlite3.connect(f"file:{urllib.parse.quote(str(path))}?mode=ro", uri=True)
        rows = db.execute(
            "SELECT c.ROWID, MIN(h.id) FROM chat c JOIN chat_handle_join j ON j.chat_id = c.ROWID "
            "JOIN handle h ON h.ROWID = j.handle_id WHERE c.style = 45 "  # 45 is one-to-one, 43 a group
            "GROUP BY c.ROWID HAVING COUNT(*) = 1").fetchall()
    except sqlite3.Error as e:
        die(f"could not read {path} ({e}). The app running this, such as your terminal, needs Full Disk Access; "
            "see SKILL.md for what that allows and the alternatives")
    chats = [c for c, address in rows if is_person(address, cfg)]
    if not chats:
        die(f"no one-to-one conversation with {cfg['person']} found; check the handles in the config")
    return db, chats


def from_messages(cfg: dict, since: int) -> list[dict]:
    db, chats = open_chat_db(cfg)
    marks = ",".join("?" * len(chats))
    out = []
    for rowid, guid, text, body, date, me in db.execute(
            "SELECT DISTINCT m.ROWID, m.guid, m.text, m.attributedBody, m.date, m.is_from_me FROM message m "
            f"JOIN chat_message_join j ON j.message_id = m.ROWID WHERE j.chat_id IN ({marks}) "
            "AND m.date >= ? AND COALESCE(m.associated_message_type, 0) = 0",  # skip reactions
            (*chats, (since - APPLE_EPOCH * 1000) * 1_000_000)):
        files = [{"id": g, "name": n} for g, n in db.execute(
            "SELECT a.guid, a.transfer_name FROM attachment a JOIN message_attachment_join j "
            "ON j.attachment_id = a.ROWID WHERE j.message_id = ?", (rowid,))]
        out.append({"id": guid, "ms": date // 1_000_000 + APPLE_EPOCH * 1000, "me": bool(me),
                    "text": text or decode_body(body), "attachments": files})
    return out


def bluebubbles(cfg: dict, path: str, body=None, raw=False):
    base = cfg.get("url", "http://localhost:1234").rstrip("/")
    u = urllib.parse.urlsplit(base)
    if u.scheme != "https" and u.hostname not in ("localhost", "127.0.0.1"):
        die("the BlueBubbles url must be https unless it is on this computer; its password is part of every request")
    pw = os.environ.get("BLUEBUBBLES_PASSWORD")
    if not pw and cfg.get("password_command"):
        try:
            pw = subprocess.run(cfg["password_command"], capture_output=True, text=True, timeout=30, check=True).stdout.strip()
        except (OSError, subprocess.SubprocessError):
            die("password_command failed; run it yourself to see why")
    if not pw:
        die("no BlueBubbles password: set password_command in the config, or BLUEBUBBLES_PASSWORD")
    url = f"{base}{path}{'&' if '?' in path else '?'}password={urllib.parse.quote(pw, safe='')}"
    req = urllib.request.Request(url, method="POST" if body is not None else "GET",
                                 data=None if body is None else json.dumps(body).encode(),
                                 headers={"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return r.read() if raw else json.load(r).get("data")
    except urllib.error.HTTPError as e:  # never print the URL, which holds the password
        die(f"BlueBubbles answered HTTP {e.code}")
    except (OSError, ValueError) as e:
        die(f"could not reach BlueBubbles ({getattr(e, 'reason', type(e).__name__)}); is it running?")


def from_bluebubbles(cfg: dict, since: int) -> list[dict]:
    chats, offset, page = [], 0, [None] * 1000
    while len(page) == 1000:
        page = bluebubbles(cfg, "/api/v1/chat/query", {"limit": 1000, "offset": offset, "with": ["participants"]}) or []
        chats += [c["guid"] for c in page if len(c.get("participants") or []) == 1
                  and is_person(c["participants"][0].get("address", ""), cfg)]
        offset += 1000
    if not chats:
        die(f"no one-to-one conversation with {cfg['person']} found; check the handles in the config")
    out = []
    for guid in chats:
        q = urllib.parse.urlencode({"limit": 1000, "sort": "DESC", "after": since, "with": "attachment"})
        for m in bluebubbles(cfg, f"/api/v1/chat/{urllib.parse.quote(guid, safe='')}/message?{q}") or []:
            if not m.get("associatedMessageGuid"):  # skip reactions
                out.append({"id": m["guid"], "ms": m["dateCreated"], "me": bool(m.get("isFromMe")), "text": m.get("text") or "",
                            "attachments": [{"id": a.get("guid"), "name": a.get("transferName")} for a in m.get("attachments") or []]})
    return out


def from_file(path: str) -> list[dict]:
    """Messages another tool fetched: [{"ts": ISO time, "from": "me"|"them", "text": ..., "attachments": [...]}]."""
    try:
        raw = sys.stdin.read() if path == "-" else Path(path).expanduser().read_text(encoding="utf-8")
        out = []
        for n, m in enumerate(json.loads(raw)):
            if m["from"] not in ("me", "them"):
                raise ValueError(f"message {n}: 'from' must be 'me' or 'them'")
            ts = datetime.fromisoformat(str(m["ts"]).replace("Z", "+00:00"))
            out.append({"id": str(m.get("id", n)), "ms": int(ts.timestamp() * 1000), "me": m["from"] == "me",
                        "text": m.get("text") or "", "attachments": m.get("attachments") or []})
        return out
    except (OSError, ValueError, KeyError, TypeError) as e:
        die(f"{path} is not in the expected format ({type(e).__name__}: {e}); see SKILL.md")


# --- which ones are about the app -------------------------------------------

def matcher(keywords: list[str]):
    """Whole words or phrases in any case, and near-misspellings of longer single words."""
    if "*" in keywords:
        return lambda text: True
    exact = re.compile("|".join(rf"(?<!\w){re.escape(k)}(?!\w)" for k in keywords), re.I)
    fuzzy = [k.lower() for k in keywords if len(k) >= 6 and k.isalpha()]

    def match(text: str) -> bool:
        if exact.search(text):
            return True
        return any(difflib.SequenceMatcher(None, w, k).ratio() >= 0.8
                   for w in re.findall(r"[^\W\d_]{5,}", text.lower()) for k in fuzzy)
    return match


def select(msgs: list[dict], keywords: list[str], since: int) -> tuple[list[dict], list[dict]]:
    """Returns (messages to show, the ones that are feedback)."""
    msgs = sorted({m["id"]: m for m in msgs}.values(), key=lambda m: m["ms"])
    for m in msgs:
        m["text"] = m["text"].replace("￼", "").strip()  # the placeholder for an attachment
        m["attachments"] = [a for a in m["attachments"] if not (a.get("name") or "").endswith(".pluginPayloadAttachment")]
    about, keep = matcher(keywords), set()

    def theirs(m):
        return not m["me"] and m["ms"] >= since and (m["text"] or m["attachments"])

    for i, m in enumerate(msgs):
        if theirs(m) and (m["text"] or "*" in keywords) and about(m["text"]):
            keep.add(i)
            j = i + 1
            while j < len(msgs) and msgs[j]["ms"] - msgs[j - 1]["ms"] <= FOLLOW_MS:
                if theirs(msgs[j]):
                    keep.add(j)
                j += 1
    show = {j for i in keep for j in range(max(0, i - CONTEXT), min(len(msgs), i + CONTEXT + 1))
            if abs(msgs[j]["ms"] - msgs[i]["ms"]) <= FOLLOW_MS}
    return [{**msgs[j], "feedback": j in keep} for j in sorted(show)], [msgs[i] for i in sorted(keep)]


# --- commands ---------------------------------------------------------------

def stamp(ms: int) -> str:
    return time.strftime("%Y-%m-%d %H:%M", time.localtime(ms / 1000))


def cmd_read(a) -> None:
    name, cfg = load_app(a.app)
    handled = load_state().get(name, {}).get("handled_through_ms", 0)
    if a.days is not None or not handled:
        since = int((time.time() - (a.days or FIRST_DAYS) * 86400) * 1000)
    else:
        since = handled + 1
    source = "file" if a.input else cfg.get("source", "messages")
    if source == "file":
        if not a.input:
            die("this app reads messages from a file; pass --input FILE (or - for stdin)")
        msgs = from_file(a.input)
    elif source in ("messages", "bluebubbles"):
        msgs = (from_messages if source == "messages" else from_bluebubbles)(cfg, since - FOLLOW_MS)
    else:
        die(f"unknown source {source!r}; use messages, bluebubbles or file")
    show, feedback = select(msgs, cfg["keywords"], since)
    fresh = [m for m in msgs if not m["me"] and m["ms"] >= since]
    print(json.dumps({
        "app": name, "person": cfg["person"], "since": stamp(since),
        "feedback_messages": len(feedback), "other_messages_not_shown": len(fresh) - len(feedback),
        "latest_ms": max((m["ms"] for m in feedback), default=None),
        "messages": [{"time": stamp(m["ms"]), "from": "owner" if m["me"] else cfg["person"], "text": m["text"],
                      "attachments": m["attachments"], "feedback": m["feedback"]} for m in show],
    }, indent=2, ensure_ascii=False))


def cmd_fetch(a) -> None:
    name, cfg = load_app(a.app)
    if not re.fullmatch(r"[\w-]+", a.id):
        die("that is not an attachment id")
    out = Path(a.dir).expanduser()
    out.mkdir(parents=True, exist_ok=True)
    dest = out / a.id
    source = cfg.get("source", "messages")
    if source == "bluebubbles":
        dest.write_bytes(bluebubbles(cfg, f"/api/v1/attachment/{a.id}/download", raw=True))
    elif source == "messages":
        db, chats = open_chat_db(cfg)
        row = db.execute(
            "SELECT a.filename FROM attachment a JOIN message_attachment_join mj ON mj.attachment_id = a.ROWID "
            "JOIN chat_message_join cj ON cj.message_id = mj.message_id "
            f"WHERE a.guid = ? AND cj.chat_id IN ({','.join('?' * len(chats))})", (a.id, *chats)).fetchone()
        src = Path(row[0]).expanduser() if row and row[0] else None
        if not src or not src.is_file():
            die("that attachment is not in this conversation, or has not been downloaded to this Mac")
        shutil.copyfile(src, dest)
    else:
        die("attachments in a file source are already yours to open")
    head = dest.read_bytes()[:12]
    ext = next((e for magic, e in ((b"\x89PNG", ".png"), (b"\xff\xd8", ".jpg"), (b"GIF8", ".gif"), (b"%PDF", ".pdf"))
                if head.startswith(magic)), ".heic" if head[4:8] == b"ftyp" and head[8:10] in (b"he", b"mi") else "")
    final = dest.with_name(dest.name + ext)
    dest.replace(final)
    if ext == ".heic" and shutil.which("sips"):
        jpg = final.with_suffix(".jpg")
        if subprocess.run(["sips", "-s", "format", "jpeg", str(final), "--out", str(jpg)], capture_output=True).returncode == 0:
            final.unlink()
            final = jpg
    print(final)


def cmd_mark(a) -> None:
    name, _ = load_app(a.app)
    if not 0 < a.ms <= (time.time() + 86400) * 1000:
        die("that is not a latest_ms value from read")
    state = load_state()
    state.setdefault(name, {})["handled_through_ms"] = max(a.ms, state.get(name, {}).get("handled_through_ms", 0))
    tmp = HOME / "state.json.tmp"
    tmp.write_text(json.dumps(state, indent=2), encoding="utf-8")
    tmp.replace(HOME / "state.json")
    print(f"{name}: handled through {stamp(state[name]['handled_through_ms'])}")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(required=True)
    p = sub.add_parser("read")
    p.add_argument("--days", type=float, help="look back this far instead of from the last mark")
    p.add_argument("--input", metavar="FILE", help="messages fetched another way, as JSON; - for stdin")
    p.set_defaults(fn=cmd_read)
    f = sub.add_parser("fetch")
    f.add_argument("id")
    f.add_argument("dir")
    f.set_defaults(fn=cmd_fetch)
    m = sub.add_parser("mark")
    m.add_argument("ms", type=int, help="latest_ms from read")
    m.set_defaults(fn=cmd_mark)
    for x in (p, f, m):
        x.add_argument("--app", help="which configured app; optional when there is only one")
    a = ap.parse_args()
    a.fn(a)


if __name__ == "__main__":
    main()
