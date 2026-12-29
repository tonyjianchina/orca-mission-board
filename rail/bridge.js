// This source is compiled once at release time. All renderer references are
// arguments of the enclosing factory. No renderer code runs during discovery.
const generation='GENERATION12'
async function route(plugins,pluginKey,surface,name,input) {
  const entry=surface==='editor'
    ? await plugins.readCustomEditorEntry({pluginKey,editorId:'wide'})
    : await plugins.readPanelEntry({pluginKey,panelId:'board'})
  if (!entry?.sessionToken) return
  const r=await plugins.panelAction({sessionToken:entry.sessionToken,action:'plugin.request',
    params:{name,input:{...input,generation}}})
  return r?.ok && r.value?.output
}
function watchBoardReads(store,plugins,pluginKey) {
  let busy=false, disposed=false
  async function poll() {
    if (busy || disposed) return
    busy=true
    try {
      const replies=await Promise.all(['editor','panel'].map(s=>
        route(plugins,pluginKey,s,'bridgeHello',{}).catch(()=>null)))
      for (const reply of replies) {
        if (disposed) return
        if (reply?.token) void navigateBoardTask(plugins,pluginKey,reply.token,()=>!disposed)
      }
      if (__mbFocusInput && replies.some(r=>r?.readSync) && !disposed)
        await syncBoardReads(store,plugins,pluginKey,()=>!disposed)
    } catch {} finally { busy=false }
  }
  const timer=setInterval(poll,5000)
  return {pluginKey,poll,stop(){disposed=true;clearInterval(timer)}}
}

async function navigateBoardTask(plugins,pluginKey,token,current) {
  if (!current() || document.visibilityState==='hidden') return
  const origin=__mbStore.getState()
  let cancelled=false,transferring=false
  const stop=event=>{
    if(transferring && (event?.type==='blur'||event?.type==='visibilitychange')) return
    if(event?.type==='blur' && event.target!==window) return
    cancelled=true
  }
  const valid=()=>!cancelled && current() && (transferring || document.visibilityState!=='hidden')
  const events=['pointerdown','keydown','blur','visibilitychange']
  for(const name of events) window.addEventListener(name,stop,true)
  try {
    const target=await route(plugins,pluginKey,token.split(':')[0],'claimNavigation',{token})
    if (!target) return
    let result='failed'
    try {
      const state=__mbStore.getState()
      if (state.activeWorktreeId!==origin.activeWorktreeId ||
          state.activeWorkspaceExecutionHostId!==origin.activeWorkspaceExecutionHostId ||
          state.getActiveTab(state.activeWorktreeId)?.id!==origin.getActiveTab(origin.activeWorktreeId)?.id)
        stop()
      result=await selectBoardTask(target,valid,()=>{transferring=true})
    } finally {
      await plugins.invokeCommand({pluginKey,commandId:'navigatePaired',
        args:{generation,token,result:valid()?result:'cancelled'}})
    }
  } catch {} finally {
    for(const name of events) window.removeEventListener(name,stop,true)
  }
}

async function selectBoardTask({host,worktree,session,requestStartedAt=Date.now()},current,handoff=()=>{}) {
  const deadline=requestStartedAt+15000
  const local=host==='local', executionHostId=local?'local':'runtime:'+encodeURIComponent(host)
  const target=local?{kind:'local'}:{kind:'environment',environmentId:host}
  const get=()=>__mbStore.getState(), initial={...get()}
  const match=(s,t)=>t?.contentType==='agent-session' && t.entityId===session && __mbTabHost(s,t)===executionHostId
  const tabs=s=>s.unifiedTabsByWorktree[worktree]?.filter(t=>t.worktreeId===worktree && match(s,t)) || []
  const frame=()=>__mbFrames?.get(host+':'+worktree)
  const cursor=new Map(__mbFrames||[])
  const oldTab=initial.getActiveTab(initial.activeWorktreeId)?.id
  let moved=false,done=false
  const selected=s=>s.activeWorktreeId===worktree && (s.activeWorkspaceExecutionHostId??'local')===executionHostId
  const valid=()=>!done && current() && (moved?selected(get()):
    get().activeWorktreeId===initial.activeWorktreeId &&
    get().activeWorkspaceExecutionHostId===initial.activeWorkspaceExecutionHostId &&
    get().getActiveTab(initial.activeWorktreeId)?.id===oldTab)
  const check=()=>{
    if(!valid()) throw 'cancelled'
    if(Date.now()>=deadline) throw 'timeout'
  }
  const wait=ms=>new Promise(resolve=>setTimeout(resolve,Math.min(ms,deadline-Date.now())))
  async function limit(p) {
    let ready=false,value,error
    Promise.resolve(p).then(v=>{value=v;ready=true},()=>{error=true;ready=true})
    while(!ready) {check();await wait(30)}
    check()
    if(error) throw 'failed'
    return value
  }
  // Only after reveal has confirmed the exact session and its current workspace.
  // Orca filters foreign workspaces out of this renderer's tab inventory.
  async function selectOwner() {
    const api=window.api?.ownership
    if(!api?.windowKey || typeof api.get!=='function' || typeof api.select!=='function') return 'tab-missing'
    const snapshot=await limit(Promise.resolve().then(()=>api.get()).catch(()=>null))
    if(!snapshot?.ownerByWorkspace) return 'tab-missing'
    if(tabs(get()).length) return null
    // Mirror Orca's host-scoped lookup. A detached tab overrides its workspace.
    // 1.4.324 compares the requested ID to the renderer's unified tab ID
    // verbatim. A runtime frame ID can focus the window but leave an editor active.
    const key=executionHostId+'|'+worktree
    const nativeId='structured-agent-session-'+session, runtimeId='agent-session:'+session
    const groups=snapshot.splitByWorkspace?.[key]??[]
    const matching=groups.filter(g=>g.agentSessionIds?.includes(session) ||
      (g.agentSessionIds===undefined && (g.tabIds?.includes(nativeId) || g.tabIds?.includes(runtimeId))))
    if(matching.length>1) return 'ambiguous'
    const split=matching[0]
    const owner=split?split.windowKey:(snapshot.ownerByWorkspace[key]??'main')
    if(!owner || owner===api.windowKey) return 'tab-missing'
    let tabId=nativeId
    if(split && !split.tabIds?.includes(nativeId)) {
      if(split.tabIds?.includes(runtimeId)) tabId=runtimeId
      else {
        // A split group can contain several tabs with opaque IDs. Only use
        // the entry for this exact host, workspace, window and session.
        if(typeof api.listOtherWindowTabs!=='function')return 'tab-missing'
        const items=await limit(api.listOtherWindowTabs())
        if(tabs(get()).length)return null
        const matches=items.filter(t=>t.hostId===executionHostId && t.workspaceKey===worktree &&
          t.windowKey===owner && t.contentType==='agent-session' && t.entityId===session &&
          typeof t.tabId==='string' && t.tabId && split.tabIds?.includes(t.tabId))
        if(matches.length!==1)return matches.length?'ambiguous':'tab-missing'
        tabId=matches[0].tabId
      }
    }
    check()
    // A successful selection can blur/hide the sender before the reply arrives.
    // No more navigation after this point. Keep input and disposal cancellation.
    handoff()
    const reply=await limit(api.select({hostId:executionHostId,workspaceKey:worktree},{focus:true,tabId}))
    return reply?.ok===true?'opened-owner':'failed'
  }
  try {
    check()
    if(session && !tabs(initial).length) {
      const loaded=Object.values(initial.unifiedTabsByWorktree).flat().filter(t=>match(initial,t))
      if(loaded.length>1) return 'ambiguous'
      if(loaded.length) worktree=loaded[0].worktreeId
      else {
        const mod=await limit(import('./__MB_OPEN__.js'))
        const result=await limit(mod.__MB_REVEAL__({target,sessionId:session,worktreeId:worktree,
          beforeSend:check}))
        const code=result?.reason??result
        if(code==='gone') return 'gone'
        if(code==='workspace-missing') return 'missing'
        if(code==='host-cannot-open'||code==='unsupported') return 'unsupported'
        if(code==='unreachable'||code==='ambiguous') return code
        if(result?.sessionId!==session || !result.worktreeId) return 'failed'
        worktree=result.worktreeId
        await limit(mod.__MB_INVENTORY__.refresh(result,target,{current:()=>valid() && Date.now()<deadline}))
        if(!tabs(get()).length) {
          const result=await selectOwner()
          if(result) return result
        }
      }
    }
    check()
    if(!selected(get()) || get().activeView!=='terminal') {
      if(!__mbActivateWorktree(worktree,{executionHostId,runtimeEnvironmentId:local?null:host,
        navigationIntent:'user-open',providesInitialSurface:!!session})) return 'missing'
    }
    moved=true
    check()
    if(!session) return 'opened'
    const found=tabs(get())
    if(found.length!==1) return found.length?'ambiguous':'tab-missing'
    const tab=found[0],active=()=>get().getActiveTab(worktree)
    if(__mbActivateTab) {
      if(!__mbActivateTab({worktreeId:worktree,tabId:tab.id,sessionId:session,target})) return 'failed'
    } else {
      get().focusGroup(worktree,tab.groupId)
      get().activateTab(tab.id,{worktreeId:worktree})
      get().setActiveTabType('agent-session',worktree)
      __mbFocusInput?.(tab.id)
    }
    check()
    if(active()?.id!==tab.id || !match(get(),active())) return 'failed'
    if(local) return 'opened'
    const until=Math.min(deadline,Date.now()+1100)
    let confirmed=false
    do {
      await wait(50)
      check()
      const f=frame(), prior=cursor.get(host+':'+worktree)
      const fresh=f && Number.isFinite(f.snapshotVersion) && (!prior || f.snapshotVersion>prior.snapshotVersion) &&
        (!prior || prior.publicationEpoch===f.publicationEpoch) &&
        (f.worktree??worktree)===worktree && (f.updatedAt==null || f.updatedAt>requestStartedAt)
      const id='agent-session:'+session
      if(active()?.id!==tab.id || !match(get(),active())) return fresh?'overridden':'cancelled'
      if(fresh) confirmed=f.activeTabId===id || f.activeSessionId===session ||
        !!f.tabs?.some(t=>t.active && (t.id===id || t.sessionId===session))
    } while(Date.now()<until)
    return confirmed?'opened':'opened-local'
  } catch(e) {
    return !valid()?'cancelled':e==='timeout'?'timeout':'failed'
  } finally {done=true}
}
