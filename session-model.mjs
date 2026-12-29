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

// The native picker owns its catalog. Only validate the submitted options
// here, against the actual session (or the destination agent's chat catalog).
function supports(list,{model,effort,fastMode,serviceTier}) {
  const item=Array.isArray(list) && list.find(m=>m.id===model)
  if (!item || typeof model!=='string' || !model) return false
  const allows=(options,id)=>Array.isArray(options) && options.some(o=>(o?.value??o)===id)
  if (effort!=null && !allows(item.chatEfforts??item.efforts,effort)) return false
  if (serviceTier!=null) return fastMode==null && !!item.serviceTiers?.length &&
    (serviceTier==='default' || allows(item.serviceTiers,serviceTier))
  return fastMode==null || (item.supportsFastMode && !item.serviceTiers?.length && ['true','false'].includes(fastMode))
}

function selection({agent,model,effort,fastMode,serviceTier}) {
  return {agent,model:model||'',effort:effort||'',
    ...serviceTier?{serviceTier}:fastMode!=null?{fastMode:String(fastMode)}:{}}
}

function optionsOf({effort,serviceTier,fastMode}) {
  return {...effort && {effort},...serviceTier!=null && {serviceTier},...fastMode!=null && {fastMode}}
}

function view(target,state) {
  const active=selection(state)
  const staged=state.staged ? {...selection({...state.staged.options,agent:state.staged.agent}),
    label:state.staged.modelLabel||null}:null
  return {...active,staged,label:state.models?.find(m=>m.id===active.model)?.label||null,
    modelRevision:digest([target.host,target.sessionId,active,state.staged])}
}

async function checkAgent(run,host,worktree,choice) {
  const flags=worktree?['--worktree','id:'+worktree]:[]
  // 'installed' includes terminals. Unfiltered 'models' applies Orca's chat
  // eligibility checks. Refresh both at commit, never trust a menu cache.
  const [installed,rows]=await Promise.all([run(host,['agent','installed',...flags]),
    run(host,['agent','models',...flags],25000)]).catch(()=>{throw Error(unavailable)})
  const row=Array.isArray(rows) && rows.find(r=>r.agent===choice.agent)
  if (!installed?.agents?.some(a=>a.id===choice.agent) || !row) throw Error(changed)
  if (row.error || row.unavailable || row.origin==='unknown')
    throw Error('目标 Agent 的模型目录不可用，未切换。请检查账号或连接后重试。')
  if (!supports(row.models,choice)) throw Error(changed)
  return row.models.find(m=>m.id===choice.model)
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
  async function pick(task,input,panel) {
    checkRevision(task,input)
    if (!input.modelRevision || !await bridge.generation(panel)) throw Error(changed)
    const place=await destination(task)
    const target=sessionTarget(task,place)
    const state=view(target,await read(panel,target))
    if (state.modelRevision!==input.modelRevision || place.agent!==state.agent) throw Error(changed)
    if (unresolved.has(key(target))) throw Error(unconfirmed)
    const {agent,model,effort,serviceTier,fastMode}=state.staged||state
    const options=optionsOf({effort,serviceTier,fastMode})
    const value={agent,surface:'chat',choices:{...model && {model},options}}
    const {right,top,bottom,width}=input.anchor||{}
    const result=await bridge.call(panel,target,{action:'pick',agent:state.agent,worktreeId:place.worktreeId||null,
      value,...[right,top,bottom,width].every(Number.isFinite) && width>0 && {anchor:{right,top,bottom,width}}})
    if (!result.pick) return null
    const selected=result.pick
    if (!selected.agent || !selected.model) throw Error(changed)
    const edits=optionsOf(selected)
    if (selected.agent===agent && selected.model===model &&
        Object.entries(edits).every(([k,v])=>options[k]===v)) return null
    const home=selected.agent!==state.agent && await homeOf(task,run)
    if (home===null) throw Error('无法确认 Bot 主会话，不能切换 Agent')
    return {agent:selected.agent,model:selected.model,...edits,home}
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
      const {agent,model}=input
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
        const options={model,...optionsOf(input)}
        if (cross) {
          // A session-scoped modelCatalog lists the current provider only.
          // Recheck the target against Orca's chat catalog for this worktree.
          const item=await checkAgent(run,task.host,place.worktreeId,input)
          const home=await homeOf(task,run)
          if (home===null) throw Error('无法确认 Bot 主会话，不能切换 Agent')
          if (home && input.confirmHome!==true) throw Error('请确认更改 Bot 默认 Agent')
          const staged=current.staged?.agent===agent ? current.staged : null
          const prior=staged?.options?.model===model ? staged.options : null
          const targetSelection={agent,options:{...prior,...options},...item.label && {modelLabel:item.label},
            ...staged?.permissionMode && {permissionMode:staged.permissionMode}}
          await write('setTargetSelection',{targetSelection},s=>s.staged?.agent===agent &&
            Object.entries(options).every(([k,v])=>s.staged.options?.[k]===v))
        } else {
          // options can report just the current id and no effort choices.
          if (!supports(current.models,input)) {
            const listing=await bridge.call(panel,target,{action:'catalog',agent})
            if (!supports(listing.models,input)) throw Error(changed)
          }
          if (current.staged) await cancel()
          for (const [key,option] of Object.entries(options)) {
            // Staged options are strings. A live fastMode switch takes a boolean.
            const value=key==='fastMode'?option==='true':option
            if (current[key]!==value)
              await write('setOption',{key,value},s=>s.agent===active && s[key]===value && !s.staged)
          }
        }
      }
      return view(target,current)
    })
  }
  return {state,pick,apply,verify}
}
