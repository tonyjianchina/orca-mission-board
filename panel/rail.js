import {$} from './dom.js'
import {english} from './locale.js'

const tr=(zh,en)=>english?en:zh
const labels={
  factory:['原厂','Factory'], 'grouped-base':['保留分组','Grouped'],
  'current-candidate':['当前候选','Current candidate'],'recorded-installed':['已登记','Recorded'],
  'recorded-legacy':['已登记旧版','Recorded legacy'],
  'corrupted-or-third-party':['资源不匹配，禁止写入','Resource mismatch. Writes blocked.'],
  'unrecognized-reconstructable':['未知修改，仅可显式还原','Unknown changes. Explicit restore only.'],
  'needs-diagnostic':['无法核实，保留基础模式','Could not verify. Basic mode.'],
  'pending-recovery':['事务待恢复','Pending recovery'],
  'conflict-manual-recovery':['存在冲突，保留现场，需人工恢复','Conflict. Preserve files for manual recovery.']
}
export function railControls(request) {
  const box=$('railOffer'), toggle=$('railToggle'), note=$('railNote')
  let shown=false,status={},sending=false
  async function change(action) {
    if(sending || !shown) return
    sending=true
    try {
      const input={action,confirm:true,hash:status.hash}
      if(action==='enable') input.clearDisabled=true
      status=await request('railChange',input)
      if(action.startsWith('revoke')) $('railResult').hidden=true
      if(status.changed && !status.error) shown=false
    } catch {
      status={...status,reason:tr('状态已变化，请重新检查','State changed. Check again.')}
    } finally {sending=false;display()}
  }
  function control(id,label,action,show) {
    const button=$(id)
    button.hidden=!show
    button.textContent=label
    button.disabled=sending || !!status.busy && !['cancel','revoke','revoke-revert'].includes(action)
    button.onclick=()=>button.hidden||button.disabled?undefined:change(action)
  }
  function display() {
    toggle.hidden=false
    const warn=status.error || status.state==='pending-recovery' || status.transaction==='conflict-manual-recovery'
    toggle.textContent=tr('入口与诊断','Shortcut & diagnostics')+(warn?tr(' · 需处理',' · Check setup'):'')
    box.hidden=!shown
    toggle.setAttribute('aria-expanded',String(shown))
    const s=status
    const conflict=s.transaction==='conflict-manual-recovery'
    const pending=s.state==='pending-recovery'||conflict
    const restore=!!s.hash && !pending && (s.active || ['recorded-installed','recorded-legacy','current-candidate','unrecognized-reconstructable'].includes(s.state))
    const enable=s.hash && !s.active && !pending && s.qualified &&
      ['factory','grouped-base','recorded-installed','recorded-legacy','current-candidate'].includes(s.state)
    const auto=s.scope==='auto-heal-mac'
    const state=conflict?s.transaction:s.state
    const description=labels[state]?tr(...labels[state]):state
    note.textContent=[s.version,s.electron && 'Electron '+s.electron,description,
      s.active?tr('已启用，按窗口连接','Enabled per window'):tr('基础模式','Basic mode'),
      s.qualified===false && tr('运行时未准入','Runtime not qualified'),
      s.disabled && tr('恢复已暂停，显式启用会清除暂停标记','Recovery disabled. Enabling clears both stop flags.'),
      auto && tr('本机升级自动恢复','Automatic recovery on this Mac'),s.pausedReason,s.stage,s.reason,
      tr('启用会备份并修改 Orca.app 脚本，严格签名校验将失败。卸载前请还原。','Enabling backs up and changes Orca.app. Strict signature verification will fail. Restore before uninstalling.')
    ].filter(Boolean).join(' · ')
    control('railConfirm',s.active?tr('撤销并还原','Revoke and restore'):tr('仅启用本构建','Enable for this build'),
      s.active?'revoke-revert':'enable',s.active?restore:enable)
    control('railRestore',tr('确认还原','Restore original'),'revert',restore&&!s.active)
    control('railAuto',tr('授权本机升级后自动恢复','Allow automatic recovery after upgrades'),'grant',
      s.qualified && s.hash && !pending && (!auto||s.pausedReason) && !s.disabled && s.state!=='unrecognized-reconstructable')
    control('railRevoke',tr('仅撤销授权','Revoke only'),'revoke',auto||s.active||pending||s.busy)
    control('railRecover',tr('恢复原事务','Resume transaction'),'recover',pending&&!conflict)
    control('railRetry',tr('重新检查','Check again'),'retry',!s.busy)
    control('railCancel',tr('取消检查','Cancel checks'),'cancel',s.busy && s.stage!=='commit')
  }
  toggle.onclick=()=>{shown=!shown;display()}
  $('railClose').onclick=()=>{
    shown=false
    display()
  }
  return next=>{
    if(sending || !next) return
    status=next
    // A background check can update the diagnostic label, never open a
    // second disclosure while the user is confirming the resident button.
    display()
  }
}
