import {$,el} from './dom.js'
import {t} from './locale.js'

function fill(select,items,value) {
  select.replaceChildren(...items.map(([id,label])=>new Option(label,id)))
  if (items.some(([id])=>id===value)) select.value=value
  select.title=select.options[select.selectedIndex]?.text || ''
}

export function modelSwitcher(request,sync) {
  const trigger=$('modelTrigger'),box=$('modelOptions'),status=$('modelStatus')
  const agent=$('modelAgent'),model=$('modelName'),effort=$('modelEffort')
  const apply=$('modelApply'),cancel=$('modelCancel'),refresh=$('modelRefresh')
  let context,blocked=false

  function close(focus=false) {
    if (box.hidden) return false
    box.hidden=true
    trigger.setAttribute('aria-expanded','false')
    if (focus) trigger.focus({preventScroll:true})
    return true
  }
  function reset() {
    context=null
    close()
    trigger.hidden=true
  }
  function choices(id) {
    const {state,groups,catalog}=context
    const directory=groups?.find(g=>g.id===id)?.models || []
    if (id!==state.agent) return directory
    // options may contain just the current model, without its available efforts.
    const merged=new Map()
    for (const item of [...state.models,...directory,...(catalog?.agent===id?catalog.models:[])]) {
      if (!merged.has(item.id) || item.efforts.length || !merged.get(item.id).efforts.length)
        merged.set(item.id,item)
    }
    return [...merged.values()]
  }
  function render() {
    const {state,loading,busy,error,confirm,groups,home,listing}=context
    const current=state?.staged || state
    const active=current && choices(current.agent).find(m=>m.id===current.model)
    const name=active?.label || current?.label || current?.model || t('默认')
    const level=active?.efforts.find(e=>e.value===current.effort)?.label || current?.effort
    const label=busy?t('切换中…'):current?[state.staged && t('待切换'),current.agent,name,level].filter(Boolean).join(' · '):
      loading?t('正在读取模型…'):t('切换模型')
    trigger.replaceChildren(el('span','',label))
    trigger.title=error || t('切换模型')+' · '+label
    trigger.classList.toggle('staged',!!state?.staged)
    trigger.disabled=blocked || busy || loading
    if (box.hidden) return
    const locked=blocked || busy || loading
    const cross=!!state && agent.value!==state.agent
    const same=current && agent.value===current.agent && model.value===current.model &&
      (!effort.value || effort.value===current.effort)
    agent.disabled=locked || agent.options.length<2
    model.disabled=locked || !model.options.length
    effort.disabled=locked
    cancel.hidden=!state?.staged
    cancel.disabled=locked || !!state?.unconfirmed
    refresh.disabled=locked || !!listing
    apply.disabled=locked || !model.value || same || !state || !!state.unconfirmed || (cross && home==null)
    apply.textContent=t(busy?'切换中…':confirm?'确认切换':'应用')
    status.classList.toggle('warning',!!(error || confirm || state?.unconfirmed))
    status.textContent=error || t(state?.unconfirmed?'切换结果待核对，请刷新模型或查看原会话':
      confirm?'切换主会话会更改 Bot 默认 Agent，影响新会话、自动化和群组。':
      cross || state?.staged?'发送后由 Orca 执行切换，以原会话为准。':
      listing?'读取其他 Agent…':groups && home===null?'无法确认 Bot 主会话，不能切换 Agent':'')
  }
  function fields(pick) {
    const {state,groups,home}=context
    const agents=new Map()
    if (state) agents.set(state.agent,state.agent)
    if (home!=null) for (const g of groups || []) agents.set(g.id,g.name)
    if (state?.staged && !agents.has(state.staged.agent)) agents.set(state.staged.agent,state.staged.agent)
    fill(agent,[...agents],pick?.agent)
    const list=state?choices(agent.value):[]
    const names=list.map(m=>[m.id,m.label+(m.isDefault?' · '+t('默认'):'')])
    const selected=pick?.model || list.find(m=>m.isDefault)?.id
    if (!list.some(m=>m.id===selected)) names.unshift(['',t('选择模型')])
    fill(model,names,selected)
    const item=list.find(m=>m.id===model.value)
    const levels=item?.efforts.map(e=>[e.value,e.label]) || []
    const level=pick?.effort ?? item?.defaultEffort
    effort.parentElement.hidden=!levels.length
    if (!levels.some(([value])=>value===level)) levels.unshift(['',t('默认')])
    fill(effort,levels,level)
    render()
  }
  function pick() {
    return {agent:agent.value,model:model.value,effort:effort.value||null}
  }
  function edit(next) {
    context.confirm=false
    context.error=''
    fields(next)
  }
  agent.onchange=()=>{
    const {state}=context
    edit([state.staged,state].find(s=>s?.agent===agent.value) || {agent:agent.value})
  }
  model.onchange=()=>edit({agent:agent.value,model:model.value})
  effort.onchange=()=>edit(pick())

  async function load(c) {
    if (!c || c.busy || c.loading) return
    c.loading=true
    c.error=''
    c.confirm=false
    render()
    try {
      const state=await request('modelState',c.input)
      if (context!==c) return
      c.state=state
      if (state) c.expected=c.applied || state.staged?state.modelRevision:null
      trigger.hidden=!state
      if (!state) close()
    } catch (error) {
      c.error=error.message
      c.state=null
    } finally {
      c.loading=false
      if (context===c) {fields(c.state?.staged || c.state);sync()}
    }
  }
  async function list(c) {
    if (c.listing || c.groups) return
    const requestId=c.listing=Symbol()
    render()
    const preserve=()=>{
      if (context!==c) return
      const current=c.state?.staged || c.state
      const selected=pick()
      if (effort.parentElement.hidden && current?.agent===selected.agent && current.model===selected.model)
        selected.effort=current.effort
      fields(selected.model?selected:current)
    }
    // The current session's catalog can arrive well before discovery finishes
    // on all providers. Neither request should erase a user's live selection.
    await Promise.all([
      request('modelCatalog',c.input).then(value=>{
        if (c.listing!==requestId) return
        c.catalog=value
        preserve()
      }).catch(()=>{}),
      request('modelChoices',c.input).then(value=>{
        if (c.listing!==requestId) return
        c.groups=value.agents
        c.home=value.home
        preserve()
      }).catch(()=>{
        if (c.listing===requestId && !c.error) c.error=t('未能读取其他 Agent，可继续选择当前模型或刷新。')
      })
    ])
    if (c.listing!==requestId) return
    c.listing=false
    if (context===c) render()
  }
  trigger.onclick=()=>{
    if (!context || trigger.disabled || close()) return
    box.hidden=false
    trigger.setAttribute('aria-expanded','true')
    context.confirm=false
    fields(context.state?.staged || context.state)
    if (context.state) void list(context)
    else void retry()
    box.scrollIntoView?.({block:'nearest'})
  }
  async function retry() {
    const c=context
    if (!c || c.busy || c.loading) return
    c.groups=null
    c.catalog=null
    await load(c)
    if (context===c && c.state) await list(c)
  }
  refresh.onclick=retry

  async function commit(event,clear) {
    const c=context
    if (!event.isTrusted || !c || box.hidden || (clear?cancel:apply).disabled || c.busy) return
    if (!clear && agent.value!==c.state.agent && c.home && !c.confirm) {
      c.confirm=true
      render()
      return
    }
    const change=clear?{cancel:true}:{...pick(),confirmHome:!!c.confirm}
    c.busy=true
    c.error=''
    render()
    sync()
    try {
      const state=await request('switchModel',{...c.input,...change,confirm:true,modelRevision:c.state.modelRevision})
      if (context!==c) return
      c.state=state
      c.listing=false
      c.error=''
      c.applied=true
      c.expected=state.modelRevision
      close()
      $('reply').focus({preventScroll:true})
      $('reply').scrollIntoView?.({block:'nearest'})
    } catch (error) {
      if (context!==c) return
      c.busy=false
      c.reconciling=true
      await load(c)
      c.error=error.message
    } finally {
      c.busy=false
      c.reconciling=false
      c.confirm=false
      if (context===c) {render();sync()}
    }
  }
  apply.onclick=e=>commit(e,false)
  cancel.onclick=e=>commit(e,true)

  function update(row,data,locked,enabled,at) {
    if (!enabled && !context?.busy) return reset()
    blocked=locked
    if (context?.data!==data) {
      reset()
      const other=$('compose').classList.contains('other')
      if (other) {
        $('send').before(trigger)
        $('compose').append(box)
      } else {
        $('composeHead').append(trigger)
        $('composeHead').after(box)
      }
      trigger.hidden=false
      context={data,at,input:{id:row.id,at:row.at,version:data.version,revision:data.revision}}
      void load(context)
    } else if (context?.state && context.at!==at && box.hidden && !context.busy && !blocked) {
      context.at=at
      void load(context)
    } else if (context) render()
  }
  return {update,reset,close,busy:()=>!!(context?.busy || context?.reconciling || context?.state?.unconfirmed),
    revision:()=>context?.expected || null,
    blocked:message=>['当前会话正在发送或切换模型，请稍后重试','会话或模型已变化，请刷新后重试','会话状态已变化，请在原会话中核对',
      '切换结果待核对，请刷新模型或查看原会话','暂时无法读取模型，请检查会话连接后重试'].some(s=>t(s)===message),
    changed:id=>{if (context?.input.id===id && !context.busy) void load(context)}}
}
