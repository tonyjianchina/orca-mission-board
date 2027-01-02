# Mission Board for Orca

[中文说明](README.zh-CN.md) · [Changes](CHANGELOG.md)

Find the tasks that need you across paired Macs. Review a bot question, reply in the original conversation and catch up on completed work without switching between windows.

![Mission Board with sample projects and tasks across three Macs](assets/cover.png)

## Get started

Use Orca 1.4.323 or later in `/Applications/Orca.app` on macOS. In **Settings → Plugins**, install from `https://github.com/tonyjianchina/orca-mission-board` at a published version tag, from the Orca community catalog, or select a local release folder. Review the permissions and approve the installation in Orca.

Click the counts at the bottom left or run **Open Mission Board**. The board follows Orca’s interface language, using Chinese for Chinese locales and English otherwise. The editor file retains its Chinese name to preserve existing workspaces.

- **Groups** shows bots with board entries in their Orca folders and pinned order within each host. Press ⌘K to search by folder, bot or project, then use `[` and `]` to move between groups.
- **Needs review** brings requests to the top, followed by **Completed**, **Running** and **Waiting**. A single-choice answer can send immediately. Use Submit for multi-select questions and Enter to send text.
- **Unread** shows completed results in the board's local read state until their details load successfully. Renaming a task or updating its timestamp keeps it read. Tasks that resume move to their current column, and new results appear as unread. Use the arrow keys to continue through the original batch and Esc to go back.
- **Open** opens the bot chat via Orca CLI or opens the owning workspace when available. On a paired Mac, a CLI request confirms dispatch to that host.

Archived bot and project results load the last assistant message from the original host and session via Orca CLI. If unavailable, the board shows the saved summary or a retry notice.

Bot home chats using their default title display as `<Bot name> · Home chat` in English and `【<Bot name>】-主对话` in Chinese (falling back to `Home chat` / `主对话` when empty), while custom titles, bot items and project sessions stay unchanged.

## Optional link to the Full Edition

**Get full edition** opens the [edition comparison and download page](https://mission-board.c6silab.com/en/#download) in your default browser through Orca’s public `shell.openExternal` API. Only a click or keyboard activation requests the page. Orca may ask you to confirm. Cancelling leaves the board unchanged. No task information is added to the URL. The board does not download or install anything.

The Community Edition can open bot chats and workspaces. The independently distributed Full Edition can locate an original chat tab across connected windows when precise navigation is enabled and the target can be identified. It is outside the Orca community review process. **On compatible installations it backs up and modifies Orca.app interface scripts by default, which breaks strict code signature verification.** Both editions use the same plugin ID and cannot be installed together. Restore any Full Edition changes before uninstalling it to switch back.

## Runtime boundaries and local read-only reads

Mission Board runs strictly through Orca's official plugin APIs and bundled CLI (`/Applications/Orca.app/Contents/Resources/bin/orca`), plus the documented local read-only reads below. It **never modifies `/Applications/Orca.app`**, never loads internal modules or renderer assets from `app.asar.unpacked`, installs no login items, and uses no analytics service.

### Local read-only reads

While no official Orca Host API covers sidebar grouping preferences or local attachment previews, Mission Board performs four strictly local, read-only reads under `~/Library/Application Support/orca/` (relative paths below). **Once official Orca Host APIs cover these capabilities, Mission Board will migrate to them.**

1. `orca-profile-index.json` — read and validated to locate the active `activeProfileId`.
2. `profiles/<activeProfileId>/profile-state.db` — queried in read-only mode via `/usr/bin/sqlite3 -init /dev/null -batch -readonly` for bot sidebar metadata, UI ordering and folder mirrors.
3. `Local Storage/leveldb/<digits>.log` and `<digits>.ldb` (in the `~/Library/Application Support/orca/` root, alongside `profiles/`) — parsed directly as read-only bytes without opening a LevelDB write lock to read bot folder and pin preferences, falling back to the standard directory if unavailable.
4. `agent-session-attachments/<UUID>/<filename>` — read in base64 chunks (up to 50 MiB, verified by selected event ID, revision, index, `realpath` and `O_NOFOLLOW`) to preview image attachments on local bot questions and recent illustrated comments.

### Other local reads and writes

- **Host & task queries**: runs `/bin/hostname` (lazily on local fallback) and `/Applications/Orca.app/Contents/Resources/bin/orca` together with Orca Host APIs to read hosts, workspaces, agents, projects, bots, items, dispatches, automation schedules and recent chat messages. It does not scan conversation databases directly.
- **Relative task file links**: checks backtick-quoted `.md` paths inside local task descriptions with `realpath` and `stat` within the owning worktree, then opens clicked files through the Orca CLI.
- **Dedicated board workspace**: opening the full-screen editor creates `~/Library/Application Support/orca/mission-board/任务看板/任务看板.orcaboard` if missing and calls `orca repo hide` to hide that dedicated folder workspace from the local project sidebar (the `.orcaboard` file remains on disk and is reused across updates).
- **Plugin storage & replies**:
  - Refreshing and marking results read update plugin private storage (`completion-v2`: seen markers, unread summaries and round tracking).
  - Resizing the sidebar or detail drawer saves widths in plugin private storage (`sidebarWidth`, `drawerWidth`).
  - Submitting choices or text replies records per-question delivery receipts in plugin private storage before sending via `orca agent send`.
  - Copying a chat link falls back to macOS `/usr/bin/pbcopy` if async clipboard access is denied in the isolated panel.

### Refresh cadence and read-state scope

Agent status notifications (`agent:read`) and workspace changes trigger a refresh. The board combines bursts of events. With a visible panel or editor, it normally checks agents four seconds after collection ends, reusing bot items and assignments for up to 12 seconds on routine polls. Events, replies and manual refreshes bypass this cache. Hidden boards poll every 60 seconds. Slow or failed reads increase the interval.

Read state is tracked locally in plugin storage (`completion-v2`) and does not sync bidirectionally with Orca's native unread dot. If a task finishes a second round between two polls without an observed active state, and both its closing timestamp and preview hash are unchanged, the previous round may remain read.

## Copy and open a chat link

Click **Copy original chat link** next to the title in the detail pane. Paste the link into the board’s task search box and press Enter or click **Open** to jump to that task when it is present in the current board with an openable bot chat or workspace. Workspaces and terminals without a chat ID have no copy button.

A board link (`orca-board://session/…?host=…`) includes only the session ID and the host selector as known to the Mac that copied it.

## Upgrading from v1.7.x or earlier

Version `1.8.0` removes the optional `Orca.app` renderer integration (activity bar shortcut, cross-window exact navigation, native model picker and native read sync) as well as internal `app.asar.unpacked` module/renderer loading. Details render using the bundled `markdown-it` and `DOMPurify`.

- **If you previously enabled the optional renderer integration in v1.7.x or earlier**: updating the plugin to `1.8.0` does **not** automatically revert changes already written to `/Applications/Orca.app`. Revert using your previous version's supported restore flow before upgrading, or reinstall an unmodified official `Orca.app` if renderer edits remain.
- **Historical changelog entries** mentioning `rail/restore.py` apply only to those earlier versions; `rail/` has been removed in `1.8.0`.

## Development

Use Node.js 22.14+ and a clean checkout. Keep test dependencies outside the plugin tree.

```sh
qa="$(mktemp -d)"
mkdir "$qa/plugin"
git archive HEAD | tar -x -C "$qa/plugin"
cp .github/test-deps/package*.json "$qa/"
npm ci --prefix "$qa" --ignore-scripts --no-audit --no-fund
(cd "$qa/plugin" && node --test)
orca plugin validate . --json
orca plugin check . --json
```

[MIT](LICENSE) for Mission Board. Bundled [markdown-it](https://github.com/markdown-it/markdown-it) and [DOMPurify](https://github.com/cure53/DOMPurify) retain their respective licenses.
