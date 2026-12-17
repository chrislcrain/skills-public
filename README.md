# skills

Skills I use with Claude. Each skill is a folder holding a `SKILL.md`, grouped by what it is for.

## school

| Skill | What it does |
| --- | --- |
| [bore](school/bore/SKILL.md) | Turns course materials into an interactive concept lab: one lab per lecture, with short slide decks whose visuals you can move, and drills that make new problems, name the likely mistake and give hints. |
| [canvas-sync](school/canvas-sync/SKILL.md) | Syncs Canvas course files into folders you choose, without overwriting your edits. Works with a connector, an API token, a browser or hand-downloaded files, and keeps one hidden log of every change. |
| [case-prep](school/case-prep/SKILL.md) | Prepares a business case for class: the economics per unit against a named rival, a position, and short comments to say when called on. Includes a worked example. |

## engineering

| Skill | What it does |
| --- | --- |
| [text-to-ship](engineering/text-to-ship/SKILL.md) | Turns the texts someone sends you about your web app into code changes. Reads only their messages about the app, makes and checks the change, and stops at a pull request unless you allow merging or deploying. |
| [idea-to-ontology](engineering/idea-to-ontology/SKILL.md) | Turns an app or business idea into a data model with dated, sourced facts and sample data, and a prompt for an AI app builder if you want one. |

## Install

- **Claude Code:** copy the skill's folder into `~/.claude/skills/`.
- **Claude apps:** zip the skill's folder and upload it under Settings → Capabilities → Skills.
