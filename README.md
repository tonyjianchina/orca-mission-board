# Mission Board for Orca

[中文说明](README.zh-CN.md) · [Changes](CHANGELOG.md)

Find the tasks that need you across paired Macs. Review a bot question, reply in the original conversation and catch up on completed work without switching between windows.

![Mission Board with sample projects and tasks across three Macs](assets/cover.png)

## Get started

Use Orca 1.4.323 or later in `/Applications/Orca.app` on macOS. In **Settings → Plugins**, install from the Git repository `https://github.com/tonyjianchina/orca-mission-board` at a published version tag, or select a local release folder. Review the permissions and approve the installation in Orca.

Click the counts at the bottom left or run **Open Mission Board**. The board follows Orca’s interface language, using Chinese for Chinese locales and English otherwise. The editor file retains its Chinese name to preserve existing workspaces.

- **Groups** shows bots with board entries in their Orca folders and pinned order within each host. Press ⌘K to search by folder, bot or project, then use [ and ] to move between groups.
- **Needs review** brings requests to the top. A single-choice answer can send immediately. Use Submit for multi-select questions and Enter to send text.
- **Unread** shows completed results until their details load successfully. Renaming a task or updating its timestamp keeps it read. Tasks that resume move to their current column, and new results appear as unread. Use the arrow keys to continue through the original batch and Esc to go back.
- **Open** takes you to the bot chat or project workspace when available. A paired host may open its own window.

![Sample tasks shown in board, detail and unread views](assets/walkthrough.gif)

Archived bot and project results load the last assistant message from the original host and session. If unavailable, the board shows the saved summary or a retry notice.

## What installation changes

The board reads sidebar preferences from the active local Orca profile and the folder and pin entries in Orca's local storage. It falls back to the regular directory when these are unavailable.

Agent status notifications (`agent:read`) and workspace changes trigger a refresh. The board combines bursts of events. With a visible panel or editor, it normally checks agents four seconds after collection ends, reusing bot items and assignments for up to 12 seconds on routine polls. Events, replies and manual refreshes bypass this cache. Hidden boards poll every 60 seconds. Slow or failed reads increase the interval.

Normal use needs no terminal commands, package downloads or edits to Orca.app. The plugin runs as a **trusted worker** with your account’s access. It calls the bundled Orca CLI and host API to read workspaces, agents and bot items on local and paired hosts. A reply goes to the selected session through Orca. Opening the full board creates a dedicated editor file and hides that folder from the project list. Read markers, unread summaries, delivery receipts and layout preferences use plugin storage. There is no analytics service.

## Keep the button on the left

Open Mission Board and choose **Keep icon on left → Turn on** in the footer. A macOS button appears in the free space just below **Customize**. The red badge shows items needing attention. Click to open the full editor. The preference follows the same plugin installation across app updates. If a legacy button is already visible, the new one stays out of the way.

- **Requirements** — The plugin compiles **Mission Board Button** locally from the bundled Objective-C source using Xcode Command Line Tools. The helper needs macOS Accessibility access to locate the toolbar. This system permission may apply to Orca itself or to the helper. Only grant it to an app you trust. After a signature change, check **System Settings → Privacy & Security → Accessibility**, then retry.
- **Visibility** — The button occupies a verified empty slot on the active main window. It hides when the App Rail is collapsed, a menu covers the slot or there is too little room. Check the footer for details. This independent button does not take screenshots, simulate clicks, edit Orca.app or add a login item. Orca's Customize menu cannot reorder it. The bottom-left counts remain available.
- **Removal** — Choose **Left icon → Turn off** to stop the helper and remove the current cached executable. Disabling or uninstalling the plugin stops the process. After uninstalling directly, you may remove the corresponding plugin directory under `~/Library/Application Support/orca/mission-board/resident/` with Orca closed. Manage system permissions separately.

## Optional exact navigation and diagnostics

The independent button needs no additional shortcut integration. Any permission already given for automatic recovery of the optional integration remains separate. Manage it under **Shortcut & diagnostics**.

Basic mode works on Orca 1.4.323 and later. It can request a Bot chat or open the owning workspace. On a paired Mac, a CLI request only confirms dispatch. Copying links works independently. Reopening a link without a card requires exact navigation.

Starting in v1.6.2, open **Shortcut & diagnostics** and select **Enable exact navigation and recover after upgrades**. Once installation passes verification, the board saves your choice for this Mac. On startup after a compatible Orca 1.4.x upgrade, it checks the new build and attempts to restore navigation. Look for **Automatic recovery is on for this Mac** to confirm.

Choose **Enable for this build only** for a single installation. Updating the plugin preserves earlier choices, including revocations. If exact navigation is already active, choose **Allow automatic recovery after upgrades** to opt in without reinstalling it.

In v1.6.3, **Original chat** asks Orca to select the chat in the window that owns its workspace or detached tab. For an older integration, open **Shortcut & diagnostics** and choose **Update cross-window navigation** or **Update cross-window navigation and model switching**, then **View → Reload** in the board window.

Recovery requires a strictly newer Orca 1.4.x release, a qualified Electron and generator pair, matching plugin identity and permissions, and all profiles enabled. Reinstalls, downgrades or uncertain continuity pause automatic recovery. Same-version replacements and external removal require explicit action. Orca 1.5.x, 2.x and unqualified runtimes stay in basic mode. This release installs no login item or additional Bot badge patch.

**Changing the renderer makes strict application signature verification fail.** Python 3.9+ verifies a temporary factory copy first. Control records and read-only backups live under `~/Library/Application Support/orca/mission-board/rail-state/`. Use **Revoke and restore** before uninstalling. Revocation survives a failed restore. A recognized grouping preference or independent badge modification is preserved and may still affect signature checks.

Exact navigation requires a fresh handshake in the originating window. Local success without a new matching remote receipt is reported as local only. A reload reminder appears once for a known stale window. The integration checks native read sync during installation and authorized recovery. Orca 1.4.324 and 1.4.326 passed isolated replay. For an existing installation, choose **Update and check read sync** when offered, then reload the window. Only uniquely matched local completions sync. If the check fails, diagnostics shows the reason and the board keeps local read receipts.

From the extracted plugin directory, inspect the state, resume an interrupted transaction if present, or explicitly revoke and restore offline.

```sh
python3 -IB rail/restore.py audit
python3 -IB rail/restore.py recover
python3 -IB rail/restore.py revoke-revert
```

Use `revoke` to stop access without changing the application or `revert` for an independent restore. In `conflict-manual-recovery`, preserve the control directory and displaced files. Automatic writes stop. An unknown reconstructable patch only allows explicit restore. A corrupted script cannot be restored automatically.

## Choose a model for a reply

With the optional integration active on a supported build, click the current model beside **Reply**. For an **Other** answer, focus the text box to reveal the control. This opens Orca’s own model picker. Search for a model or agent, then adjust reasoning and Fast mode where available. Closing the picker applies your selection to the original conversation. Your draft stays in place until you send it.

The integration checks the native picker and session controls together. Orca 1.4.326 supports both. On 1.4.324 or when these checks fail, the sidebar keeps ordinary replies available and hides the model control.

Changing agents stages a selection for the next message. You can cancel the selection before sending. Orca determines which agent actually runs. Changing the owner's Bot Home chat can also change the Bot's default for new chats, automations and groups. The board asks for a second confirmation there.

If cross-window navigation already works, choose **Shortcut & diagnostics → Update to enable model switching** and reload the window. Updating changes the renderer and invalidates strict signature verification. Basic replies remain available without this integration.

Version 1.7.0 requests `agent:read` for status updates. Review the plugin permissions during the upgrade. If automatic recovery is paused, review the source and permissions, then choose **Allow automatic recovery after upgrades** to opt in again. Updating navigation or the model picker alone never grants recovery.

## Copy and open a chat link

Click **Copy original chat link** next to the title in the detail pane. Paste the link into the board’s task search box and press Enter or click **Open**. With direct navigation enabled, you can find a chat after its card leaves the board, as long as its history and the host connection are available. Workspaces and terminals without a chat ID have no copy button.

A board link (`orca-board://session/…?host=…`) includes only the session ID and the host selector as known to the Mac that copied it. Open it in Mission Board on that Mac. If clipboard access is unavailable in the isolated panel, the worker writes the validated link using macOS `pbcopy`.

## Development

Use Node.js 22.14+ and a clean checkout. Keep dependencies outside the plugin tree.

```sh
qa="$(mktemp -d)"
mkdir "$qa/plugin"
git archive HEAD | tar -x -C "$qa/plugin"
cp native/package*.json "$qa/"
npm ci --prefix "$qa" --ignore-scripts --no-audit --no-fund
(cd "$qa/plugin" && node --test)
orca plugin check . --json
```

Run `node rail/test_navigation.cjs`, `python3 -B -m unittest discover -s rail -p 'test_*.py' -v` and `bash rail/check-archive.sh`. Rebuild the vendored analyzer and templates using `node rail/build-analyzer.cjs` and `node rail/build-bridge.cjs` with the pinned native lockfile dependencies on Node's search path. See [third-party notices](rail/vendor/THIRD_PARTY_NOTICES.txt).

On macOS, `BOARD_RUN_ISOLATED_INTEGRATION=1` opts into the matching release clone test. For the release lab, point `BOARD_QA_ROOT` at the React test tools, `BOARD_ELECTRON` at the matching standalone Electron executable and `BOARD_EXPECTED_ELECTRON` at the framework version. Run `python3 -B rail/test_loader.py`. The isolated runner alone accepts `BOARD_ALLOW_UNQUALIFIED_TEST=1` for initial evidence collection. All four base checks must pass before adding the pair to [qualified runtimes](rail/qualified-runtimes.json). Native read sync additionally requires a passing read replay for the runtime and a fresh check of the installed build. Do not distribute local builds of Orca's native components. See [release notes](CHANGELOG.md) for compatibility.

[MIT](LICENSE) for Mission Board. Bundled [markdown-it](https://github.com/markdown-it/markdown-it) and [DOMPurify](https://github.com/cure53/DOMPurify) retain their respective licenses.
