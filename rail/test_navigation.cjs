// Exercise the bridge as built, with the real command routing and a simulated
// tab inventory. Never open a user's workspace during fixture tests.
const vm = require('node:vm')
const assert = require('node:assert/strict')
module.exports = async function testNavigation(pluginKey,bridgeSource) {
  const is326 = bridgeSource.includes('pollBoardNavigation(')
  const {navigate,pairedNavigation} = await import('../actions.mjs')
  const worktree = 'repo::/project'
  const host = 'peer'
  const wanted = {id:'tab-2',groupId:'split',worktreeId:worktree,entityId:'second',
    executionHostId:'runtime:peer',contentType:'agent-session'}
  const sibling = {...wanted,id:'tab-1',entityId:'first'}
  const tabs = [{...wanted,id:'local',executionHostId:'local'},sibling]
  const state = {
    unifiedTabsByWorktree:{[worktree]:tabs},
    focusGroup(id,group){assert.equal(id,worktree);assert.equal(group,wanted.groupId)},
    activateTab(id){this.active = tabs.find(tab=>tab.id===id)},
    setActiveTabType(type){assert.equal(type,'agent-session')},
    getActiveTab(){return this.active}
  }
  const focused = []
  const bindings = {
    document:{hasFocus:()=>false,visibilityState:'visible'},K:{getState:()=>state},no:(_,tab)=>tab.executionHostId,
    Gi:id=>focused.push(id),setTimeout,
    Eh(id,options) {
      if (options.executionHostId==='local') assert.equal(options.runtimeEnvironmentId,null)
      else {
        assert.equal(options.runtimeEnvironmentId,host)
        assert.equal(options.executionHostId,wanted.executionHostId)
      }
      state.activeWorktreeId = id
      state.activeWorkspaceExecutionHostId = options.executionHostId
      return {primaryTabId:null}
    }
  }
  const chunk = is326 ? 'BxSLruL7' : 'DUHE_Ey5'
  const reveal = "import('./open-existing-structured-session-"+chunk+".js')"
  assert.ok(bridgeSource.includes(reveal))
  let lostAfterSwitch = false
  const context = is326 ? {H:bindings.K,Vm:bindings.Eh,kie:bindings.no,
    document:bindings.document,
    setTimeout:(fn,ms)=>setTimeout(fn,ms===900 ? 20 : ms),
    S1({worktreeId,tabId,sessionId,target}) {
      const expected = target.kind==='local' ? 'local' : 'runtime:'+target.environmentId
      const tab = tabs.find(t=>t.id===tabId && t.entityId===sessionId && t.executionHostId===expected)
      if (!tab) return false
      state.focusGroup(worktreeId,tab.groupId)
      state.activateTab(tabId)
      bindings.Gi(tabId)
      if (lostAfterSwitch) setTimeout(()=>{state.active=sibling},0)
      return true
    }} : bindings
  const heartbeat = is326 ? 'pollBoardNavigation' : 'syncBoardReads'
  const [receive,poll] = vm.runInNewContext(bridgeSource.replace(reveal,'restoreModule')+
    '\n;[navigateBoardTask,'+heartbeat+']',context)
  let exchange,claim
  const panel = {id:'caller',surface:'editor'}
  let notify = true
  const plugins = {
    readCustomEditorEntry:async()=>({sessionToken:'caller'}),
    readPanelEntry:async()=>({sessionToken:'caller'}),
    panelAction:async({sessionToken,action,params})=>{
      assert.equal(action,'plugin.request')
      assert.equal(params.name,'claimNavigation')
      const output = claim(params.input,{panel:{...panel,id:sessionToken}})
      return {ok:true,value:{output}}
    },
    invokeCommand:({commandId,args})=>commandId==='syncRead'
      ? {acknowledge:[],token:navigation.pulse()}
      : exchange(args)
  }
  const orca = {
    panels:{handle:(_,handler)=>{claim=handler}},
    commands:{register:(_,handler)=>{exchange=handler}},
    host:{call:async (name,input)=>{
      assert.equal(name,'statusBar.update')
      const other = {...plugins,readCustomEditorEntry:async()=>({sessionToken:'other'})}
      if (notify) {
        await receive(other,pluginKey,input.text,()=>true)
        assert.equal(navigation.pulse(),input.text)
        await receive(plugins,pluginKey,input.text,()=>true)
      }
    }}
  }
  const navigation = pairedNavigation(orca)
  const task = {host,jump:{kind:'session',id:worktree,session:'second'}}
  const jump = async ()=>{
    const {ticket} = await navigate(orca,task,null,assert.fail,(host,dest)=>navigation.open(host,dest,panel))
    for (let i=0;i<100;i++) {
      const result = await navigation.result(ticket)
      if (!result.ticket) return result
      await new Promise(resolve=>setTimeout(resolve,10))
    }
    assert.fail('no navigation response')
  }
  const cold = jump()
  setTimeout(()=>tabs.push(wanted),20)
  assert.match(await cold,/原会话/)
  assert.equal(state.active,wanted)
  state.active = sibling
  await jump()
  assert.equal(state.active,wanted)
  tabs.pop()
  const cancelled = jump()
  setTimeout(()=>{state.activeWorktreeId='elsewhere'},20)
  await assert.rejects(cancelled,/停止跳转/)
  assert.deepEqual(focused,['tab-2','tab-2'])
  task.host = 'local'
  panel.surface = 'panel'
  notify = false
  state.agentStatusByPaneKey = new Map()
  const local = jump()
  await poll(bindings.K,plugins,pluginKey,()=>true)
  assert.match(await local,/原会话/)
  assert.equal(state.active.id,'local')
  notify = true
  panel.surface = 'editor'
  task.host = host
  task.jump = {kind:'chat',bot:'bot',session:'second',id:'folder:host-key'}
  tabs.push(wanted)
  await jump()
  assert.equal(state.active,wanted)
  const calls = []
  context.restoreModule = {
    o:async ({sessionId,target})=>{
      calls.push([sessionId,target.environmentId ?? target.kind])
      if (sessionId==='gone') return 'gone'
      if (sessionId==='moved') state.activeWorktreeId='elsewhere'
      return {sessionId:sessionId==='wrong'?'other':sessionId,worktreeId:worktree}
    },
    t:{refresh:async ({sessionId},target)=>{
      tabs.push({...wanted,id:target.kind+'-'+sessionId,entityId:sessionId,
        executionHostId:target.kind==='local'?'local':'runtime:'+target.environmentId})
    }}
  }
  for (const owner of ['local',host]) {
    task.host = owner
    task.jump = {kind:'session',session:'archived'}
    assert.match(await jump(),/原会话/)
    assert.equal(state.active.entityId,'archived')
    assert.equal(state.active.executionHostId,owner==='local'?'local':'runtime:'+host)
    await jump()
  }
  assert.deepEqual(calls,[['archived','local'],['archived',host]])
  if (is326) {
    // A late paired snapshot changing the active tab must not report success.
    lostAfterSwitch = true
    await assert.rejects(jump(),/未能选中/)
    lostAfterSwitch = false
    assert.match(await jump(),/原会话/)
  }
  task.jump.session='wrong'
  await assert.rejects(jump(),/未能选中/)
  task.jump.session='gone'
  await assert.rejects(jump(),/无法恢复/)
  task.jump.session='moved'
  await assert.rejects(jump(),/停止跳转/)
  assert.equal(state.activeWorktreeId,'elsewhere')
  assert.equal(state.active.entityId,'archived')
  console.log('Paired navigation: delayed tab, sibling, wrong host and cancellation passed')
}
