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
    pluginKey, commandId:'syncRead', args:{turns,generation,panelRouting:true}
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
