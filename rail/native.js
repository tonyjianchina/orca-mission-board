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
    pluginKey, commandId:'syncRead', args:{turns,focused:document.hasFocus()}
  })
  if (reply?.token && current() && document.hasFocus()) {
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
  const exchange = args=>plugins.invokeCommand({pluginKey,commandId:'navigatePaired',args})
  try {
    const target = await exchange({token})
    if (!target) return
    let result = 'failed'
    try {
      result = await selectBoardTask(target,()=>current() && document.hasFocus())
    } finally {
      await exchange({token,result})
    }
  } catch {
    // The worker may have been replaced while the workspace was loading.
  }
}

async function selectBoardTask({host,worktree,session},current) {
  if (!current()) return 'cancelled'
  const local = host==='local'
  const executionHostId = local ? 'local' : 'runtime:'+encodeURIComponent(host)
  const findTab = state=>state.unifiedTabsByWorktree[worktree]?.find(item=>
    item.worktreeId===worktree && item.contentType==='agent-session' &&
    item.entityId===session && no(state,item)===executionHostId)
  if (local && session && !findTab(K.getState())) return 'missing'
  const opened = Eh(worktree,{
    executionHostId,runtimeEnvironmentId:local ? null : host,navigationIntent:'user-open',
    providesInitialSurface:!!session
  })
  if (!opened) return 'missing'
  const selected = state=>state.activeWorktreeId===worktree &&
    (state.activeWorkspaceExecutionHostId ?? 'local')===executionHostId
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
