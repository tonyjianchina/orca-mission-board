# Mission Board for Orca

[中文说明](README.zh-CN.md) · [Changes](CHANGELOG.md)

Find the tasks that need you across paired Macs. Review a bot question, reply in the original conversation and catch up on completed work without switching between windows.

![Mission Board with sample projects and tasks across three Macs](assets/cover.png)

## Get started

Use Orca 1.4.323 or later in `/Applications/Orca.app` on macOS. In **Settings → Plugins**, install from the Git repository `https://github.com/tonyjianchina/orca-mission-board` at a published version tag, or select a local release folder. Review the permissions and approve the installation in Orca.

Click the counts at the bottom left or run **Open Mission Board**. The board follows Orca’s interface language, using Chinese for Chinese locales and English otherwise. The editor file retains its Chinese name to preserve existing workspaces.

- **Groups** organizes work by host, bot and project. Press ⌘K to search, then use [ and ] to move between groups.
- **Needs review** brings requests to the top. A single-choice answer can send immediately. Use Submit for multi-select questions and Enter to send text.
- **Unread** filters completed tasks. Opening a result marks it read. Use the arrow keys to continue reading and Esc to go back.
- **Open** takes you to the bot chat or project workspace when available. A paired host may open its own window.

![Sample tasks shown in board, detail and unread views](assets/walkthrough.gif)

Archived bot and project results load the last assistant message from the original host and session. If unavailable, the board shows the saved summary or a retry notice.

## What installation changes

Normal use needs no terminal commands, package downloads or edits to Orca.app. The plugin runs as a **trusted worker** with your account’s access. It calls the bundled Orca CLI and host API to read workspaces, agents and bot items on local and paired hosts. A reply goes to the selected session through Orca. Opening the full board creates a dedicated editor file and hides that folder from the project list. Read markers, unread summaries, delivery receipts and layout preferences use plugin storage. There is no analytics service.

## Keep the button on the left

Open Mission Board and choose **Keep icon on left → Turn on** in the footer. A macOS button appears in the free space just below **Customize**. The red badge shows items needing attention. Click to open the full editor. The preference follows the same plugin installation across app updates. If a legacy button is already visible, the new one stays out of the way.

- **Requirements** — The plugin compiles the bundled Objective-C source locally using Xcode Command Line Tools. The helper needs macOS Accessibility access to locate the toolbar. This system permission may apply to Orca itself or to the helper. Only grant it to an app you trust. After a signature change, check **System Settings → Privacy & Security → Accessibility**, then retry.
- **Visibility** — The button occupies a verified empty slot on the active main window. It hides when the App Rail is collapsed, a menu covers the slot or there is too little room. Check the footer for details. This independent button does not take screenshots, simulate clicks, edit Orca.app or add a login item. Orca's Customize menu cannot reorder it. The bottom-left counts remain available.
- **Removal** — Choose **Left icon → Turn off** to stop the helper and remove the current cached executable. Disabling or uninstalling the plugin stops the process. After uninstalling directly, you may remove the corresponding plugin directory under `~/Library/Application Support/orca/mission-board/resident/` with Orca closed. Manage system permissions separately.

## Legacy integration

The optional legacy shortcut requires Python 3.9+ and Node.js. Enabling it backs up and changes a renderer script in Orca.app, which may affect signature checks. Changes take effect the next time the window loads. Use **Legacy integration → Restore original** before uninstalling. Backups live in `~/Library/Application Support/orca/mission-board/rail-backups/`. An app update does not grant permission to patch the next build. The independent button works without this integration.

The shortcut recognizes specific 1.4.323, 1.4.324 and 1.4.326 builds. On verified 1.4.324 and 1.4.326 builds, enable the shortcut and reload the window to open local or paired chats directly in the originating window. Orca can restore a closed tab from the original host’s history. Native read synchronization is specific to 1.4.324. Version 1.4.326 uses board-local read state. Existing shortcuts are detected without rewriting them. The plugin does not install a login item or the separate bot badge modification.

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

On a supported Mac, run `python3 -B rail/test_restore.py` to test isolated copies. Do not distribute local builds of Orca's native components. See [release notes](CHANGELOG.md) for compatibility.

[MIT](LICENSE) for Mission Board. Bundled [markdown-it](https://github.com/markdown-it/markdown-it) and [DOMPurify](https://github.com/cure53/DOMPurify) retain their respective licenses.
