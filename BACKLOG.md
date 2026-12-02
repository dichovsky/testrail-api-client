# BACKLOG

> **Agent Rules:** Write short descriptions. When you complete a task, remove it from this file. Then append it to `docs/archive/BACKLOG-ARCHIVE.md`.

Archive file: [`docs/archive/BACKLOG-ARCHIVE.md`](docs/archive/BACKLOG-ARCHIVE.md). The archive file stores detailed notes and completed items.

## 🔒 Security

## 📚 Spec Parity

- [ ] **Request controls for response-driven lists** — TestRail 10.10 documents offset and cursor pagination for datasets, groups, roles, and variables. The client still uses server-driven continuation for them. See [Remaining gaps](docs/TESTRAIL-10.7.0-COMPATIBILITY.md#remaining-gaps). **Trigger:** a user needs page-size or cursor control on one of these lists.

## 🏗️ Architecture

## 🤖 Skill

- [ ] **Localization (non-English)** — Translate the skill file. **Effort:** L (translation and per-language generator). **Trigger:** documented non-English users.
- [ ] **Multi-version skill management** — Support side-by-side skill installations for multiple package versions. **Effort:** M. **Trigger:** monorepos that pin multiple versions.
- [ ] **Claude Code plugin marketplace publish** — Publish to a separate distribution channel. **Effort:** M (process and metadata). **Trigger:** an official Claude Code marketplace is available.

## 🧪 QA

- [ ] **Run each recipe command through the CLI** — Extract the `testrail` commands from `skill/reference/recipes.md`. Run each command with `--dry-run` or a mocked `fetch`. Check the exit code. **Effort:** M. **Trigger:** a recipe command that the CLI rejects.
