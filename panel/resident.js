import {$} from './dom.js'
import {english} from './locale.js'

const copy = (zh,en)=>english?en:zh
const notes = {
  off:copy(
    '在「自定义」下方的空位显示独立按钮，随 Orca 升级保留设置。需本机命令行工具编译，并需 macOS 辅助功能权限。系统可能把权限授予整个 Orca 或图标组件。仅用于定位工具栏，不截屏、不改 Orca.app。可在此关闭。',
    'Show an independent button below Customize and remember this choice across updates. Requires local Command Line Tools and macOS Accessibility access, which can apply to all of Orca or to the helper. It locates the toolbar without capturing the screen or editing Orca.app. Turn it off here.'),
  starting:copy('正在准备本机图标组件…','Preparing the local button…'),
  waiting:copy('已开启。切回带有应用栏的 Orca 主窗口时显示。','Enabled. Return to the main Orca window with the App Rail visible.'),
  visible:copy('常驻图标已显示。点击图标可直接打开宽屏看板。','The button is visible. Click it to open the full board.'),
  existing:copy('已开启。检测到原有图标，升级后若原图标消失，独立按钮会接替。','Enabled. The original button is present. This button will appear if the original disappears after an update.'),
  permission:copy('请在「系统设置 → 隐私与安全性 → 辅助功能」核对 Orca 或图标组件的权限。签名变更后可能需要重新授权，然后点「重试」。','Check access for Orca or the helper in System Settings → Privacy & Security → Accessibility. A signature change may require granting access again. Then choose Retry.'),
  layout:copy('未找到安全空位。请展开左侧应用栏，或增大窗口高度。','No free slot. Show the App Rail or increase the window height.'),
  menu:copy('应用栏菜单已展开，关闭后图标会自动显示。','Close the App Rail menu to show the button again.'),
  hostWindow:copy('另一个 Orca 窗口挡住了图标。请将主窗口置前。','Another Orca window covers the slot. Bring the main window to the front.'),
  hostPanel:copy('Orca 浮窗挡住了图标。请收起浮窗。','An Orca panel covers the slot. Dismiss the panel.'),
  floating:copy('置顶浮窗挡住了图标。移开浮窗后图标会自动显示。','A floating window covers the slot. Move it away to show the button.'),
  covered:copy('其他窗口遮挡了图标位置，移开后自动显示。','Another window is covering the slot. The icon returns when it clears.'),
  modal:copy('请关闭 Orca 中的菜单或对话框，返回主窗口。','Dismiss any open Orca menu or dialog and return to the main window.'),
  occupied:copy('「自定义」下方有其他控件。请收起浮层或调整窗口大小。','Another control is below Customize. Dismiss the overlay or resize the window.'),
  overlay:copy('其他应用正在接收此处的点击。移开遮挡后图标会自动显示。','Another app is receiving clicks here. The icon returns when the slot clears.'),
  checking:copy('正在核对应用栏位置。若图标持续不显示，请切回 Orca 主窗口。','Checking the App Rail position. Return to the main Orca window if the button stays hidden.'),
  busy:copy('已有一个图标组件在运行。关闭重复的看板插件后重试。','A button is already running. Disable the duplicate plugin and retry.'),
  host:copy('无法确认当前 Orca 窗口，已暂停显示。请在本机重新打开看板后重试。','Could not identify the local Orca instance. Reopen this board locally and retry.'),
  tools:copy('未检测到可用的 Xcode 命令行工具，请安装后重试。','Install Xcode Command Line Tools, then retry.'),
  build:copy('本机组件编译或校验失败，请检查命令行工具和目录权限。','Could not build or verify the local helper. Check the developer tools and folder permissions.'),
  failed:copy('图标暂时无法启动，可以重试或关闭。','The button could not start. Retry or turn it off.')
}
const retryable = new Set(['tools','build','host','permission','failed','busy'])

export function residentControls(request) {
  const toggle=$('residentToggle'), box=$('residentOffer'), note=$('residentNote')
  const confirm=$('residentConfirm'), retry=$('residentRetry'), close=$('residentClose')
  let status, busy=false
  function draw() {
    const problem = retryable.has(status?.state)
    toggle.toggleAttribute('data-problem',problem)
    toggle.textContent = problem ? copy('左侧图标 · 需处理','Icon · Check setup') :
      status?.enabled ? copy('左侧图标 · 已开启','Left icon · On') : copy('常驻左侧图标','Keep icon on left')
    toggle.setAttribute('aria-expanded',String(!box.hidden))
    if (box.hidden || busy) return
    note.textContent = notes[status?.state] || notes.off
    confirm.textContent = status?.enabled ? copy('关闭常驻','Turn off') : copy('确认开启','Turn on')
    retry.hidden = !(status?.enabled && problem)
  }
  toggle.onclick=()=>{
    if (!$('railOffer').hidden) $('railClose').click()
    box.hidden=!box.hidden
    draw()
  }
  $('railToggle').addEventListener('click',()=>{ box.hidden=true; draw() })
  close.onclick=()=>{ box.hidden=true; draw(); toggle.focus() }
  async function change(enabled) {
    if (busy || box.hidden) return
    busy=toggle.disabled=confirm.disabled=close.disabled=retry.disabled=true
    note.textContent=enabled?notes.starting:copy('正在关闭…','Turning off…')
    let failed=false
    try { status=await request('residentChange',{confirm:true,enabled}) }
    catch { failed=true }
    finally {
      busy=toggle.disabled=confirm.disabled=close.disabled=retry.disabled=false
      draw()
      if (failed) note.textContent=copy('未能确认更改，请刷新后核对。','Could not verify the change. Refresh to check.')
    }
  }
  confirm.onclick=()=>change(!status?.enabled)
  retry.onclick=()=>change(true)
  return next=>{ if (next) { status=next; draw() } }
}
