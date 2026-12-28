# Orca 任务看板

Orca 1.4 系列插件（`mission-board`），按状态查看已配对主机的 Bot 事项、Agent 工作区和完成结果，支持活动栏入口与 Bot 角标。

## 功能

### 入口与角标

点最左侧活动栏「…」下方的看板图标，Orca 会执行 `showBoard`，通过 `--editor` 在中间工作区打开「任务看板」标签页。再次点击会切回同一标签页。左下角的任务计数、命令「打开跨主机任务看板」和右侧面板的「宽屏」按钮也会打开这个标签页。

首次打开时，插件在 `~/Library/Application Support/orca/mission-board/任务看板/` 创建 `任务看板.orcaboard`。Orca 会把文件所在目录登记为文件夹工作区。插件核对目录和类型后，通过 `orca repo hide` 在本机侧栏隐藏这个专用目录。它仍会出现在 `orca repo list` 中。插件升级后沿用同一文件，避免把安装包的哈希目录加入项目列表。

角标优先显示红色待处理数。在已适配的 1.4.324 入口上，待处理为零时显示橙色未读数，两项为零时隐藏。

### 看板数据和操作

每 30 秒读取已配对主机的 Agent、派发关系和 Bot 事项，项目目录约每分钟更新一次。使用本机 Orca CLI 和插件 SDK，按主机、事项 UID、会话和派发关联去重。工作区有对应 Agent 时只展示任务。最近完成展示 24 小时内的结果和跨天保留的未读摘要。

每张卡片和关联任务都有「直达」入口：Bot 事项、Bot 聊天会话打开原会话，其余 Agent 会话和工作区打开所属工作区，本机工作树通过 `worktree activate` 打开。看板专用的隐藏文件夹工作区仍作为跳转目标解析，但不会出现在工作区列表里。跨天保留的未读摘要按所属工作区补出跳转目标。配对主机的跳转请求交给该主机。

「未读」是当前主机、来源、分组和搜索范围内完成结果的子集。结果加载成功后自动已读，左右方向键连续阅读，Esc 先关闭详情再退出筛选。「全部已读」直接标记当前范围。新一轮完成会重新提醒。首次接入以启动时间为基线，继承旧版已阅记录，原生有效标记可补回历史未读。看板仅存储读标记和未读卡片摘要。

Orca 1.4.324 的活动栏适配器每 5 秒以及计数变化时核对本机已完成的聊天。按窗格、更新时间和本轮开始时间核对，回写前再次检查状态。无唯一匹配、已关闭的会话、配对主机、其他版本或未加载适配器的窗口使用看板本地状态。已读回写仅对近期观察到的本次未读有效，最多重试 30 秒。

默认打开「分组 · 全部主机」。点左侧主机名可折叠或展开其 Bot 和项目。选择单台主机后，目录按 Bot 和项目分层。只有静默工作区的项目收在「静默项目」里，查找时自动展开。按 ⌘K 查找分组，按 [ 或 ] 切换主机或已选分组。点分组名称可在目录定位，点 × 返回该范围的全部任务。「状态」和「分组」各自记住筛选条件。点顶部统计或列标题筛选，再点选中状态返回四列。

点击卡片或「处理」在右侧栏查看详情，可直接点另一张卡片切换。侧栏贴着看板右边缘展开，覆盖在任务列表上方并独立滚动。打开、切换和关闭时保留状态列宽度和看板当前滚动位置。按 Esc、点关闭按钮或看板空白处收起。

详情里的网页地址和 Markdown 网页链接由 Orca 打开。任务背景、完成条件、问题背景和进展优先使用本机打包的 Orca 对话 Markdown 组件。原生模块缺失、加载失败或单段渲染出错时，该区域自动改用 Markdown-it。`agent list` 只返回 200 字并去掉换行的预览，因此打开详情时会按会话读取最后一条助手消息的完整原文；读取失败时退回预览。本机 Bot 提问显示本轮附件，点击缩略图放大，再点图片可切换到原始尺寸。左右键切图，Esc 先退出大图。没有待答提问时可回看最近一条带图的事项更新。配对主机的图片从「原会话」查看。

同一轮有多道待答选择题时，先逐题选择，选齐后点「一起提交」。提交前可以改选，所有选项按问题顺序合成一条消息，已回复的题目会跳过。只有一道待答选择题时，单选直接提交，多选勾选后点「提交所选」。自由回复按 Enter 或点击「回复」单独发送，Shift + Enter 换行。选项和文字草稿分别提交。

「最近完成」里有原聊天会话的 Agent 和 Bot 事项也支持自由回复。发送后在原会话继续，Bot 事项会带上事项号。每轮完成结果可续接一次，下一轮完成后可再次回复。终端任务和仅保留摘要的记录只供查看。

答复经 Orca 的 agent send 交给事项所属主机和原会话，回复待答问题时包含事项号、原问题事件号和对应问答。原生事项答题接口限主人在 Orca 内使用。发送前，插件将同一条消息中各题的提交状态一起写入私有存储。回执不明时请在原会话核对。手动刷新及自动刷新均只读，采集异常会标明缺失或上次成功时间。

原会话接收全部选项答复或自由回复后，看板将该问题标为「已回复」，移入「等待/计划」，等原会话更新事项。排队中的消息也会收到接收回执。仍有未答问题、关联 Agent 需处理或事项直接指派给你时保留提醒。新问题按新的事件号独立计数。

### 同步本机 Bot 角标

看板同时适配 Orca 1.4.323 和 1.4.324。看板在收到完整回执后的刷新中，按主机、事项 UID 和问题事件识别已答复的事项。Orca 侧核对主机、Bot、待处理总数和最新事件号，匹配后从该 Bot 及其分组的待处理数中扣除已回复的条数。权限请求和聊天提醒仍由 Orca 计算。事项本身及其他设备的状态由原 Bot 更新。

看板通过隐藏的 `bot-replies` 状态栏项发送时间戳和计数记录。超过 256 字符容量的记录、数据缺失、收到新问题或超过 90 秒没有有效更新时，对应角标沿用 Orca 的计数。禁用插件时恢复原生计数。

## 安装

### 仅复用对话 Markdown

Orca 1.4.324 本地目录安装可单独构建对话组件，保留原有 Bot 答题和附件界面。构建依赖放在插件目录之外，避免把依赖和软链接打包进去。

```sh
export ORCA_BOARD_BUILD_DEPS="$(mktemp -d)"
npm install --prefix "$ORCA_BOARD_BUILD_DEPS" --no-audit --no-fund --ignore-scripts --save-exact acorn@8.15.0 eslint-scope@8.4.0 esbuild@0.27.7 postcss@8.5.6
node native/build.mjs --markdown-only
orca plugin check . --json
```

生成的 `panel/native-chat.generated.js` 仅供本机使用，已加入 Git 忽略列表。从本目录安装的看板执行 `orca plugin update tonyjianchina.mission-board --json` 即可加载。该文件包含构建时的客户端组件和样式，Orca 升级后如需同步新版，需要重新核对组件版本并构建。未生成该文件时仍可用 Markdown-it。链接和附件沿用看板的处理方式。原生 Markdown 在本机用 KaTeX 排版行内和独立公式，使用 Orca 的 Mermaid 组件绘图。点击图表可放大、缩小或适应宽度，按 Esc 返回。图表语法出错时保留源码。代码块工具栏支持自动换行、复制和完整 HTML 文档的静态预览。预览禁用脚本和外部资源，代码正文按纯文本显示。这些增强功能随本机原生组件打包，回退到 Markdown-it 时保留源码。

### 本机原生 Bot 卡片

Orca 1.4.324 可从本机已安装的客户端构建带原生卡片的看板。构建时会核对组件摘要，并将 React、BotItemCommentCard、Markdown、图片网格和选项组件打入本机安装包。附件读取、预览窗口和答复提交使用看板接口。客户端版本或摘要不匹配时，可使用下方的通用安装方式。

```sh
npm install --prefix .orca/native-detail --no-audit --no-fund --save-exact acorn@8.15.0 eslint-scope@8.4.0 esbuild@0.27.7 postcss@8.5.6
node native/build.mjs
npm install --prefix .orca --no-save --no-package-lock --ignore-scripts jsdom@31.3.0
orca plugin test .orca/releases/1.3.7 --json
orca plugin check .orca/releases/1.3.7 --json
```

将 `.orca/releases/1.3.7` 作为本机插件目录安装。生成的客户端代码只保存在本机，源码目录默认加载通用版。

### 通用安装

在 macOS 的 Orca 1.4.323 或 1.4.324 中，从 GitHub 仓库或本地目录安装并启用插件。GitHub 安装的键为 `<publisher>.mission-board`（本仓库为 `tonyjianchina.mission-board`），本地目录安装的键为 `local.mission-board`。两种方式都会在插件启动时自动检查并尝试安装左侧活动栏入口。源码目录和开发加载会跳过安装。

活动栏安装需要 Python 3.9 或更高版本和 Node.js。插件会分别在 `/usr/local/bin`、`/opt/homebrew/bin`、`/usr/bin` 和 `PATH` 中的其他绝对目录查找并试运行 `python3` 和 `node`。例如，使用系统的 `/usr/bin/python3` 和 `/usr/local/bin/node` 即可，无需安装 Homebrew。缺少运行环境时，左下角保留入口，悬停可查看原因。

安装入口会修改 Orca.app 内的活动栏脚本。首次安装或更新后，已打开的窗口按 ⌘R 重新加载即可看到入口。检查失败时仍可点左下角任务计数或使用命令。若有多个看板同时发布活动栏状态，请只启用其中一个，以便已读同步能确定目标。

## 活动栏入口（rail/restore.py）

`startup` 核对 Orca 和 Electron 版本、ASAR 摘要、脚本原件及等长候选的 SHA-256。已收录的 1.4.323 和 1.4.324 构建（Electron 45.8.2）可直接使用安装包内的摘要，安装机器无需 `.orca/qa`。匹配后会在锁内复核、备份原件并原子替换。已停用恢复或发现未知改动时会停止写入。

1.4.324 的两种入口分别对应原厂分组设置和已有的主机分组设置，原件仅差一个字节。发布前用 `rail/test_loader.py` 在隔离副本验证两种设置，分别通过 Electron 文件协议两次读取、静态模块链接、入口点击、已读同步和可选 Bot 角标回放。已知旧入口可升级，旧摘要仅用于识别已有文件。

每次改动备份在 `~/Documents/备份/Orca/mission-board/<Orca版本>/` 的独立目录，禁用标志 `disabled-v2` / `enabled-v2` 位于上一级 `mission-board/` 目录。

- `python3 -IB rail/restore.py verify`：只读验证当前构建。
- `python3 -IB rail/restore.py remove`：还原安装入口前的文件。
- `python3 -IB rail/restore.py badges-check`：只读核对 Bot 角标补丁。
- `python3 -IB rail/restore.py badges-remove`：撤回 Bot 角标补丁。

Bot 角标补丁需要单独启用，只替换等长的 Bot 计数模块，写入前保存原件，重新加载 Orca 窗口后生效。`badges-trial` 与 `badges-install` 模式需要为当前机器设置 `BOARD_TRIAL_MODEL` / `BOARD_TRIAL_HOST` 或 `BOARD_INSTALL_MODEL` / `BOARD_INSTALL_HOST`（`hw.model` 与 `LocalHostName`），未设置时拒绝写入。

`upgrade_watch.py` 是可选的用户级启动项辅助脚本，仅用于从本机 `.orca/releases/<版本>` 安装的看板。它会在 Orca 内置更新期间预验新版并写入入口。同一版本重新构建时，可在构建前将旧发布目录保留为 `.orca/releases/<版本>-<已安装的内容摘要>`，供升级脚本与当前安装逐文件核对。

## 测试

```sh
npm install --prefix .orca/qa --no-audit --no-fund --save-exact electron@45.8.2 react@19.2.7 react-test-renderer@19.2.7 acorn@8.15.0 eslint-scope@8.4.0
env electron_config_cache="$PWD/.orca/qa/cache" node .orca/qa/node_modules/electron/install.js
node --test *.test.mjs
python3 -B rail/test_restore.py
python3 -B rail/test_loader.py
```

`test_loader.py` 仅在临时副本中通过 Electron 的本地文件协议读取静态模块图，用 V8 链接，自动运行 `rail/test_entry.cjs`、`rail/test_badge.cjs` 和 1.4.324 的 `rail/test_native.cjs`，覆盖本地与 GitHub 两种插件键。组件测试用模拟调用替代插件 IPC，完整窗口启动、菜单重载和真实面板打开仍需单独验收。测试依赖放在 `.orca/qa`（已被 `.gitignore` 忽略），不会提交到仓库。
