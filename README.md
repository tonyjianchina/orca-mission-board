# Orca 任务看板

Orca 1.4 系列插件（`mission-board`），按状态查看已配对主机的 Bot 事项、Agent 工作区和完成结果，支持活动栏入口与 Bot 角标。

## 功能

### 入口与角标

点最左侧活动栏「…」下方的看板图标，Orca 会执行 `showBoard`，通过 `--editor` 在中间工作区打开「任务看板」标签页。再次点击会切回同一标签页。左下角的任务计数、命令「打开跨主机任务看板」和右侧面板的「宽屏」按钮也会打开这个标签页。

首次打开时，插件在 `~/Library/Application Support/orca/mission-board/任务看板/` 创建 `任务看板.orcaboard`。Orca 会把文件所在目录登记为文件夹工作区。插件核对目录和类型后，通过 `orca repo hide` 在本机侧栏隐藏这个专用目录。它仍会出现在 `orca repo list` 中。插件升级后沿用同一文件，避免把安装包的哈希目录加入项目列表。

角标优先显示红色待处理数。在已适配的 1.4.324 入口上，待处理为零时显示橙色未读数，两项为零时隐藏。

### 看板数据和操作

每 30 秒读取已配对主机的 Agent、派发关系和 Bot 事项，项目目录约每分钟更新一次。使用本机 Orca CLI 和插件 SDK，按主机、事项 UID、会话和派发关联去重。工作区有对应 Agent 时只展示任务。最近完成展示 24 小时内的结果和跨天保留的未读摘要。

每张卡片和关联任务都有「直达」入口。在 Orca 1.4.324 中，升级后按 ⌘R 加载新版活动栏。点击「原会话」后，只有发起点击的看板所在窗口可以接收跳转。看板按主机、工作区和会话 ID 定位项目和已加载的 Bot 标签页，等待远程标签同步。未找到标签页时，错误会显示在看板内。

已归档的 Bot 和项目会话在打开详情时按所属主机和会话 ID 读取最近的助手回复。读取失败时显示留存摘要或提示。未连接原生跳转接口时，已归档的 Bot 会话由所属主机打开。已关闭的项目会话也可点击「原会话」，由原主机按会话 ID 恢复标签页。无法恢复时只在看板内提示。缺少会话 ID 的项目摘要按所属工作区定位。没有关联工作区的 Bot 聊天和 Bot 主页由所属主机打开。

会话卡片、详情和未读摘要保留完整的标签页标题。Bot 主对话使用默认名称时显示「主对话」。近期请求和进展仅作补充说明。

「未读」是当前主机、来源、分组和搜索范围内完成结果的子集。结果加载成功后自动已读，左右方向键连续阅读，Esc 先关闭详情再退出筛选。「全部已读」直接标记当前范围。新一轮完成会重新提醒。首次接入以启动时间为基线，继承旧版已阅记录，原生有效标记可补回历史未读。看板仅存储读标记和未读卡片摘要。

Orca 1.4.324 的活动栏适配器每 5 秒以及计数变化时核对本机已完成的聊天。按窗格、更新时间和本轮开始时间核对，回写前再次检查状态。无唯一匹配、已关闭的会话、配对主机、其他版本或未加载适配器的窗口使用看板本地状态。已读回写仅对近期观察到的本次未读有效，最多重试 30 秒。

默认打开「分组 · 全部主机」。优先显示各台主机设置的机器名，读取失败时使用原名称。点左侧主机名可折叠或展开其 Bot 和项目。选择单台主机后，目录按 Bot 和项目分层。只有静默工作区的项目收在「静默项目」里，查找时自动展开。按 ⌘K 查找分组，按 [ 或 ] 切换主机或已选分组。点分组名称可在目录定位，点 × 返回该范围的全部任务。「状态」和「分组」各自记住筛选条件。点顶部统计或列标题筛选，再点选中状态返回四列。

点击卡片或「处理」在右侧栏查看详情，可直接点另一张卡片切换。侧栏贴着看板右边缘展开，覆盖在任务列表上方并独立滚动。拖动详情栏左边缘调整宽度，松开后自动记住。窗口变窄时暂时收窄，放大后恢复。双击边缘恢复默认宽度，拖动中按 Esc 取消。键盘聚焦分隔线后可用左右方向键微调，按 Enter 恢复默认。任务描述和完成条件可折叠。表格中的长文本和行内代码自动换行，列数过多时在表格内横向滚动。打开、切换和关闭时保留状态列宽度和看板当前滚动位置。按 Esc、点关闭按钮或看板空白处收起。

详情里的网页地址和 Markdown 网页链接由 Orca 打开。本机任务描述中用反引号标出的相对路径（如 `记录/报告.md`），在原工作区内存在时可点击打开。配对主机和归档任务的路径保留为文本。任务描述、完成条件、问题背景和进展优先使用本机的 Orca 对话 Markdown 组件。原生模块缺失、加载失败或单段渲染出错时，该区域自动改用 Markdown-it。`agent list` 只返回 200 字并去掉换行的预览，因此打开详情时会按会话读取最后一条助手消息的完整原文；比对预览和原文时统一处理换行和缩进，匹配后保留原文排版。读取失败或内容不匹配时退回预览。本机 Bot 提问显示本轮附件，点击缩略图放大，再点图片可切换到原始尺寸。左右键切图，Esc 先退出大图。没有待答提问时可回看最近一条带图的事项更新。配对主机的图片从「原会话」查看。

同一轮有多道待答选择题时，先逐题选择，选齐后点「一起提交」。提交前可以改选，所有选项按问题顺序合成一条消息，已回复的题目会跳过。只有一道待答选择题时，单选直接提交，多选勾选后点「提交所选」。自由回复按 Enter 或点击「回复」单独发送，Shift + Enter 换行。选项和文字草稿分别提交。

「最近完成」里有原聊天会话的 Agent 和 Bot 事项也支持自由回复。发送后在原会话继续，Bot 事项会带上事项号。每轮完成结果可续接一次，下一轮完成后可再次回复。终端任务和仅保留摘要的记录只供查看。

答复经 Orca 的 agent send 交给事项所属主机和原会话，回复待答问题时包含事项号、原问题事件号和对应问答。原生事项答题接口限主人在 Orca 内使用。发送前，插件将同一条消息中各题的提交状态一起写入私有存储。回执不明时请在原会话核对。手动刷新及自动刷新均只读，采集异常会标明缺失或上次成功时间。

原会话接收全部选项答复或自由回复后，看板将该问题标为「已回复」，移入「等待/计划」，等原会话更新事项。排队中的消息也会收到接收回执。仍有未答问题、关联 Agent 需处理或事项直接指派给你时保留提醒。新问题按新的事件号独立计数。

### 同步本机 Bot 角标

看板同时适配 Orca 1.4.323 和 1.4.324。看板在收到完整回执后的刷新中，按主机、事项 UID 和问题事件识别已答复的事项。Orca 侧核对主机、Bot、待处理总数和最新事件号，匹配后从该 Bot 及其分组的待处理数中扣除已回复的条数。权限请求和聊天提醒仍由 Orca 计算。事项本身及其他设备的状态由原 Bot 更新。

看板通过隐藏的 `bot-replies` 状态栏项发送时间戳和计数记录。超过 256 字符容量的记录、数据缺失、收到新问题或超过 90 秒没有有效更新时，对应角标沿用 Orca 的计数。禁用插件时恢复原生计数。

## 安装

### 从 GitHub 安装

```sh
orca plugin install tonyjianchina/orca-mission-board@v1.4.13 --json
```

首次安装时请核对发布者、来源、可信工作进程和工作区读写权限。插件沿用原来的活动栏适配方式，会尝试修改 Orca.app 的活动栏脚本，备份与恢复方法见下文。只想使用看板时也可以通过左下角计数或命令进入。

### 对话 Markdown

GitHub 版在 macOS 上自动识别标准路径下的 Orca 1.4.324。启动时使用独立的 Node.js 进程，按 `native/assets.json` 校验本机组件、样式和字体。首次运行需要 Node.js 22.14 或更新版本及 npm，从公共 npm 仓库安装锁定的依赖，禁用安装脚本。依赖缓存在 `~/Library/Caches/orca-mission-board/`。本机生成的组件不会写入已安装插件目录。渲染在本机完成，消息不会发给 npm。

- 等待构建、客户端不匹配、缺少依赖或某段渲染出错时，Markdown-it 保留正文、列表、表格及公式和图表源码。首次安装依赖失败后，恢复网络并重新启用插件即可重试。
- 原生模式下，KaTeX 支持行内与独立公式。Mermaid 图表可放大、缩小、适应宽度，按 Esc 关闭。代码块支持换行、复制与完整 HTML 文档的静态预览。代码正文为纯文本，GitHub 版预览只保留基础排版，移除脚本、样式和外部资源。
- 运行 `orca plugin logs tonyjianchina.mission-board --json` 可查看原生组件就绪或回退原因。

### 开发者本机构建

如需在面板中直接挂载原生 React 组件，可从本机 Orca 1.4.324 构建 Markdown 版，或去掉 `--markdown-only` 同时构建原生 Bot 卡片、图片网格与答题选项。两种构建写入同一目录。生成物包含本机客户端代码，仅供本机使用，请勿上传或附加到 Release。

```sh
export ORCA_BOARD_BUILD_DEPS="$(mktemp -d)"
cp native/package*.json "$ORCA_BOARD_BUILD_DEPS/"
npm ci --prefix "$ORCA_BOARD_BUILD_DEPS" --ignore-scripts --no-audit --no-fund
node native/build.mjs --markdown-only
orca plugin check .orca/releases/1.4.13 --json
```

### 活动栏入口

在 macOS 的 Orca 1.4.323 或 1.4.324 中，从 GitHub 仓库或本地目录安装并启用插件。GitHub 安装的键为 `<publisher>.mission-board`（本仓库为 `tonyjianchina.mission-board`）。两种方式都会在插件启动时自动检查并尝试安装左侧活动栏入口。源码目录和开发加载会跳过安装。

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

## 发布与测试

发布前从 Git 仓库的干净副本运行测试和 `orca plugin validate`、`inspect`、`test`、`check`。先推送源码，在同一提交上打与清单版本一致的版本标签，再发布 GitHub Release。最后通过仓库与版本标签安装，用 `orca plugin list --json` 核对实际提交。不要直接从开发副本覆盖 GitHub 安装。

```sh
qa="$(mktemp -d)"
git checkout-index --all --prefix="$qa/plugin/"
cp native/package*.json "$qa/"
npm ci --prefix "$qa" --ignore-scripts --no-audit --no-fund
(cd "$qa/plugin" && node --test && orca plugin check . --json)
```

以下是可选的活动栏适配回归测试。

```sh
npm install --prefix .orca/qa --no-audit --no-fund --save-exact electron@45.8.2 react@19.2.7 react-test-renderer@19.2.7 acorn@8.15.0 eslint-scope@8.4.0
env electron_config_cache="$PWD/.orca/qa/cache" node .orca/qa/node_modules/electron/install.js
python3 -B rail/test_restore.py
python3 -B rail/test_loader.py
```

`test_loader.py` 仅在临时副本中通过 Electron 的本地文件协议读取静态模块图，用 V8 链接，自动运行 `rail/test_entry.cjs`、`rail/test_badge.cjs` 和 1.4.324 的 `rail/test_native.cjs`，覆盖本地与 GitHub 两种插件键。组件测试用模拟调用替代插件 IPC，完整窗口启动、菜单重载和真实面板打开仍需单独验收。测试依赖放在 `.orca/qa`（已被 `.gitignore` 忽略），不会提交到仓库。
