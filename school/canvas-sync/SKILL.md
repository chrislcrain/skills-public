---
name: canvas-sync
description: Sync files from Canvas LMS courses into local folders, adding new and updated files without ever overwriting the student's own edits. Works with any way of reaching Canvas (connector, API token, browser, or files downloaded by hand) and keeps one hidden running log of every change. Use when asked to sync, pull, download or refresh course files, slides, readings or handouts from Canvas, or to find out what is new in a course.
---

# Canvas sync

Copies course files from Canvas into folders the user names. The folders are the user's: they may already hold notes, annotated copies and their own organization. The sync adds what is missing, updates what Canvas changed, and leaves everything else alone. It only reads from Canvas and never deletes a local file.

`scripts/canvas_sync.py` (Python 3.9+, no dependencies) decides what changed and puts files in place. It runs on the user's own computer, where the folders are. How the file list and the files are obtained is up to you. Run the script with `--help` for all options.

## 1. Get the course-to-folder mapping

The user must state, **on every run**, which course goes to which folder. For example:

> Statistics 101 → ~/Documents/School/Stats
> Microeconomics → ~/Documents/School/Micro

If the request does not include it, ask, and stop until they answer. Do not reuse a mapping from the log, memory, an earlier conversation or a folder whose name happens to match. You may list their courses to help them choose. A scheduled run needs the mapping written into its prompt.

Resolve each course name to its Canvas course id (the number in `/courses/<id>`). If a name matches more than one course, such as two terms of the same class, ask which.

## 2. Choose how to reach Canvas

Use the method the user names. Otherwise use one that is already connected and can return **original files**, not only extracted text. Different methods can be mixed: one for the list, another for the files.

| Method | File list | Files |
| --- | --- | --- |
| Connector or CLI | Save the raw `/courses/:id/files` and `/courses/:id/folders` results (all pages), then `normalize` | `download` if the list has working links, otherwise the connector's own download |
| Canvas API token | `list` | `download` |
| Signed-in browser | Read the course's Files or Modules pages and write a listing (format below) | The browser's downloads |
| Downloaded by hand | User downloads and unzips the files, then `scan` | `download` copies them from that folder |

If no method is given and none is available, suggest an API token and walk the user through the next section. If their school does not let students create tokens, offer the by-hand method.

**Listing format**, for anything the script has no command for. Only `path` is required, but include `size` and `modified_at` whenever Canvas shows them, because they are how changes are noticed:

```json
{"partial": false, "files": [
  {"id": "123", "path": "Week 1/Slides.pdf", "size": 48213, "modified_at": "2026-01-12T15:00:00Z", "url": null, "locked": false}
]}
```

**Never retype or summarize a file list.** Save the tool's raw result to a file and run `normalize` on it, however short the list is. Copying by hand is how fields get mixed up: `modified_at` is the date the contents changed, while `created_at` and `updated_at` are different dates, and using one of them makes unchanged files look new. If the date contents changed is not available, leave `modified_at` out.

Set `partial` to true if the list may not cover the whole course, so missing files are not reported as gone from Canvas.

### Canvas API token

A token gives the same access as the user's password. **Never ask for it in chat, and never put it in a command argument, a file in the synced folders, or the log.** If the user pastes one into the conversation, tell them to delete it in Canvas and create another.

1. In Canvas, the user opens **Account → Settings → Approved Integrations → New Access Token**, names it, and sets a near expiry date. Canvas shows the token once.
2. They store it themselves, in their **own terminal window**, not through you:
   - **macOS:** `security add-generic-password -U -a "$USER" -s canvas-token -w` (it prompts for the token)
   - **Linux:** `secret-tool store --label="Canvas token" service canvas-token` (it prompts)
   - **Windows PowerShell:** `Read-Host "Token" -AsSecureString | ConvertFrom-SecureString | Set-Content "$HOME\.canvas-token"` (encrypted to their Windows account)
   - **Password manager with a CLI:** use that, exposed as `CANVAS_TOKEN`.
3. You load it only into the commands that need it (`list` and `download`), without printing it:
   - **macOS:** `CANVAS_TOKEN="$(security find-generic-password -s canvas-token -w)" python3 …`
   - **Linux:** `CANVAS_TOKEN="$(secret-tool lookup service canvas-token)" python3 …`
   - **Windows PowerShell:** `$env:CANVAS_TOKEN = [Net.NetworkCredential]::new('', (Get-Content "$HOME\.canvas-token" | ConvertTo-SecureString)).Password; python …; Remove-Item Env:CANVAS_TOKEN`

If there is no secret store, use the by-hand method instead of asking for the token. Tell the user they can delete the token in the same Canvas settings page at any time.

## 3. Plan

Keep listings, plans and downloads in a temporary directory outside the synced folders. They can contain links that work without a sign-in.

```bash
S=<path to this skill>/scripts/canvas_sync.py
T=<temporary directory>

python3 $S list --base-url https://canvas.example.edu                                # course ids
python3 $S list --base-url https://canvas.example.edu --course 101 --out $T/101.json
# or: python3 $S normalize --files files.json --folders folders.json --out $T/101.json
# or: python3 $S scan ~/Downloads/course_files --out $T/101.json

python3 $S plan --map "101=$HOME/Documents/School/Stats" --listing "101=$T/101.json" --out $T/plan.json
```

Repeat `--map` and `--listing` for each course. `plan` changes nothing. It prints each difference with the file's key in brackets:

| Action | Meaning |
| --- | --- |
| `added` | New on Canvas; will be downloaded |
| `updated` | Canvas has a new version and the local copy is untouched; will be replaced |
| `conflict` | The local file differs from what was synced; it stays, and Canvas's version lands beside it as `name (Canvas copy).ext` |
| `adopted` | Already on disk, or moved by the user; recorded where it is, not downloaded |
| `redated` | Only appears after `apply`: Canvas has a new date but the same contents, so nothing was written |
| `removed` | The user deleted or renamed it; it is not downloaded again |
| `declined` | The user chose to skip this version |
| `locked` | Not open to students yet |
| `too_big` | Larger than `--max-mb N`, if you passed it; not fetched, and listed again next time |
| `gone` | No longer on Canvas; the local copy stays |

Show the user the plan: counts, names and total size per course, with conflicts and very large files called out. Wait for a yes, unless they already told you to go ahead or this is a scheduled run. To leave a file out, plan again with `--skip KEY`; it stays out until Canvas has a new version. `--restore KEY` brings back a skipped or removed file. If the plan prints a `WARNING` about earlier dates, the listing is wrong: rebuild it from the raw result and plan again. A scheduled run must stop there and report it instead of applying. If a folder that was synced before shows mostly `added` files, suspect a wrong mapping or a mangled listing and check before going on.

## 4. Fetch and apply

```bash
python3 $S download --plan $T/plan.json --staging $T/files --base-url https://canvas.example.edu
python3 $S apply --plan $T/plan.json --staging $T/files
```

When fetching another way, skip `download` and save each file to the staging directory under the `stage_as` name given in `plan.json`.

A new date on Canvas does not always mean new contents. `apply` compares what it fetched with the last synced version and with the file on disk, and when the contents match it records the date and writes no file and no copy.

`apply` also checks each file's size, refuses sign-in pages saved as documents, and refuses to replace a file that changed after the plan was made. Failed files are not logged, so the next run offers them again. Delete the temporary directory afterwards.

## 5. Report

For each course: how many files were added, updated and already there. Then name only the exceptions: conflicts, locked files with their opening dates, skipped files and failures. If a file is only a link to a reading hosted elsewhere, such as a publisher or library page, say so; the user has to open those with their own sign-in.

## The log

Every run appends to one file for all courses: `~/.canvas-sync.jsonl`. It is hidden by default in Finder, Explorer and `ls`, and only the user can read it. No other tracking files are written, and nothing is added to the course folders except course files.

The log is both the history and the memory of what was synced, so do not edit, trim or delete it. It holds file names, folder paths, sizes and dates, never tokens or download links. For "what changed this month?", use:

```bash
python3 $S history --since 2026-01-01 [--course 101]
```

`--log PATH` on `plan` and `history` keeps the log somewhere else, such as in a hidden file beside the course folders. Folders below it are then recorded relative to it, so they can be moved or mounted elsewhere together. Use the same log every time.

If the log is missing, or a course is mapped to a new folder, the next run compares by name and size: matching files are adopted, and differing ones are treated as conflicts, so nothing is lost.
