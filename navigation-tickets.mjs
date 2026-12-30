import {createHash,randomUUID} from 'node:crypto'
const errors={
  "cancelled": "窗口或工作区已切换，已停止跳转",
  "gone": "原会话已删除或无法恢复",
  "missing": "当前窗口找不到对应工作区，请检查侧栏中的主机连接",
  "unsupported": "该主机不支持打开原会话",
  "unreachable": "无法连接会话所在主机",
  "ambiguous": "找到多个匹配的会话标签页",
  "tab-missing": "当前窗口未找到原会话标签页",
  "timeout": "跳转超时，请按 ⌘R 重新加载当前 Orca 窗口后再试",
  "unclaimed": "当前窗口未响应，请按 ⌘R 重新加载当前 Orca 窗口后再试",
  "unavailable": "无法跳转，请按 ⌘R 重新加载当前 Orca 窗口后再试",
  "failed": "未能选中原会话，请按 ⌘R 重新加载当前 Orca 窗口后再试",
  "overridden": "远端更新切换了当前标签页"
}
// Complete the panel request before waiting for the renderer command. The
// opaque ticket is unique to this click. Only the worker resolves a target.
export function pairedNavigation(orca,usable=()=>true) {
  let pending
  let lastPulse = 0
  const results = new Map()
  function finish(result) {
    const {token,target,timer} = pending
    clearTimeout(timer)
    pending = null
    const reference = target.session
      ? createHash('sha256').update(target.session).digest('hex').slice(0,12) : 'workspace'
    console.info('看板会话跳转',reference,result)
    results.set(token,{result,session:!!target.session})
    setTimeout(()=>results.delete(token),30000).unref()
  }
  function pulse() {
    if (!lastPulse) console.info('看板跳转接口已连接 · 按面板定位')
    lastPulse = Date.now()
    if (pending && !pending.claimed) return pending.token
    return null
  }
  // Orca assigns a public panel ID per renderer and contribution. A status
  // update reaches every window, but only the originating frame can claim it.
  orca.panels.handle('claimNavigation',(input,ctx)=>{
    if (!pending || pending.claimed || input?.token!==pending.token ||
        ctx.panel.id!==pending.panelId || !usable(ctx.panel.id,input.generation)) return null
    pending.claimed = true
    clearTimeout(pending.timer)
    pending.timer = setTimeout(()=>finish('timeout'),Math.max(0,pending.deadline-Date.now()+100))
    return pending.target.session ? {...pending.target,requestStartedAt:pending.deadline-15000} : pending.target
  })
  orca.commands.register('navigatePaired',input=>{
    if (pending?.claimed && input?.token===pending.token && typeof input.result==='string') {
      finish(input.result==='cancelled' || usable(pending.panelId,input.generation) ? input.result : 'unavailable')
    }
    return null
  })
  function open(host,dest,panel) {
    if (pending) throw new Error('正在打开会话，请稍候')
    if (!panel?.id) throw new Error(errors.unclaimed)
    const token = panel.surface+':'+randomUUID()
    const target = {host,worktree:dest.id ?? null,session:dest.session ?? null}
    const timer = setTimeout(()=>{
      if (pending?.token===token) finish(lastPulse> Date.now()-8000 ? 'unclaimed' : 'unavailable')
    },6500)
    pending = {token,target,timer,panelId:panel.id,deadline:Date.now()+15000}
    // The periodic read sync also carries an unclaimed ticket, so a missed
    // status notification or transient focus change cannot drop the click.
    orca.host.call('statusBar.update',{id:'navigation',visible:false,text:token})
      .catch(()=>console.warn('看板跳转通知未送达'))
    return {ticket:token}
  }
  async function result(token) {
    if (pending?.token===token) return {ticket:token}
    const settled = results.get(token)
    if (!settled) throw new Error('跳转请求已过期，请重试')
    results.delete(token)
    const {result,session} = settled
    if (result==='opened') return session ? '已打开原会话' : '已打开工作区'
    if (result==='opened-owner') return '已请求切换到原会话所在窗口'
    if (result==='opened-local') return '已在本机打开原会话'
    throw new Error(Object.hasOwn(errors,result) ? errors[result] : errors.failed)
  }
  return {open,pulse,result,cancel:()=>{if(pending)finish('cancelled')}}
}
