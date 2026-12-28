// Bundled only into the verified 1.4.324 activity rail. Capture one completed
// turn per pane. The worker receives neither prompts nor message contents.
async function syncBoardReads(store, plugins, pluginKey, current) {
  const snapshot = store.getState()
  const turns = []
  for (const [key, agent] of snapshot.agentStatusByPaneKey.entries()) {
    if (!key.startsWith('structured-agent-session-') || agent.state !== 'done' ||
        agent.restoredUnconfirmed || agent.mainAgent && agent.mainAgent.state !== 'done') continue
    const marker = snapshot.unreadAgentCompletionPanes[key]
    if (marker && marker !== 'agent-completion') continue
    const start = agent.stateStartedAt
    const manual = snapshot.manuallyUnreadTurnsByPaneKey[key]
    const ack = snapshot.acknowledgedAgentsByPaneKey[key]
    const unread = !!marker || manual === start
    if (unread || ack >= start) turns.push([key, agent.updatedAt, start, unread])
  }
  const reply = await plugins.invokeCommand({
    pluginKey, commandId:'syncRead', args:{turns,panelRouting:true}
  })
  if (reply?.token && current()) {
    void navigateBoardTask(plugins,pluginKey,reply.token,current)
  }
  const result = reply?.acknowledge ?? reply
  if (!current() || !Array.isArray(result)) return
  const wanted = new Set(result)
  const latest = store.getState()
  const keys = []
  for (const [key, at, start, unread] of turns) {
    if (!unread || !wanted.has(key)) continue
    const agent = latest.agentStatusByPaneKey.get(key)
    const marker = latest.unreadAgentCompletionPanes[key]
    if (agent?.state !== 'done' || agent.restoredUnconfirmed ||
        agent.mainAgent && agent.mainAgent.state !== 'done' ||
        agent.updatedAt !== at || agent.stateStartedAt !== start ||
        latest.manuallyUnreadTurnsByPaneKey[key] !== snapshot.manuallyUnreadTurnsByPaneKey[key]) continue
    if (marker === 'agent-completion' || (!marker && latest.manuallyUnreadTurnsByPaneKey[key] === start)) {
      keys.push(key)
    }
  }
  if (keys.length) latest.acknowledgeAgents(keys, undefined, 'explicit')
}

// The status subscription wakes the bridge immediately after a board read.
// A heartbeat also covers reads made in Orca when the counts have not changed.
function watchBoardReads(store, plugins, pluginKey) {
  let busy = false
  let disposed = false
  let pending = false
  async function poll() {
    if (disposed) return
    if (busy) { pending = true; return }
    busy = true
    try {
      await syncBoardReads(store, plugins, pluginKey, () => !disposed)
    } catch {
      // A stopped or older plugin can still use its normal board entry.
    } finally {
      busy = false
      if (pending) {
        pending = false
        void poll()
      }
    }
  }
  const timer = setInterval(poll, 5000)
  return {pluginKey, poll, stop() { disposed = true; clearInterval(timer) }}
}

// Orca 1.4.324 bindings in App-B2mvEcb7: Eh is the sidebar's workspace
// activation, no resolves tab ownership and Gi requests input focus.
async function navigateBoardTask(plugins,pluginKey,token,current) {
  if (!current() || document.visibilityState==='hidden') return
  // An isolated editor owns DOM focus. Reuse the same per-window Orca
  // contribution binding as the click, even when the parent has no focus.
  const origin = K.getState()
  try {
    const entry = token.startsWith('editor:')
      ? await plugins.readCustomEditorEntry({pluginKey,editorId:'wide'})
      : await plugins.readPanelEntry({pluginKey,panelId:'board'})
    if (!current() || !entry?.sessionToken) return
    const response = await plugins.panelAction({
      sessionToken:entry.sessionToken,action:'plugin.request',
      params:{name:'claimNavigation',input:{token}}
    })
    const target = response?.ok && response.value?.output
    if (!target) return
    let result = 'failed'
    try {
      const state = K.getState()
      if (state.activeWorktreeId!==origin.activeWorktreeId ||
          state.activeWorkspaceExecutionHostId!==origin.activeWorkspaceExecutionHostId) result = 'cancelled'
      else result = await selectBoardTask(target,()=>current() && document.visibilityState!=='hidden')
    } finally {
      await plugins.invokeCommand({pluginKey,commandId:'navigatePaired',args:{token,result}})
    }
  } catch {
    // The worker may have been replaced while the workspace was loading.
  }
}

async function selectBoardTask({host,worktree,session},current) {
  if (!current()) return 'cancelled'
  const local = host==='local'
  const executionHostId = local ? 'local' : 'runtime:'+encodeURIComponent(host)
  const matches = (state,item)=>item.contentType==='agent-session' &&
    item.entityId===session && no(state,item)===executionHostId
  const findTab = state=>state.unifiedTabsByWorktree[worktree]?.find(item=>
    item.worktreeId===worktree && matches(state,item))
  const initial = K.getState()
  if (session && !findTab(initial)) {
    // A paired runtime can expose a different workspace key in this window.
    const loaded = Object.values(initial.unifiedTabsByWorktree).flat().filter(item=>matches(initial,item))
    if (loaded.length===1) worktree = loaded[0].worktreeId
    else if (!worktree) {
      // Orca's native history reveal resolves the workspace on the owning host.
      const deadline = Date.now()+16000
      const {activeWorktreeId,activeWorkspaceExecutionHostId} = initial
      const valid = ()=>current() && Date.now()<deadline &&
        K.getState().activeWorktreeId===activeWorktreeId &&
        K.getState().activeWorkspaceExecutionHostId===activeWorkspaceExecutionHostId
      const {o:reveal,t:inventory} = await import('./open-existing-structured-session-DUHE_Ey5.js')
      if (!valid()) return 'cancelled'
      const target = local ? {kind:'local'} : {kind:'environment',environmentId:host}
      const restored = await reveal({target,sessionId:session})
      if (!valid()) return 'cancelled'
      if (restored==='gone') return 'gone'
      if (restored?.reason==='workspace-missing') return 'missing'
      if (restored?.sessionId!==session || !restored.worktreeId) return 'failed'
      worktree = restored.worktreeId
      await inventory.refresh(restored,target,{current:valid})
      if (!valid()) return 'cancelled'
      if (!findTab(K.getState())) return 'tab-missing'
    } else if (local) return 'tab-missing'
  }
  const selected = state=>state.activeWorktreeId===worktree &&
    (state.activeWorkspaceExecutionHostId ?? 'local')===executionHostId
  if (!selected(initial) || initial.activeView!=='terminal') {
    const opened = Eh(worktree,{
      executionHostId,runtimeEnvironmentId:local ? null : host,navigationIntent:'user-open',
      providesInitialSurface:!!session
    })
    if (!opened) return 'missing'
  }
  // A cold workspace receives its remote tabs asynchronously. A user who
  // moves on while that happens must never be pulled back into this tab.
  const deadline = Date.now()+16000
  while (Date.now()<deadline) {
    const state = K.getState()
    if (!current() || !selected(state)) return 'cancelled'
    if (!session) return 'opened'
    const tab = findTab(state)
    if (tab) {
      state.focusGroup(worktree,tab.groupId)
      state.activateTab(tab.id,{worktreeId:worktree})
      state.setActiveTabType('agent-session',worktree)
      const latest = K.getState()
      const active = latest.getActiveTab(worktree)
      if (!selected(latest) || active?.id!==tab.id || active.entityId!==session ||
          no(latest,active)!==executionHostId) return 'failed'
      Gi(tab.id)
      return 'opened'
    }
    await new Promise(resolve=>setTimeout(resolve,100))
  }
  return 'timeout'
}
