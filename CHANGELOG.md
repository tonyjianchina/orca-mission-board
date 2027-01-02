# v1.8.3

- Bot 主对话卡片使用默认名称时，中文界面显示为 `【<Bot 名>】-主对话`（例如 `【余光】-主对话`、`【OPC 经营看板】-主对话`），英文界面显示为 `<Bot 名> · Home chat`。Bot 名为空或仅空白时回退为「主对话」/ `Home chat`，并防止重复拼接。
- 卡片列表、悬停提示（tooltip）、右侧详情抽屉头部以及旧版跨天未读归档恢复保持一致；普通非主对话、Bot 事项卡、项目会话及卡片底部元数据保持不变。
- 社区版不修改 Orca.app。本次更新不增加权限。

- Bot home chat cards using their default title now display the Bot name prefix: `<Bot name> · Home chat` in English and `【<Bot name>】-主对话` in Chinese (falling back to `Home chat` / `主对话` when the Bot name is empty or whitespace, without duplicating prefixes).
- Card lists, tooltips, the detail drawer header and restored legacy unread archives stay consistent. Custom titles, bot items, project sessions and card footer metadata remain unchanged.
- Community Edition leaves Orca.app untouched and requires no new permissions.

# v1.8.2

- 默认卡片改用 12 px 标题和 11 px 正文，缩小段间留白，方便在同一屏浏览更多任务。标题仍可显示三行，任务说明和进展各保留两行。
- 常规卡片将归属、时间和直达操作排在一行。待处理卡片保留两行底栏，处理和直达按钮仍有 24 px 的可点击高度。单行模式和快捷键保持不变。
- 社区版不修改 Orca.app。本次更新不增加权限。

- Default cards use 12 px titles and 11 px body text with tighter spacing. Titles still span up to three lines, with two lines each for context and progress.
- Standard cards put ownership, time and Open on one line. Cards that need review keep a two-line footer with 24 px click targets for Review and Open. Compact rows and shortcuts are unchanged.
- Community Edition leaves Orca.app untouched and requires no new permissions.

# v1.8.1

- Restored the sidebar’s Expand button when Orca exposes the editor API in both views.
- 修复 Orca 在侧栏和编辑区都提供文档接口时，侧栏缺少“宽屏”按钮的问题。
- The board title now includes an optional link to the [Full Edition comparison and download page](https://mission-board.c6silab.com/en/#download). A shorter link fits the sidebar. Orca handles the user gesture and confirmation through `shell.openExternal`. No new permissions, automatic downloads or installation.
- Exact cross-window navigation requires the separate Full Edition and a compatible setup. Full Edition modifies compatible Orca.app interface scripts by default, which breaks strict signature verification. Community Edition does not change Orca.app.
- 宽屏标题旁新增[完整版官网入口](https://mission-board.c6silab.com/#download)，窄栏保留短链接。仅在点击或键盘激活后请求打开网页，无新增权限，不自动下载安装。跨窗口精准跳转需要单独安装完整版并满足兼容条件。完整版默认修改兼容的 Orca.app 界面脚本，导致严格签名校验失败。社区版不修改 Orca.app。

# v1.8.0

- Community catalog release: removed the optional `/Applications/Orca.app` renderer patching subsystem (`rail/`, `upgrade_watch.py`, activity bar button, cross-window exact navigation, native model picker, and bidirectional native read sync) along with the `syncRead` / `navigatePaired` commands and `bot-replies` / `navigation` / `board-bridge` status bar items.
- Removed all `app.asar.unpacked` internal module and renderer asset loads (`attachments.mjs` now uses a standalone validated comment parser; `native/` and `panel/native-detail.js` are removed and detail prose uses bundled `markdown-it` and `DOMPurify`).
- Documented the four local read-only reads (`orca-profile-index.json`, `profiles/<activeProfileId>/profile-state.db`, `Local Storage/leveldb`, `agent-session-attachments`) in `README.md` and `README.zh-CN.md` with a commitment to migrate once official Orca Host APIs cover them.
- Tightened `showBoard` installation key verification, preserved `/clear` session-alias locking and per-question receipt objects, removed name-based fallback inference for ambiguous or archived Bots, and refreshed storefront visuals.
- **Upgrade note**: updating to `1.8.0` does not automatically revert renderer changes made by `<=1.7.x`. Revert using the prior version's restore flow before upgrading, or reinstall an unmodified official `Orca.app` if previous modifications remain.

# v1.7.3

- 更新看板后，同一 Orca 构建中已验证兼容的旧窗口可自动恢复跳转。重连期间首次点击「原会话」会等待当前窗口响应。*(Historical v1.7.3 note; exact navigation bridge removed in v1.8.0.)*
- 跳转超时或窗口未响应时，按钮下方会提示按 ⌘R 重新加载当前 Orca 窗口。任务更新和草稿提示仍可见。
- Compatible windows on the same Orca build reconnect after a board update. The first click waits for the originating window to respond.
- If navigation times out or the window stops responding, a hint below the button explains how to reload with ⌘R. Task and draft notices stay visible.

# v1.7.2

- 「状态」和「分组」视图将「最近完成」移到「待我处理」右侧。顶部筛选按钮也按新顺序排列。
- Both views now show Completed immediately after Needs review, followed by Running and Waiting. The status filters follow the same order.

# v1.7.1

- Embed the button in Orca's activity bar alongside exact navigation. The floating helper and its Accessibility permission are retired. Users who previously enabled only that helper can activate the embedded button in **Activity bar**.
- Check for upgrades on startup and once a minute while automatic recovery is enabled. Verify a newer compatible build before restoring the button. Save your draft and reload a window that still shows the previous interface.
- Detect native read sync from its read and unread behavior rather than a fixed build list. Installation and authorized recovery verify the read replay on an isolated copy; failures fall back to board-local reads with the reason shown in diagnostics.
- Orca 1.4.324 and 1.4.326 passed isolated read replay in both directions. Existing installations can choose **Update and check read sync**, then reload the window. Only uniquely matched local completions sync.

# v1.7.0

- Keep Previous, Next and the arrow keys available when a completed task changes or its details fail to load. Reload an updated result in place without losing your reading order.
- Keep a result read across title and timestamp changes. Return active tasks to their current column and flag new completions separately.
- Open Orca’s native model picker from the reply sidebar on compatible builds. Search models and agents, adjust reasoning and Fast mode, and keep the current draft. Stage or cancel a different agent for the next message. Require a separate confirmation for Bot Home defaults.
- Reuse the optional exact navigation integration and keep ordinary replies available in basic mode. On the same Orca version, update the integration explicitly from **Shortcut & diagnostics** and reload the window. The update preserves recovery settings and changes the renderer, which invalidates strict application signature verification.
- Follow Orca’s Bot folders and pinned order. Search and collapse folders, and distinguish Bots with identical names on the same host.
- Refresh on agent and workspace events. Poll visible panels more often, reuse recent task data and slow down when hidden or after failures. This version requests `agent:read` for status events.
- Keep cross-window navigation during bridge updates. Offer model selection on supported builds and keep ordinary replies on Orca 1.4.324.

## Included from v1.6.3

- Route Original chat to the existing Orca window when the workspace or chat tab has been opened separately. Check the host and session before switching windows.
- Select the chat by its desktop tab ID on Orca 1.4.324, including when the board is the active editor in the destination window.
- Choose **Update cross-window navigation** in **Shortcut & diagnostics** to update an existing integration without changing recovery settings. Reload the window containing the board after the update.
- Include the independent App Rail button from 1.6.1 and the recovery options from 1.6.2.
- Keep the button available when the App Rail exposes a label or a workspace toggle below the free slot. Overlapping controls still hide the button.
- Give the independent button its own macOS application name, **Mission Board Button**, and a stable accessibility identifier so assistive tools can locate it.

## Included from v1.6.2

- The primary exact navigation button now enables navigation and automatic recovery on this Mac in one step. Recovery applies to compatible Orca 1.4.x upgrades. The separate one-build option remains available.
- Save the recovery choice only after installation passes verification. Plugin installation alone leaves Orca.app unchanged. Existing one-build choices and revocations remain in effect.
- Enabling exact navigation backs up and modifies a renderer script, which invalidates strict application signature verification. Choose **Revoke and restore** before uninstalling.

# v1.6.1

- This release brings the independent Mac App Rail button and per-window chat navigation together for users upgrading from v1.5.1.
- Choose **Keep icon on left** in the board footer to keep the button below Customize across compatible Orca updates. It needs Xcode Command Line Tools and macOS Accessibility access. It leaves Orca.app unchanged.
- Use **Shortcut & diagnostics** separately for exact chat navigation. Enabling this integration changes a renderer script and invalidates strict signature verification. Automatic recovery requires a separate opt-in.
- The navigation generator and runtime checks are unchanged from the tested 1.6.0 build.

# v1.6.0

- Keep basic navigation and chat link copying available without extra permissions. Check exact navigation per window and report remote confirmation separately.
- Discover renderer bindings and verify both module graphs on an isolated signed copy. Require four release checks for each Electron and generator pair.
- Separate a single installation from opt-in automatic recovery. Preserve revocation across restarts and keep a read-only backup for each transaction.
- Add bilingual diagnostics and offline recovery. Changing the renderer breaks strict signature verification. Run `python3 -IB rail/restore.py revoke-revert` from the plugin directory before uninstalling. *(Historical v1.6.0 instruction only; `rail/` was removed in v1.8.0.)*
- Retire the legacy startup writer. Keep native reads optional on 1.4.324 and use the built-in Markdown renderer when local resources are unavailable.

# v1.5.2

- Keep an optional macOS button just below Customize on the active App Rail across Orca upgrades. Reuse the existing board command and review count without changing the host application.
- Check the slot, permissions and owning Orca process before use. Hide the button when the rail is unavailable, the position is occupied or a legacy shortcut already exists.
- Move the older build-specific integration behind an explicit footer control.

# v1.5.1

- Open local and paired project or Bot chats in the originating Orca 1.4.326 window with the optional activity bar shortcut. Verify the host and active tab after switching. Preserve 1.4.324 native read synchronization.
- Copy the original chat link next to the detail title. Paste into Mission Board search and press Enter to reopen by host and session ID, including chats whose cards have left the board.
- Include the task file handler and artwork in local native builds.

# v1.5.0

- Start from the status bar without modifying the app or downloading build tools.
- Enable the optional activity bar shortcut with one confirmation on recognized builds. Restore it from the board. Existing installations are detected without being rewritten.
- Add the 1.4.326 activity bar entry. Project chat targeting and native read synchronization remain specific to the 1.4.324 bridge.
- Follow Orca’s language in the board. Keep task content and existing read state unchanged.
- Add bilingual documentation, an icon, a cover and a walkthrough with sample data.
