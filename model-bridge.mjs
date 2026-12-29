import {randomUUID} from 'node:crypto'

export const changed='会话或模型已变化，请刷新后重试'
export const unavailable='暂时无法读取模型，请检查会话连接后重试'
export const unconfirmed='切换结果待核对，请刷新模型或查看原会话'

// A status bar signal is only a wake-up. The worker owns all jobs, including
// simultaneous reads for other cards, and never puts a session id on the bar.
export function modelBridge(orca,rail,wake,timeout=8500) {
  const pending=new Map()
  async function generation(panel) {
    const s=await rail.status()
    return s.active && s.capabilities?.nativePicker && rail.windows.usable(panel.id,s.bridgeGen)
      ? s.bridgeGen : null
  }
  function claim(panel,gen) {
    if (!gen || !rail.windows.usable(panel.id,gen)) return []
    const jobs=[]
    for (const entry of pending.values()) {
      if (entry.panelId!==panel.id || entry.gen!==gen || entry.claimed || entry.job.deadline<=Date.now()) continue
      entry.claimed=true
      jobs.push(entry.job)
    }
    return jobs
  }
  orca.panels.handle('completeModel',(input,ctx)=>{
    const entry=pending.get(input?.token)
    if (!entry?.claimed || entry.panelId!==ctx.panel.id || entry.gen!==input.generation ||
        !rail.windows.usable(entry.panelId,entry.gen)) return false
    entry.finish(input)
    return true
  })
  async function call(panel,target,request) {
    const gen=await generation(panel)
    const {action,params}=request
    const write=action==='setOption' || action==='setTargetSelection'
    if (!gen || !target?.sessionId ||
        (!write && action!=='read' && action!=='catalog' && action!=='pick') ||
        (write && params?.envelope?.sessionId!==target.sessionId) ||
        (action==='setOption' && !['model','effort','serviceTier','fastMode'].includes(params.key))) throw Error(unavailable)
    const token=randomUUID()
    const ms=action==='pick'?90000:action==='catalog'?23000:timeout
    const job={...request,...target,token,deadline:Date.now()+ms}
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>finish({error:write && entry.claimed?'uncertain':'offline'}),ms)
      function finish(result) {
        if (!pending.delete(token)) return
        clearTimeout(timer)
        if (write && !result.error && result.ok!==true) result={error:'uncertain'}
        if (!result.error) return resolve(result)
        const message=result.error==='refused'?'Orca 拒绝了这次切换，请在原会话核对':
          result.error==='changed'?changed:result.error==='uncertain'?unconfirmed:unavailable
        reject(Error(message))
      }
      const entry={gen,panelId:panel.id,job,finish}
      pending.set(token,entry)
      // The regular bridgeHello heartbeat also drains a missed signal.
      void wake().catch(()=>{})
    })
  }
  return {generation,claim,call}
}
