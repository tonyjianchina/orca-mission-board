// The provider is parsed as data. Only a digest-matched, normalized slice
// runs, with synthetic state in a separate, time-limited Node process.
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const vm=require('node:vm')
const {nativeSlices}=require('./vendor/analyzer.cjs')

function reducers(source,storeExport) {
  const code=nativeSlices(source,storeExport)
  return vm.runInNewContext(code,{},{
    timeout:250,contextCodeGeneration:{strings:false,wasm:false}
  })
}

async function exercise({marks,reads},sync,pluginKey) {
  const {readBridge,completionState}=await import('../read-state.mjs')
  const {build}=await import('../model.mjs')
  const bridge=readBridge()
  const key=id=>'structured-agent-session-'+id+':pane'
  const ids=['first','second','wait','parent','restored','other','remote','ambiguous']
  const tabs=ids.map(entityId=>({entityId,contentType:'agent-session',
    executionHostId:entityId==='remote'?'runtime:peer':'local'}))
  tabs.push({...tabs.at(-1),executionHostId:'runtime:peer'})
  const agents=new Map(ids.map(id=>[key(id),{state:'done',updatedAt:101,stateStartedAt:100}]))
  const agent=id=>agents.get(key(id))
  const rows=ids.map(id=>({id,lane:'done',at:101,native:{key:key(id),at:101}}))
  const [first,second]=rows
  const board={rows,at:101}
  let state=completionState(board,{since:1})
  let store
  const set=fn=>{store={...store,...fn(store)}}
  const getState=()=>store
  store={...marks(set,getState),...reads(set,getState),agentStatusByPaneKey:agents,
    unreadMarkersReadElsewhere:{},unifiedTabsByWorktree:{same:tabs}}
  const raise=id=>store.markAgentAttentionUnread({
    workspaceId:'same',subjectKey:key(id),reason:id==='other'?'terminal-bell':'agent-completion'
  })
  ids.forEach(raise)
  agent('wait').state='waiting'
  agent('parent').mainAgent={state:'running'}
  agent('restored').restoredUnconfirmed=true
  const status={active:true,bridgeGen:'test',capabilities:{readSync:true}}
  let now=101
  function update(changes) {
    state=completionState(board,state,changes)
    for(const row of rows) row.roundId=state.rounds[row.id].id
  }
  const mark=row=>{
    update([{row,read:true}])
    bridge.request([row],now)
  }
  const poll=(during=()=>{})=>sync({getState},{invokeCommand:async request=>{
    assert.equal(request.pluginKey,pluginKey)
    assert.equal(request.commandId,'syncRead')
    assert.equal(request.args.generation,status.bridgeGen)
    for(const [pane] of request.args.turns)
      assert([key('first'),key('second')].includes(pane),'nonlocal or ineligible pane')
    const {changes,acknowledge}=bridge.sync(board,state,request.args,status,now)
    update(changes)
    during()
    return {acknowledge}
  }},pluginKey,()=>true)
  const bell=id=>store.unreadAgentCompletionPanes[key(id)]
  await poll()
  assert(state.inbox.first && state.inbox.second)
  store.acknowledgeAgents([key('first')])
  await poll()
  assert.equal(state.seen.first,101)
  assert(state.inbox.second && bell('second'))
  mark(second)
  await poll()
  assert(!bell('second'))
  assert(store.acknowledgedAgentsByPaneKey[key('second')]>=100)
  await poll()
  assert.equal(state.seen.second,101)
  for(const id of ids.slice(2)) assert(bell(id))

  // A session boundary can advance the status timestamp without a new turn.
  Object.assign(agent('second'),{sessionBoundary:true,stateStartedAt:111,stateHistory:[{startedAt:100}]})
  store.unacknowledgeAgents([key('second')])
  await poll()
  assert(state.inbox.second)
  mark(second)
  await poll()
  assert(!store.manuallyUnreadTurnsByPaneKey[key('second')])
  const previous=first.roundId
  first.at=first.native.at=202
  Object.assign(agent('first'),{updatedAt:202,stateStartedAt:201})
  raise('first')
  await poll()
  assert(state.inbox.first && first.roundId!==previous)
  mark(first)
  await poll(()=>store.unacknowledgeAgents([key('first')]))
  assert(bell('first'))
  await poll()
  mark(first)
  await poll(()=>{agent('first').stateStartedAt++})
  assert(bell('first'))
  await poll()
  mark(first)
  await poll(()=>{tabs[0].executionHostId='runtime:peer'})
  assert(bell('first'))
  tabs[0].executionHostId='local'
  await poll()
  mark(first)
  now+=30001
  await poll()
  assert(bell('first'))
  mark(first)
  board.at=now-90001
  await poll()
  assert(bell('first'))
  const remote=build({data:[{host:{id:'peer'},agents:[{kind:'chat',orcaSessionId:'remote',
    paneKey:key('remote'),worktreeId:'same',state:'done',updatedAt:101,title:'remote'}],
    items:[],spaces:[],bots:[],workers:[],projects:[],trees:[]}],problems:[]},101)
  assert.equal(remote.rows.length,1)
  assert(!remote.rows[0].native)
}

async function replay(slices,candidate) {
  const template=fs.readFileSync(path.join(__dirname,'vendor/read.js'),'utf8')
  const start=template.lastIndexOf('async function syncBoardReads(')
  assert(start>0)
  const body=template.slice(start).trim()
  if(candidate) assert(candidate.includes(body),'read bridge missing')
  const sync=vm.runInNewContext(body+'\nsyncBoardReads',{
    generation:'test',__mbTabHost:(_,tab)=>tab.executionHostId
  },{timeout:250})
  const routeStart=template.indexOf('async function route(')
  const routeEnd=template.indexOf('async function navigateBoardTask(')
  assert(routeStart>=0 && routeEnd>routeStart)
  const routing=template.slice(routeStart,routeEnd)
  if(candidate) assert(candidate.includes(routing),'read polling missing')
  const watch=vm.runInNewContext(routing+'\nwatchBoardReads',{
    generation:'test',__mbFocusInput:null,syncBoardReads:sync,setInterval:()=>0,clearInterval:()=>{}
  },{timeout:250})
  for(const key of ['local.mission-board','tonyjianchina.mission-board']) {
    let enabled=false,calls=0
    const plugins={
      readPanelEntry:async()=>({sessionToken:'mock'}),
      panelAction:async()=>({ok:true,value:{output:{readSync:enabled}}}),
      invokeCommand:async()=>{calls++}
    }
    const state={unifiedTabsByWorktree:{},agentStatusByPaneKey:new Map()}
    const watcher=watch({getState:()=>state},plugins,key)
    await watcher.poll()
    assert.equal(calls,0)
    enabled=true
    await watcher.poll()
    watcher.stop()
    assert.equal(calls,1)
    await exercise(slices,sync,key)
  }
}
module.exports={reducers,replay}
if(require.main===module) {
  const [, ,file,storeExport,candidate]=process.argv
  let slices
  try { slices=reducers(fs.readFileSync(file,'utf8'),storeExport) }
  catch { console.log('contract_mismatch') }
  if(slices) replay(slices,fs.readFileSync(candidate,'utf8')).then(()=>console.log('pass'))
    .catch(()=>console.log('replay_failed'))
}
