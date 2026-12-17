#!/usr/bin/env python3
"""canvas-sync: add new and changed Canvas course files to local folders without
overwriting the student's own work. See ../SKILL.md. Python 3.9+, stdlib only.

  list       build a listing with a Canvas API token (one way to get it)
  normalize  build a listing from raw Canvas files/folders JSON (connector, CLI, ...)
  scan       build a listing from a directory of files downloaded by hand
  plan       compare listings with the mapped folders and the log; changes nothing
  download   fetch a plan's files into a staging directory (one way to get them)
  apply      verify staged files, put them in place, append to the log
  history    print the log
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import shutil
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

DEFAULT_LOG = "~/.canvas-sync.jsonl"
VERSION_KEYS = ("modified_at", "size", "sha256")


def now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


def sha256(p: Path) -> str:
    h = hashlib.sha256()
    with p.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def write_private(p: Path, data) -> None:
    """Listings and plans can hold pre-signed URLs, so only the owner may read them."""
    p.parent.mkdir(parents=True, exist_ok=True)
    fd = os.open(p, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        json.dump(data, f, indent=1, ensure_ascii=False)
    os.chmod(p, 0o600)


def load_json(p: str):
    """JSON, or a saved tool result: a header line and/or [{"type":"text","text":"..."}]."""
    text = Path(p).expanduser().read_text(encoding="utf-8")
    try:
        d = json.loads(text)
    except ValueError:
        starts = [i for i in (text.find("["), text.find("{")) if i >= 0]
        if not starts:
            sys.exit(f"{p}: no JSON found")
        d = json.loads(text[min(starts):])
    if isinstance(d, list) and d and isinstance(d[0], dict) and d[0].get("type") == "text" and "text" in d[0]:
        d = json.loads("".join(x.get("text", "") for x in d))
    return d


# --- paths ------------------------------------------------------------------

def clean_part(name: str) -> str:
    """One path component. Names come from Canvas, so they must not be able to escape."""
    bad = r'[\x00-\x1f/\\<>:"|?*]' if os.name == "nt" else r"[\x00-\x1f/\\]"
    name = re.sub(bad, "_", name)
    if os.name == "nt":
        name = name.rstrip(" .")
    return "_" if name in ("", ".", "..") else name


def clean_rel(path: str) -> str:
    return "/".join(clean_part(x) for x in path.split("/") if x)


def inside(root: Path, rel: str) -> Path:
    p = root / rel
    if not p.resolve().is_relative_to(root.resolve()):
        sys.exit(f"refusing a path outside {root}: {rel}")
    return p


def existing_case(root: Path, rel: str) -> str:
    """Reuse folders and files that differ only by case."""
    cur, out = root, []
    for part in rel.split("/"):
        if cur.is_dir() and not (cur / part).exists():
            part = next((c.name for c in cur.iterdir() if c.name.lower() == part.lower()), part)
        out.append(part)
        cur = cur / part
    return "/".join(out)


def with_suffix(rel: str, suffix: str) -> str:
    head, _, name = rel.rpartition("/")
    stem, dot, ext = name.rpartition(".")
    name = f"{stem} {suffix}.{ext}" if dot and stem else f"{name} {suffix}"
    return f"{head}/{name}" if head else name


# --- listings ---------------------------------------------------------------

def build_listing(files: list, folders: dict) -> dict:
    """Raw Canvas File objects + {folder id: full_name} -> the neutral listing."""
    out = []
    for f in files:
        full = f.get("_dir") or folders.get(str(f.get("folder_id")))
        if full is None:
            sys.exit(f"no folder name for file {f.get('id')}: pass the course's folders too")
        parts = [x for x in full.split("/") if x]
        if parts and parts[0].lower() == "course files" and not f.get("_dir"):
            parts = parts[1:]
        # Slashes inside a file's own name are part of the name, not folders.
        name = clean_part(f.get("display_name") or f.get("filename") or str(f["id"]))
        item = {"id": str(f["id"]), "path": "/".join(parts + [name]), "size": f.get("size"),
                "modified_at": f.get("modified_at"), "url": f.get("url") or None}
        if f.get("locked_for_user") or f.get("hidden_for_user"):
            item["locked"] = f.get("unlock_at") or True
        out.append(item)
    return {"files": out}


def cmd_normalize(a) -> int:
    files, raw = load_json(a.files), load_json(a.folders)
    if isinstance(files, dict):
        files = files["files"]
    if isinstance(raw, dict):
        raw = raw.get("folders", raw)
    folders = {str(f["id"]): f["full_name"] for f in raw} if isinstance(raw, list) else {str(k): v for k, v in raw.items()}
    listing = build_listing(files, folders)
    write_private(Path(a.out), listing)
    print(f"{len(listing['files'])} files -> {a.out}")
    return 0


def cmd_scan(a) -> int:
    root, files = Path(a.dir).expanduser(), []
    if not root.is_dir():
        sys.exit(f"no such directory: {root}")
    for p in sorted(root.rglob("*")):
        rel = p.relative_to(root)
        if p.is_file() and not p.is_symlink() and not any(x.startswith(".") for x in rel.parts):
            files.append({"id": None, "path": rel.as_posix(), "size": p.stat().st_size,
                          "sha256": sha256(p), "local": str(p.resolve())})
    # A hand-made download may be partial, so absence from it proves nothing.
    write_private(Path(a.out), {"partial": True, "files": files})
    print(f"{len(files)} files -> {a.out}")
    return 0


# --- Canvas API -------------------------------------------------------------

def check_url(url: str) -> None:
    u = urllib.parse.urlsplit(url)
    if u.scheme != "https" and not (u.scheme == "http" and u.hostname in ("127.0.0.1", "localhost")):
        raise ValueError("refusing a URL that is not https")


class SafeRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        check_url(newurl)
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def open_url(url: str, token: str | None = None, base: str | None = None):
    """Send the token only to the Canvas origin, and never along a redirect."""
    check_url(url)
    req = urllib.request.Request(url, headers={"User-Agent": "canvas-sync"})
    origin = lambda u: urllib.parse.urlsplit(u)[:2]
    if token and base and origin(url) == origin(base):
        req.add_unredirected_header("Authorization", f"Bearer {token}")
    return urllib.request.build_opener(SafeRedirect).open(req, timeout=120)


def get_all(url: str, token: str, base: str) -> list:
    out = []
    while url:
        with open_url(url, token, base) as r:
            out += json.load(r)
            m = re.search(r'<([^>]+)>\s*;\s*rel="next"', r.headers.get("Link") or "")
        url = m.group(1) if m else None
    return out


def cmd_list(a) -> int:
    token, base = os.environ.get("CANVAS_TOKEN"), a.base_url.rstrip("/")
    if not token:
        sys.exit("CANVAS_TOKEN is not set. See 'Canvas API token' in SKILL.md; never pass it as an argument.")
    api = f"{base}/api/v1"
    try:
        if not a.course:
            for c in get_all(f"{api}/courses?enrollment_state=active&per_page=100", token, base):
                print(f"{c['id']}\t{c.get('name') or '(restricted)'}")
            return 0
        if not a.out:
            sys.exit("--out is required with --course")
        course = f"{api}/courses/{urllib.parse.quote(a.course, safe='')}"
        try:
            folders = {str(f["id"]): f["full_name"] for f in get_all(f"{course}/folders?per_page=100", token, base)}
            listing = build_listing(get_all(f"{course}/files?per_page=100", token, base), folders)
        except urllib.error.HTTPError as e:
            if e.code not in (401, 403, 404):
                raise
            # Many courses hide the Files tab; the files are still linked from modules.
            print("The Files area is closed to students here; using files linked from modules.")
            files, seen = [], set()
            for m in get_all(f"{course}/modules?per_page=100", token, base):
                for i in get_all(f"{course}/modules/{m['id']}/items?per_page=100", token, base):
                    if i.get("type") != "File" or i["content_id"] in seen:
                        continue
                    seen.add(i["content_id"])
                    try:
                        with open_url(f"{course}/files/{i['content_id']}", token, base) as r:
                            files.append({**json.load(r), "_dir": clean_part(m["name"])})
                    except urllib.error.HTTPError as err:
                        print(f"  could not read module file {i.get('title')!r}: HTTP {err.code}")
            listing = {**build_listing(files, {}), "partial": True}
    except urllib.error.HTTPError as e:
        hint = " (token missing, expired, or not allowed)" if e.code in (401, 403) else ""
        sys.exit(f"Canvas answered HTTP {e.code}{hint}")
    except (urllib.error.URLError, ValueError) as e:
        sys.exit(f"could not reach Canvas: {getattr(e, 'reason', e)}")
    write_private(Path(a.out), listing)
    print(f"{len(listing['files'])} files -> {a.out}")
    return 0


# --- log --------------------------------------------------------------------

def read_log(p: Path) -> list[dict]:
    if not p.exists():
        return []
    events = []
    for n, line in enumerate(p.read_text(encoding="utf-8").splitlines(), 1):
        if line.strip():
            try:
                events.append(json.loads(line))
            except ValueError:
                print(f"warning: {p} line {n} is not valid JSON; ignored", file=sys.stderr)
    return events


def folder_key(folder: Path, log: Path) -> str:
    """Relative to the log when it sits above the folder, so the two can move together."""
    home = log.parent
    return "./" + folder.relative_to(home).as_posix() if home in folder.parents and home != Path.home() else str(folder)


def replay(events: list[dict], course: str, folder: str) -> dict[str, dict]:
    """Latest event per path for one course in one folder."""
    state = {}
    for e in events:
        if e.get("event") == "file" and e["course"] == course and e["folder"] == folder:
            if e.get("was"):
                state.pop(e["was"], None)
            state[e["path"]] = e
    return state


def append_log(p: Path, events: list[dict]) -> None:
    p.parent.mkdir(parents=True, exist_ok=True)
    torn = p.exists() and p.stat().st_size and p.read_bytes()[-1:] != b"\n"
    fd = os.open(p, os.O_WRONLY | os.O_CREAT | os.O_APPEND, 0o600)
    with os.fdopen(fd, "a", encoding="utf-8") as f:
        f.write(("\n" if torn else "") + "".join(json.dumps(e, ensure_ascii=False) + "\n" for e in events))
    if os.name == "nt":  # a leading dot hides nothing on Windows
        import ctypes
        ctypes.windll.kernel32.SetFileAttributesW(str(p), 0x2)


# --- plan -------------------------------------------------------------------

def pairs(values: list[str], flag: str) -> dict[str, str]:
    out = {}
    for v in values:
        k, eq, val = v.partition("=")
        if not (k and eq and val):
            sys.exit(f"{flag} takes COURSE=VALUE, got {v!r}")
        if k in out:
            sys.exit(f"{flag} names course {k} twice")
        out[k] = val
    return out


def same_version(a: dict, b: dict) -> bool:
    """Compare what both sides know; different ways of listing know different things."""
    return all(a[k] == b[k] for k in VERSION_KEYS if a.get(k) is not None and b.get(k) is not None)


def canvas_view(e: dict) -> dict:
    """A log entry's sha256 is the local file's; compare Canvas with Canvas."""
    return {**e, "sha256": e.get("canvas_sha256")}


def plan_course(course: str, folder: Path, listing: dict, state: dict, skip: set, restore: set,
                max_mb: float | None = None) -> list[dict]:
    by_id = {e["id"]: e for e in state.values() if e.get("id")}
    local: dict[tuple, list[str]] = {}
    if folder.is_dir():
        for p in folder.rglob("*"):
            if p.is_file() and not p.is_symlink() and not p.name.startswith((".", "~$")):
                local.setdefault((p.name.lower(), p.stat().st_size), []).append(p.relative_to(folder).as_posix())
    items, claimed = [], set()
    listed = {str(f["id"]) for f in listing["files"] if f.get("id")}
    files = [{**f, "id": str(f["id"]) if f.get("id") else None, "path": clean_rel(f["path"])} for f in listing["files"]]
    expected = {f["path"].lower() for f in files}  # a twin in another Canvas folder is not a moved copy
    # Known files first, so a newcomer with the same name cannot take their path.
    files.sort(key=lambda f: (f["id"] not in by_id, f["path"], f["id"] or ""))

    for f in files:
        prev = by_id.get(f["id"]) if f["id"] else None
        if prev is None:
            origin = next((e for e in state.values() if e.get("canvas_path", e["path"]).lower() == f["path"].lower()
                           and not (f["id"] and e.get("id") in listed)), None)
            prev = origin  # re-uploaded under a new id, or listed by a method without ids
        rel = prev["path"] if prev else existing_case(folder, f["path"])
        if rel.lower() in claimed:
            tag = f"({f['id']})" if f["id"] else "(2)"
            rel = with_suffix(rel, tag)
            prev = state.get(rel)
        key = f["id"] or f["path"]
        target = inside(folder, rel)
        item = {"course": course, "folder": str(folder), "key": key, "id": f["id"], "path": rel, "canvas_path": f["path"],
                **{k: f.get(k) for k in VERSION_KEYS}, "url": f.get("url"), "local": f.get("local")}

        here = sha256(target) if target.is_file() else None
        if here is None and key not in restore:  # moved, or organised by hand before the first sync
            size = (prev or f).get("size")
            found = [r for r in local.get((rel.rpartition("/")[2].lower(), size), [])
                     if r.lower() not in claimed | expected and r not in state
                     and (not (prev or {}).get("sha256") or sha256(folder / r) == prev["sha256"])]
            if len(found) == 1 and not target.exists():
                if prev:
                    item["was"] = rel
                    claimed.add(rel.lower())
                rel = item["path"] = found[0]
                target = folder / rel
                here = sha256(target)
        item["before"] = here
        # What we last knew to be Canvas's own bytes; anything else on disk is the student's.
        item["baseline"] = (prev or {}).get("sha256") or here
        # A new date is not proof of new contents; apply compares the fetched bytes with these.
        item["known"] = None if key in restore else (prev or {}).get("sha256")
        item["mine"] = here
        item["backdated"] = bool(prev and f["id"] and prev.get("id") == f["id"] and f.get("modified_at")
                                 and f["modified_at"] < (prev.get("modified_at") or ""))

        if key in skip:
            item["action"] = "declined"
        elif prev and prev["action"] == "declined" and same_version(canvas_view(prev), f) and key not in restore:
            item["action"] = "unchanged"
        elif f.get("locked"):
            item.update(action="locked", unlock=f["locked"])
        elif here is None and prev and same_version(canvas_view(prev), f) and key not in restore:
            item["action"] = "unchanged" if prev["action"] == "removed" else "removed"
        elif here is None:
            item["action"] = "added"
        elif prev is None or prev["action"] == "declined":
            same = f["sha256"] == here if f.get("sha256") else f.get("size") == target.stat().st_size
            item["action"] = "adopted" if same else "conflict"
        elif same_version(canvas_view(prev), f):
            item["action"] = "adopted" if item.get("was") or prev["action"] in ("gone", "removed") else "unchanged"
        elif f.get("sha256") == here:
            item.update(action="adopted", baseline=here)
        else:
            item["action"] = "updated" if here == prev.get("sha256") else "conflict"

        if item["action"] in FETCH and max_mb and (f.get("size") or 0) > max_mb * 1e6 and key not in restore:
            item["action"] = "too_big"  # not logged, so it is listed again until someone fetches it
        if item["action"] == "conflict":  # the student's file stays; Canvas's lands beside it
            base, n = with_suffix(rel, "(Canvas copy)"), 2
            side = base
            while (folder / side).exists() or side.lower() in claimed:
                side, n = with_suffix(rel, f"(Canvas copy {n})"), n + 1
            item.update(path=side, beside=rel, before=None)
            claimed.add(rel.lower())
            if prev:
                item["was"] = rel
        claimed.add(item["path"].lower())
        items.append(item)

    if not listing.get("partial"):
        for rel, e in state.items():
            if rel.lower() not in claimed and e["action"] != "gone":
                items.append({**{k: e.get(k) for k in ("course", "id", "path", "canvas_path", "size", "modified_at")}, "folder": str(folder),
                              "sha256": e.get("canvas_sha256"), "baseline": e.get("sha256"),
                              "key": e.get("id") or rel, "action": "gone"})
    return items


FETCH = ("added", "updated", "conflict")


def cmd_plan(a) -> int:
    maps, listings = pairs(a.map, "--map"), pairs(a.listing, "--listing")
    if set(maps) != set(listings):
        sys.exit("every mapped course needs a listing and every listing a mapping; differing: "
                 + ", ".join(sorted(set(maps) ^ set(listings))))
    folders = {c: Path(v).expanduser().resolve() for c, v in maps.items()}
    for c, folder in folders.items():
        for c2, other in folders.items():
            if c != c2 and (folder == other or other in folder.parents):
                sys.exit(f"courses {c} and {c2} are mapped to the same or nested folders")
        if folder.exists() and not folder.is_dir():
            sys.exit(f"not a folder: {folder}")
    log = Path(a.log).expanduser().resolve()
    events, items = read_log(log), []
    for c, folder in folders.items():
        listing = load_json(listings[c])
        if not isinstance(listing, dict) or "files" not in listing or any("path" not in f for f in listing["files"]):
            sys.exit(f"{listings[c]} is not a listing; make one with list, normalize or scan")
        items += plan_course(c, folder, listing, replay(events, c, folder_key(folder, log)), set(a.skip), set(a.restore),
                             a.max_mb)
    for i in items:
        if i["action"] in FETCH:  # unique per version, so a reused staging folder cannot serve an old file
            tag = "|".join(str(i.get(k)) for k in ("course", "key", *VERSION_KEYS))
            ext = re.sub(r"[^.A-Za-z0-9]", "", Path(i["path"]).suffix)[:12]
            i["stage_as"] = hashlib.sha256(tag.encode()).hexdigest()[:16] + ext
    unknown = (set(a.skip) | set(a.restore)) - {i["key"] for i in items}
    if unknown:
        sys.exit("--skip/--restore matched nothing: " + ", ".join(sorted(unknown)))
    write_private(Path(a.out), {"log": str(log), "map": {c: str(f) for c, f in folders.items()}, "items": items})

    for c, folder in folders.items():
        mine = [i for i in items if i["course"] == c]
        counts = {k: sum(i["action"] == k for i in mine) for k in dict.fromkeys(i["action"] for i in mine)}
        mb = sum(i.get("size") or 0 for i in mine if i["action"] in FETCH) / 1e6
        print(f"\n{c} -> {folder}{'' if folder.exists() else '  (will be created)'}\n"
              f"  {', '.join(f'{v} {k}' for k, v in counts.items()) or 'no files'}; {mb:.1f} MB to fetch")
        for i in mine:
            if i["action"] != "unchanged":
                size = f"  {i['size'] / 1e6:.1f} MB" if i.get("size") else ""
                note = f"  (yours stays: {i['beside']})" if i.get("beside") else ""
                note += f"  (opens: {i['unlock']})" if i.get("unlock") not in (None, True) else ""
                print(f"  {i['action']:<9} {i['path']}{size}{note}  [{i['key']}]")
        back = sum(bool(i.get("backdated")) for i in mine)
        if back:
            print(f"  WARNING: {back} files are dated earlier than the version already synced. Canvas dates only move\n"
                  "  forward, so this listing is probably wrong (created_at used as modified_at?). Rebuild it first.")
    return 0


# --- fetch and apply --------------------------------------------------------

def cmd_download(a) -> int:
    plan, staging = load_json(a.plan), Path(a.staging)
    staging.mkdir(parents=True, exist_ok=True)
    token, failed = os.environ.get("CANVAS_TOKEN"), 0
    for i in (x for x in plan["items"] if x.get("stage_as")):
        out = staging / i["stage_as"]
        if out.exists() and out.stat().st_size == i.get("size"):
            continue
        part = out.with_name(out.name + ".part")
        try:
            if i.get("local"):
                shutil.copyfile(i["local"], part)
            elif i.get("url"):
                for attempt in range(3):
                    try:
                        with open_url(i["url"], token, a.base_url) as r, part.open("wb") as f:
                            shutil.copyfileobj(r, f)
                        break
                    except urllib.error.HTTPError as e:
                        if attempt == 2 or e.code not in (429, 500, 502, 503, 504):
                            raise
                        time.sleep(2 ** attempt)
            else:
                raise ValueError("no URL in the listing")
            os.replace(part, out)
        except (OSError, ValueError) as e:  # HTTPError and URLError are OSErrors
            part.unlink(missing_ok=True)
            failed += 1
            why = f"HTTP {e.code}" if isinstance(e, urllib.error.HTTPError) else getattr(e, "reason", e)
            print(f"  failed    {i['path']}  ({why})")
    print(f"staged in {staging}; {failed} failed")
    return 1 if failed else 0


def place(i: dict, staged: Path) -> str | None:
    """Put one verified file in place. Returns a reason when it did not."""
    if not staged.is_file():
        return "was not fetched"
    if i.get("size") is not None and staged.stat().st_size != i["size"]:
        return f"got {staged.stat().st_size} bytes, Canvas says {i['size']}"
    got = sha256(staged)
    if i.get("sha256") and got != i["sha256"]:
        return "contents do not match the listing"
    if i.get("size") is None and not i["canvas_path"].lower().endswith((".html", ".htm")):
        with staged.open("rb") as f:
            if f.read(512).lstrip().lower().startswith((b"<!doctype html", b"<html")):
                return "is a web page, probably a sign-in page"
    i["local_sha256"] = got
    if got in (i.get("known"), i.get("mine")):  # only the date moved, or the student already has this version
        i["action"] = "removed" if i["mine"] is None else "redated" if got == i["known"] else "adopted"
        if i.get("beside"):  # a planned (Canvas copy) is not needed after all
            i["path"] = i.pop("beside")
            i.pop("was", None)
        return None
    folder = Path(i["folder"])
    folder.mkdir(parents=True, exist_ok=True)
    target = inside(folder, i["path"])
    target.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(prefix=".canvas-sync-", dir=target.parent)
    os.close(fd)
    try:
        shutil.copyfile(staged, tmp)
        os.chmod(tmp, 0o644)
        if (sha256(target) if target.exists() else None) != i["before"]:
            return "changed on disk since the plan; plan again"
        os.replace(tmp, target)
    finally:
        Path(tmp).unlink(missing_ok=True)
    return None


def cmd_apply(a) -> int:
    plan, staging = load_json(a.plan), Path(a.staging)
    log, run = Path(plan["log"]), now()
    events, failed, counts = [], [], {c: {} for c in plan["map"]}
    for i in plan["items"]:
        action = i["action"]
        if action in FETCH:
            try:
                why = place(i, staging / i["stage_as"])
            except OSError as e:
                why = e.strerror or str(e)
            action = i["action"]
            if why:
                failed.append(f"{i['path']}: {why}")
                action = "failed"
        counts[i["course"]][action] = counts[i["course"]].get(action, 0) + 1
        if action in ("unchanged", "locked", "too_big", "failed"):
            continue
        e = {"event": "file", "run": run, "action": action, "course": i["course"], "folder": folder_key(Path(i["folder"]), log),
             "id": i.get("id"), "path": i["path"], "canvas_path": i.get("canvas_path"),
             "size": i.get("size"), "modified_at": i.get("modified_at"),
             "sha256": i.get("local_sha256") or i.get("baseline"),
             "canvas_sha256": i.get("local_sha256") or i.get("sha256")}
        for k in ("was", "beside"):
            if i.get(k):
                e[k] = i[k]
        events.append({k: v for k, v in e.items() if v is not None})
    events.append({"event": "run", "run": run, "map": {c: folder_key(Path(f), log) for c, f in plan["map"].items()}, "counts": counts})
    append_log(log, events)
    for c, n in counts.items():
        print(f"{c}: {', '.join(f'{v} {k}' for k, v in n.items()) or 'no files'}")
    for line in failed:
        print(f"  failed    {line}")
    print(f"log: {log}")
    return 1 if failed else 0


def cmd_history(a) -> int:
    log = Path(a.log).expanduser()
    for e in read_log(log):
        if (a.since and e["run"] < a.since) or (a.course and a.course not in (e.get("course"), *e.get("map", {}))):
            continue
        if e["event"] == "run":
            print(f"{e['run']}  run       " + "; ".join(
                f"{c}: {', '.join(f'{v} {k}' for k, v in n.items())}" for c, n in e["counts"].items()))
        else:
            print(f"{e['run']}  {e['action']:<9} {e['course']}  {e['path']}")
    return 0


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)

    p = sub.add_parser("list", help="needs CANVAS_TOKEN; without --course, prints your active courses")
    p.add_argument("--base-url", required=True, help="https://canvas.example.edu")
    p.add_argument("--course")
    p.add_argument("--out")
    p.set_defaults(fn=cmd_list)

    p = sub.add_parser("normalize")
    p.add_argument("--files", required=True, help="raw /courses/:id/files JSON")
    p.add_argument("--folders", required=True, help="raw /courses/:id/folders JSON, or {id: full_name}")
    p.add_argument("--out", required=True)
    p.set_defaults(fn=cmd_normalize)

    p = sub.add_parser("scan")
    p.add_argument("dir")
    p.add_argument("--out", required=True)
    p.set_defaults(fn=cmd_scan)

    p = sub.add_parser("plan")
    p.add_argument("--map", action="append", required=True, metavar="COURSE=FOLDER", help="from the user, every run")
    p.add_argument("--listing", action="append", required=True, metavar="COURSE=FILE")
    p.add_argument("--skip", action="append", default=[], metavar="KEY", help="do not fetch this version; remembered")
    p.add_argument("--restore", action="append", default=[], metavar="KEY", help="fetch a skipped or removed file again")
    p.add_argument("--max-mb", type=float, metavar="N", help="list files larger than this, but do not fetch them")
    p.add_argument("--log", default=DEFAULT_LOG)
    p.add_argument("--out", required=True)
    p.set_defaults(fn=cmd_plan)

    p = sub.add_parser("download")
    p.add_argument("--plan", required=True)
    p.add_argument("--staging", required=True)
    p.add_argument("--base-url", help="send CANVAS_TOKEN to this origin; pre-signed URLs need no token")
    p.set_defaults(fn=cmd_download)

    p = sub.add_parser("apply")
    p.add_argument("--plan", required=True)
    p.add_argument("--staging", required=True)
    p.set_defaults(fn=cmd_apply)

    p = sub.add_parser("history")
    p.add_argument("--log", default=DEFAULT_LOG)
    p.add_argument("--course")
    p.add_argument("--since", help="ISO date or time")
    p.set_defaults(fn=cmd_history)

    a = ap.parse_args()
    return a.fn(a)


if __name__ == "__main__":
    sys.exit(main())
