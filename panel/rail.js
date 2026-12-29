import {$} from './dom.js'
import {english} from './locale.js'

export function railControls(request) {
  const box = $('railOffer')
  const toggle = $('railToggle')
  const confirm = $('railConfirm')
  const note = $('railNote')
  let busy = false
  let shown = false
  let initialized = false
  let status
  function display() {
    toggle.hidden = !status?.hash
    box.hidden = !shown || toggle.hidden
    toggle.setAttribute('aria-expanded',String(!box.hidden))
    if (box.hidden) return
    const enabled = status.active
    const pending = status.changed
    note.textContent = (pending ? (english?'Takes effect next time the window loads. ':'下次打开窗口生效。') : '') +
      (enabled
        ? (english?'Remove the shortcut and restore the original activity bar script?':'移除左侧看板入口并还原活动栏脚本？')
        : (english?'Optional shortcut. Backs up and changes the activity bar script in Orca.app. This may affect signature checks. Undo here before uninstalling.':
          '可选的左侧入口。将备份并修改 Orca.app 的活动栏脚本，可能影响签名校验。卸载前可在这里还原。'))
    confirm.textContent = enabled ? (english?'Restore original':'确认还原') : (english?'Enable shortcut':'确认启用')
    confirm.disabled = busy
  }
  toggle.onclick = ()=>{ shown = !shown; display() }
  $('railClose').onclick = async ()=>{
    shown = false
    display()
    try { await request('dismissRail') } catch { /* Dismiss for this view only. */ }
  }
  confirm.onclick = async ()=>{
    if (busy || !status?.hash || box.hidden) return
    busy = true
    const input = {confirm:true,hash:status.hash,action:status.active?'revert':'enable'}
    confirm.disabled = true
    note.textContent = english?'Checking this installation…':'正在核对当前版本…'
    try {
      status = await request('railChange',input)
      shown = false
      if (!status.active) await request('dismissRail').catch(()=>{})
      $('railResult').textContent = english?'Applies next time the window loads':'下次打开窗口生效'
      $('railResult').hidden = false
    } catch {
      note.textContent = english?'Could not change the shortcut. The status bar still works.':'无法更改左侧入口，仍可从状态栏打开。'
      confirm.disabled = false
      return
    } finally { busy = false }
    display()
  }
  return (next,dismissed)=>{
    if (busy) return
    status = next
    if (!initialized && next?.hash) {
      initialized = true
      shown = !next.active && !dismissed && !next.changed
    }
    display()
  }
}
