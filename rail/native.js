// Use the same tab ownership resolver as navigation. A paired host can
// project an identical session ID. Require a single local owner both times.
async function syncBoardReads(store, plugins, pluginKey, current) {
  function localTabs(state) {
    const owners = new Map()
    for (const tabs of Object.values(state.unifiedTabsByWorktree)) {
      for (const tab of tabs) {
        if (tab.contentType !== 'agent-session') continue
        owners.set(tab.entityId, !owners.has(tab.entityId) && __mbTabHost(state,tab)==='local')
      }
    }
    return owners
  }
  function turn(state,owners,key,agent) {
    const prefix='structured-agent-session-'
    const separator=key.lastIndexOf(':')
    if (!key.startsWith(prefix) || separator<=prefix.length || separator===key.length-1 ||
        !owners.get(key.slice(prefix.length,separator)) ||
        agent?.state !== 'done' || agent.restoredUnconfirmed ||
        agent.mainAgent && agent.mainAgent.state !== 'done') return
    const marker = state.unreadAgentCompletionPanes[key]
    if (marker && marker !== 'agent-completion') return
    const start = agent.sessionBoundary===true ? agent.stateHistory?.at(-1)?.startedAt : agent.stateStartedAt
    if (!Number.isSafeInteger(start) || start<=0) return
    const manual = state.manuallyUnreadTurnsByPaneKey[key]===start
    const unread = !!marker || manual
    if (unread || state.acknowledgedAgentsByPaneKey[key]>=start)
      return [key,agent.updatedAt,start,unread,manual]
  }
  const snapshot = store.getState()
  const owners = localTabs(snapshot)
  const turns = []
  for (const [key,agent] of snapshot.agentStatusByPaneKey.entries()) {
    const item = turn(snapshot,owners,key,agent)
    if (item) turns.push(item)
  }
  const reply = await plugins.invokeCommand({
    pluginKey, commandId:'syncRead', args:{turns,generation,panelRouting:true}
  })
  if (reply?.token && current()) void navigateBoardTask(plugins,pluginKey,reply.token,current)
  const result = reply?.acknowledge ?? reply
  if (!current() || !Array.isArray(result) || !result.length) return
  const wanted = new Set(result)
  const latest = store.getState()
  const active = localTabs(latest)
  const keys = []
  for (const item of turns) {
    const key = item[0]
    if (!item[3] || !wanted.has(key)) continue
    const now = turn(latest,active,key,latest.agentStatusByPaneKey.get(key))
    if (now && item.every((value,i)=>now[i]===value) &&
        latest.manuallyUnreadTurnsByPaneKey[key]===snapshot.manuallyUnreadTurnsByPaneKey[key] &&
        latest.agentStatusByPaneKey.get(key).stateStartedAt===snapshot.agentStatusByPaneKey.get(key)?.stateStartedAt)
      keys.push(key)
  }
  if (keys.length) latest.acknowledgeAgents(keys, undefined, 'explicit')
}
