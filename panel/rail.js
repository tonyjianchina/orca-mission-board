import {bridgeUpgrade} from './bridge-upgrade.js'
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
const readReasons={
  unqualified_runtime:['当前运行环境尚未验证','Runtime pending verification'],
  contract_mismatch:['原生已读接口有变化','Native read interface changed'],
  replay_failed:['双向同步验证失败','Read sync replay failed'],
  budget_exceeded:['入口脚本空间不足','Insufficient space in the entry script']
}
export function railControls(request) {
  const box=$('railOffer'), toggle=$('railToggle'), note=$('railNote')
  let shown=false,status={},sending=false
  async function change(action) {
    if(sending || !shown) return
    sending=true
    try {
      const input={action,confirm:true,hash:status.hash}
      if(action==='enable' || action==='enable-auto') input.clearDisabled=true
      if(action==='enable-auto' || action==='grant' || action==='upgrade') input.generation=status.generation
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
    toggle.textContent=tr('左侧入口','Activity bar')+(warn?tr(' · 需处理',' · Check setup'):'')
    toggle.toggleAttribute('data-problem',!!warn)
    box.hidden=!shown
    toggle.setAttribute('aria-expanded',String(shown))
    const s=status
    const conflict=s.transaction==='conflict-manual-recovery'
    const pending=s.state==='pending-recovery'||conflict
    const restore=!!s.hash && !pending && (s.active || ['recorded-installed','recorded-legacy','current-candidate','unrecognized-reconstructable'].includes(s.state))
    const enable=s.hash && !s.active && !pending && s.qualified &&
      ['factory','grouped-base','recorded-installed','recorded-legacy','current-candidate'].includes(s.state)
    const unsupported=s.version==='1.4.324' || s.capabilities?.nativePicker===false
    const upgrade=bridgeUpgrade(s)
    const reads=s.capabilities?.readSync
    const reason=readReasons[s.capabilities?.readSyncReason]
    const auto=s.scope==='auto-heal-mac'
    const recovering=auto && !s.pausedReason && !s.disabled
    const grant=s.active && !recovering && s.qualified && s.hash && !pending && !s.disabled
    const state=conflict?s.transaction:s.state
    const description=labels[state]?tr(...labels[state]):state
    note.textContent=[s.version,s.electron && 'Electron '+s.electron,description,
      s.active?tr('左侧入口与精准跳转已安装','Activity bar button and exact navigation installed'):tr('基础模式','Basic mode'),
      s.active && reads && tr('已安装本机会话已读同步','Local read sync installed'),
      s.active && reason && [tr('仅看板已读','Board-local reads'),tr(...reason)].join(' · '),
      enable && tr('在「自定义」下方加入看板按钮，同时启用精准跳转。','Add the board below Customize and enable exact navigation.'),
      upgrade?.reads && tr('更新时将验证本机会话已读同步','The update will check local read sync'),
      enable && !unsupported && tr('兼容版本启用后可在回复时切换模型。','Compatible builds also support model switching when replying.'),
      s.qualified===false && tr('运行时未准入','Runtime not qualified'),
      s.disabled && tr('恢复已暂停，显式启用会清除暂停标记','Recovery disabled. Enabling clears both stop flags.'),
      auto && (recovering ? tr('本机升级自动恢复已开启','Automatic recovery is on for this Mac')
        : tr('本机升级自动恢复已暂停','Automatic recovery is paused on this Mac')),
      (enable || grant) && tr('自动恢复仅适用于本机通过检查的新版 Orca 1.4.x。','Automatic recovery applies only to compatible newer Orca 1.4.x builds on this Mac.'),
      upgrade && tr('更新后请重新加载看板窗口，自动恢复设置保持不变。','Reload the board window after updating. Your recovery setting stays the same.'),
      unsupported && tr('当前构建不支持切换模型','This build does not support model switching.'),
      s.pausedReason==='policy changed'
        ? tr('插件来源或权限已变更。核对后可重新授权自动恢复。','Plugin source or permissions changed. Review them before authorizing recovery again.')
        : s.pausedReason,s.stage,s.reason,
      tr('启用会备份并修改 Orca.app 脚本，严格签名校验将失败。卸载前请还原。','Enabling backs up and changes Orca.app. Strict signature verification will fail. Restore before uninstalling.')
    ].filter(Boolean).join(' · ')
    const primary=recovering ? tr('安装左侧入口','Install button')
      : tr('安装左侧入口并在升级后自动恢复','Install button and restore after upgrades')
    control('railConfirm',s.active?tr('撤销并还原','Revoke and restore'):primary,
      s.active?'revoke-revert':recovering?'enable':'enable-auto',s.active?restore:enable)
    const updateLabel=upgrade?.reads && !upgrade.navigation && !upgrade.picker
      ? tr('更新并检测已读同步','Update and check read sync')
      : upgrade?.navigation && upgrade.picker
      ? tr('更新跨窗口跳转和模型切换','Update cross-window navigation and model switching')
      : upgrade?.navigation ? tr('更新跨窗口跳转','Update cross-window navigation')
      : tr('更新以启用模型切换','Update to enable model switching')
    control('railOnce',upgrade?updateLabel:tr('仅启用本构建','Enable for this build only'),
      upgrade?'upgrade':'enable',upgrade || (enable && !auto))
    $('railOnce').classList.toggle('primary',!!upgrade)
    $('railConfirm').classList.toggle('primary',!s.active)
    $('railAuto').classList.toggle('primary',!!grant && !upgrade)
    control('railRestore',tr('确认还原','Restore original'),'revert',restore&&!s.active)
    control('railAuto',tr('授权本机升级后自动恢复','Allow automatic recovery after upgrades'),'grant',grant)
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
    display()
  }
}
