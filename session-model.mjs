import {createHash,randomUUID} from 'node:crypto'
import {setTimeout as delay} from 'node:timers/promises'
import {checkDestination,checkRevision,sessionTarget} from './actions.mjs'
import {changed,unavailable,unconfirmed} from './model-bridge.mjs'
import {cli} from './sources.mjs'

function canonical(value) {
  if (value==null || typeof value!=='object') return JSON.stringify(value??null)
  if (Array.isArray(value)) return '['+value.map(canonical).join(',')+']'
  return '{'+Object.keys(value).sort().filter(k=>value[k]!==undefined)
    .map(k=>JSON.stringify(k)+':'+canonical(value[k])).join(',')+'}'
}
const digest=value=>createHash('sha256').update(canonical(value)).digest('hex')

export function envelope(sessionId,action,fields,fence) {
  if (!Number.isSafeInteger(fence) || fence<0) throw Error(changed)
  return {sessionId,clientOperationId:Date.now()+'-'+randomUUID().replaceAll('-',''),
    expectedRuntimeFence:fence,payloadFingerprint:digest({method:'agentSession.'+action,sessionId,fields})}
}

function models(list) {
  return (Array.isArray(list)?list:[]).filter(m=>typeof m?.id==='string' && m.id).map(m=>{
    const levels=m.chatEfforts??m.efforts
    const efforts=(Array.isArray(levels)?levels:[]).map(e=>typeof e==='string'?{value:e}:e)
      .filter(e=>typeof e?.value==='string' && e.value).map(e=>({value:e.value,label:e.label||e.value}))
    return {id:m.id,label:m.label||m.id,efforts,defaultEffort:m.defaultEffort||null,isDefault:!!m.isDefault}
  })
}

function selection({agent,model,effort}) {
  return {agent,model:model||'',effort:effort||''}
}

function view(target,state) {
  const active=selection(state)
  const staged=state.staged ? {...selection({...state.staged.options,agent:state.staged.agent}),
    label:state.staged.modelLabel||null}:null
  return {...active,staged,models:models(state.models),
    modelRevision:digest([target.host,target.sessionId,active,state.staged])}
}

// installed also lists terminal-only agents. Orca's unfiltered models command
// applies its own chat eligibility filter and can take ~20s on first demand.
function catalogCache(run) {
  const cache=new Map()
  return async (host,worktree,refresh=false)=>{
    const key=JSON.stringify([host,worktree])
    const old=cache.get(key)
    if (!refresh && old && old.until>Date.now()) return old.result
    const flags=worktree?['--worktree','id:'+worktree]:[]
    const result=Promise.all([run(host,['agent','installed',...flags]),
      run(host,['agent','models',...flags],25000)]).then(([installed,rows])=>{
      if (!Array.isArray(rows) || !Array.isArray(installed?.agents)) throw Error(unavailable)
      return installed.agents.flatMap(({id,name})=>{
        const row=rows.find(r=>r.agent===id)
        const choices=row?.unavailable || row?.error || row?.origin==='unknown'?[]:models(row?.models)
        return choices.length?[{id,name:name||id,models:choices}]:[]
      })
    })
    cache.set(key,{until:Date.now()+60000,result})
    try { return await result }
    catch {
      if (cache.get(key)?.result===result) cache.delete(key)
      throw Error(unavailable)
    }
  }
}

async function homeOf(task,run) {
  if (task.source==='project' && !task.jump?.bot) return false
  if (!task.jump?.bot) return null
  try {
    const result=await run(task.host,['bot','chats','--bot',task.jump.bot])
    const matches=result.chats.filter(c=>c.id===task.session)
    if (result.truncated || matches.length!==1 || matches[0].closed) return null
    const chat=matches[0]
    if (chat.homeOf==='owner') return true
    if (chat.home===false && !chat.homeOf) return false
  } catch {}
  return null
}

export function sessionModels(bridge,lock,run=cli) {
  const catalog=catalogCache(run)
  const unresolved=new Map()
  const key=target=>JSON.stringify([target.host,target.sessionId])
  const destination=(task,query=run)=>checkDestination(task,'orca_session_id:'+task.session,query)
  async function read(panel,target,fenced=false) {
    if (!target) throw Error(changed)
    const state=await bridge.call(panel,target,{action:'read',fenced})
    if (!state.agent || !state.stamp) throw Error(unavailable)
    const pending=unresolved.get(key(target))
    if (pending?.matches(state)) unresolved.delete(key(target))
    return state
  }
  async function state(task,input,panel) {
    checkRevision(task,input)
    if (!await bridge.generation(panel)) return null
    const target=sessionTarget(task,await destination(task))
    if (!target) return null
    const result=view(target,await read(panel,target))
    return {...result,unconfirmed:unresolved.has(key(target))}
  }
  // A click opens both catalogs. Share only their in-flight CLI lookup for
  // this exact task object. Writes, cancellation and sends always revalidate.
  const listing=new WeakMap()
  async function lookup(task,input,panel) {
    checkRevision(task,input)
    if (!await bridge.generation(panel)) throw Error(unavailable)
    if (!listing.has(task)) {
      const runListing=(host,args)=>run(host,args,args[1]==='show'?15000:9000)
      const request=destination(task,runListing)
      listing.set(task,request.finally(()=>listing.delete(task)))
    }
    const place=await listing.get(task)
    const target=sessionTarget(task,place)
    if (!target || !place.agent) throw Error(changed)
    return {target,place}
  }
  async function available(task,input,panel) {
    const {place,target}=await lookup(task,input,panel)
    const result=await bridge.call(panel,target,{action:'catalog',agent:place.agent})
    return {agent:place.agent,models:models(result.models)}
  }
  async function choices(task,input,panel) {
    const {place}=await lookup(task,input,panel)
    const [agents,home]=await Promise.all([catalog(task.host,place.worktreeId),homeOf(task,run)])
    return {agents,home}
  }
  async function verify(task,input,panel,target) {
    if (!input.modelRevision && !unresolved.size) return
    if (!target) {
      // A lost or ambiguous place must not bypass a claimed, late write.
      if ([...unresolved.values()].some(p=>p.host===task.host && p.root===task.session)) throw Error(unconfirmed)
      if (input.modelRevision) throw Error(changed)
      return
    }
    if (!input.modelRevision && !unresolved.has(key(target))) return
    const actual=view(target,await read(panel,target))
    if (unresolved.has(key(target))) throw Error(unconfirmed)
    if (input.modelRevision && actual.modelRevision!==input.modelRevision) throw Error(changed)
  }
  async function apply(task,input,panel,stillCurrent=()=>true) {
    checkRevision(task,input)
    if (input.confirm!==true || !input.modelRevision || !await bridge.generation(panel)) throw Error(changed)
    return lock(task,async reserve=>{
      const place=await destination(task)
      const target=reserve(place)
      let current=await read(panel,target,true)
      if (unresolved.has(key(target))) throw Error(unconfirmed)
      if (view(target,current).modelRevision!==input.modelRevision) throw Error(changed)
      const active=current.agent
      const {agent,model,effort}=input
      async function write(action,fields,matches) {
        // Never retry an admitted write. Reconcile the live snapshot, including
        // an operation that reached Orca but lost its acknowledgement.
        const latest=await destination(task)
        if (!stillCurrent() || current.agent!==active || latest?.agent!==active || latest.worktreeId!==place.worktreeId ||
            sessionTarget(task,latest)?.paneKey!==target.paneKey) throw Error(changed)
        const params={...fields,envelope:envelope(target.sessionId,action,fields,current.fence)}
        try {
          await bridge.call(panel,target,{action,stamp:current.stamp,params})
        } catch (error) {
          if (error.message!==unconfirmed) throw error
        }
        unresolved.set(key(target),{matches,host:task.host,root:task.session})
        for (const wait of [0,120,400]) {
          if (wait) await delay(wait)
          try { current=await read(panel,target,true) } catch { throw Error(unconfirmed) }
          if (matches(current)) return
        }
        throw Error(unconfirmed)
      }
      const cancel=()=>write('setTargetSelection',{targetSelection:null},s=>!s.staged)
      if (input.cancel===true) {
        if (!current.staged) throw Error(changed)
        await cancel()
      } else {
        const cross=agent!==active
        const supports=m=>m.id===model && (effort==null || m.efforts.some(e=>e.value===effort))
        if (cross) {
          // A session-scoped modelCatalog lists the current provider only.
          // Recheck the target against Orca's chat catalog for this worktree.
          const groups=await catalog(task.host,place.worktreeId,true)
          if (!groups.some(g=>g.id===agent && g.models.some(supports))) throw Error(changed)
          const home=await homeOf(task,run)
          if (home===null) throw Error('无法确认 Bot 主会话，不能切换 Agent')
          if (home && input.confirmHome!==true) throw Error('请确认更改 Bot 默认 Agent')
          const staged=current.staged?.agent===agent ? current.staged : null
          const prior=staged?.options?.model===model ? staged.options : null
          const targetSelection={agent,options:{...prior,model,...effort && {effort}},
            ...staged?.permissionMode && {permissionMode:staged.permissionMode}}
          await write('setTargetSelection',{targetSelection},s=>s.staged?.agent===agent &&
            s.staged.options?.model===model && (!effort || s.staged.options.effort===effort))
        } else {
          // options can report just the current id and no effort choices.
          if (!models(current.models).some(supports)) {
            const listing=await bridge.call(panel,target,{action:'catalog',agent})
            if (!models(listing.models).some(supports)) throw Error(changed)
          }
          if (current.staged) await cancel()
          for (const [key,value] of [['model',model],['effort',effort]]) {
            if (value && current[key]!==value)
              await write('setOption',{key,value},s=>s.agent===active && s[key]===value && !s.staged)
          }
        }
      }
      return view(target,current)
    })
  }
  return {state,available,choices,apply,verify}
}
