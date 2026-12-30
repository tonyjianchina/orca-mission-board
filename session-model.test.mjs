import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {setImmediate as tick} from 'node:timers/promises'
import {conversationLock,replyHandler,sessionTarget} from './actions.mjs'
import {modelBridge} from './model-bridge.mjs'
import {envelope,sessionModels} from './session-model.mjs'
import {registerBridgeHello} from './worker.mjs'

const generation='abcdef123456',panel={id:'A',surface:'editor'}
const task={id:'card',session:'root',host:'peer',source:'bot',jump:{bot:'b'},canReply:true,at:1}
const input={id:task.id,version:null,revision:null,at:task.at,confirm:true}
const place={kind:'chat',agent:'codex',updatedAt:1,orcaSessionId:'root',worktreeId:'folder:1',
  paneKey:'structured-agent-session-after-clear:hash'}
const target=sessionTarget(task,place)
const currentModels=[{id:'a',label:'Model A',isDefault:true,efforts:[{value:'low',label:'Low'}]},
  {id:'b',label:'Model B',efforts:[{value:'high',label:'High'}]}]
const otherModels=[{id:'c',label:'Model C',efforts:[{value:'max',label:'Max'}]}]
const source=readFileSync(new URL('./rail/vendor/bridge.js',import.meta.url),'utf8')
const compiled=globals=>runInNewContext(source+'\nrunModelJob',{setTimeout,...globals})

test('native canonical envelope vectors use the current session and a real fence',()=>{
  const cases=[
    ['setOption',{key:'model',value:'["dsh","宁"]'},'cc8d10f204803be03eaa9c062ac085d4e24c73236effc2de52d7642cc4b03f1d'],
    ['setTargetSelection',{targetSelection:{options:{model:'gpt',effort:'low',fastMode:undefined},agent:'codex'}},
      '18957165c52f36d603d529bd590a9f27fda244c499cb2957e014cd01d16e8878'],
    ['setTargetSelection',{targetSelection:null},'ded90c8cd30253e082064b34ea3aed48e251c97bd3216cc5ed22f5755939d56d']
  ]
  for (const [action,fields,expected] of cases) {
    const e=envelope('after-clear',action,fields,7)
    assert.equal(e.payloadFingerprint,expected)
    assert.equal(e.expectedRuntimeFence,7)
    assert.match(e.clientOperationId,/^\d{13}-[a-f0-9]{32}$/)
    for (const fence of [null,undefined,-1,2.5]) assert.throws(()=>envelope('id',action,fields,fence))
  }
})

function harness(config={}) {
  const handlers={},calls=[],commands=[],opened=[]
  const live={sessionId:'after-clear',agent:'codex',model:'a',effort:'low',latestPrompt:'must not escape'}
  const runtime=compiled({
    __mbPane:key=>key===place.paneKey?live.sessionId:null,
    __mbFeed:()=>({activate:()=>()=>{},getSessionObservation:()=>config.observation||'live',
      getSnapshot:()=>new Map([[live.sessionId,live]])}),
    __mbRpc:async (host,method,params)=>{
      calls.push(structuredClone({host,method,params}))
      if (method==='agentSession.options') return {current:{model:live.model,effort:live.effort,serviceTier:live.serviceTier,fastMode:live.fastMode},models:config.minimal?[{id:live.model}]:config.models||currentModels}
      if (method==='agentSession.history') return {ok:true,page:{fence:config.noFence?undefined:8,items:['private']}}
      if (method==='agentSession.modelCatalog') return params.agent==='codex'?{models:currentModels}:{}
      if (config.mutate) return config.mutate(live,params)
      if (method==='agentSession.setOption') live[params.key]=params.value
      else if (method==='agentSession.setTargetSelection') {
        const target=params.targetSelection
        live.stagedTargetSelection=target && {...target,modelLabel:'Host label'}
      }
      else throw Error('unexpected RPC')
      return {ok:true}
    }
  })
  const rail={status:async()=>({active:true,bridgeGen:generation,capabilities:{nativePicker:true}}),
    windows:{usable:(_,gen)=>!gen || gen===generation,canNavigate:(_,gen)=>gen===generation,update:async()=>({ready:true})}}
  const orca={panels:{handle:(k,fn)=>handlers[k]=fn}}
  async function drain() {
    const ctx={panel}
    const reply=await handlers.bridgeHello({generation},ctx)
    for (const job of reply.models || []) {
      const output=await runtime(job,()=>true,async request=>{
        opened.push(request)
        return {pick:config.pick??null}
      })
      handlers.completeModel({token:job.token,generation,...output},ctx)
    }
  }
  const bridge=modelBridge(orca,rail,config.silent?async()=>{}:drain,config.timeout)
  registerBridgeHello(orca,rail,{pulse:()=>null},()=>null,bridge)
  const run=async (host,args,timeout)=>{
    commands.push({host,args,timeout})
    if (args[1]==='show') return {kind:'chat',orcaSessionId:'root',places:config.places || [place]}
    if (args[1]==='chats') return {chats:config.chats || [{id:'root',home:false}]}
    if (args[1]==='installed') return {agents:[{id:'codex'},{id:'other',name:'Other'},{id:'terminal'}]}
    if (args[1]==='models') return [{agent:'codex',models:currentModels},{agent:'other',models:otherModels,
      ...config.targetListing}]
    if (args[1]==='send') return config.send?.() || {status:'accepted',receipt:{orcaSessionId:'root',
      chat:{sessionId:live.sessionId},requestId:'receipt',delivery:'admitted_queued'}}
    throw Error('unexpected CLI')
  }
  const lock=conversationLock(),models=sessionModels(bridge,lock,run)
  const reply=replyHandler(run,new Map(),lock,models.verify)
  const state=()=>models.state(task,input,panel)
  const apply=(value,change)=>models.apply(task,{...input,modelRevision:value.modelRevision,...change},panel)
  const pick=(state,extra={})=>models.pick(task,{...input,modelRevision:state.modelRevision,...extra},panel)
  return {bridge,handlers,runtime,models,reply,live,calls,commands,state,apply,lock,pick,opened}
}

test('actual minified bridge, paired /clear, both options, and CLI admission stay on the same chat',async()=>{
  const h=harness()
  const before=await h.state()
  assert.equal(before.agent,'codex')
  assert.equal(before.model,'a')
  assert.equal(before.effort,'low')
  assert.doesNotMatch(JSON.stringify(before),/private|must not escape/)
  const result=await h.apply(before,{agent:'codex',model:'b',effort:'high',sessionId:'wrong',host:'wrong'})
  assert.equal(result.model,'b')
  assert.equal(result.effort,'high')
  const writes=h.calls.filter(c=>c.method==='agentSession.setOption')
  assert.deepEqual(writes.map(w=>w.params.key),['model','effort'])
  for (const {host,params} of h.calls) {
    assert.deepEqual(host,{kind:'environment',environmentId:'peer'})
    assert.equal(params.sessionId || params.envelope.sessionId,'after-clear')
    if (params.envelope) assert.equal(params.envelope.expectedRuntimeFence,8)
  }
  assert.equal(await h.reply(task,{...input,text:'draft',modelRevision:result.modelRevision},panel),'原会话已接收，正在排队')
  assert.deepEqual(h.commands.at(-1).args,['agent','send','orca_session_id:root','draft'])
})

test('cross-agent staging, owner Home confirmation, chat-only catalog and explicit cancellation',async()=>{
  const change={agent:'other',model:'c',effort:'max'}
  const h=harness({chats:[{id:'root',home:true,homeOf:'owner'}],pick:change})
  const before=await h.state()
  assert.deepEqual(await h.pick(before),{...change,home:true})
  assert.equal(h.commands.some(c=>c.args[1]==='models'),false)
  await assert.rejects(h.apply(before,change),/确认更改 Bot/)
  assert.equal(h.live.stagedTargetSelection,undefined)
  const acknowledged=await h.apply(before,{...change,confirmHome:true})
  // Orca 1.4.326's request schema is strict. modelLabel is host output only.
  const write=h.calls.find(c=>c.method==='agentSession.setTargetSelection')
  assert.deepEqual(write.params.targetSelection,{agent:'other',options:{model:'c',effort:'max'}})
  assert.equal(acknowledged.agent,'codex')
  assert.equal(acknowledged.staged.agent,'other')
  assert.equal(acknowledged.staged.model,'c')
  assert.equal(acknowledged.staged.label,'Host label')
  const cancelled=await h.apply(acknowledged,{cancel:true})
  assert.equal(cancelled.staged,null)
  assert.equal(h.live.stagedTargetSelection,null)
  const checks=h.commands.filter(c=>c.args[1]==='models')
  assert.equal(checks.length,2)
  assert.ok(checks.every(c=>c.timeout>20000))
  for (const c of checks) assert.deepEqual(c.args,['agent','models','--worktree','id:folder:1'])
  assert.ok(!h.calls.some(c=>c.method==='agentSession.modelCatalog'))
  assert.equal(h.commands.filter(c=>c.args[1]==='send').length,0)
})

test('when options has no effort levels the native catalog enables an effort-only write',async()=>{
  const h=harness({minimal:true})
  h.live.model='b'
  const state=await h.state()
  assert.equal('models' in state,false)
  const result=await h.apply(state,{agent:'codex',model:'b',effort:'high'})
  assert.equal(result.effort,'high')
  assert.deepEqual(h.calls.filter(c=>c.method.includes('.set')).map(c=>c.params.key),['effort'])
})

test('the native picker uses the verified host, worktree, live session and staged draft',async()=>{
  const h=harness()
  h.live.serviceTier='priority'
  const before=await h.state()
  const anchor={right:110,top:37,bottom:65,width:320}
  assert.equal(await h.pick(before,{host:'local',worktreeId:'other',anchor}),null)
  const [request]=h.opened
  assert.equal(request.host,'peer')
  assert.equal(request.worktreeId,'folder:1')
  assert.equal(request.sessionId,'after-clear')
  assert.deepEqual(request.anchor,anchor)
  assert.deepEqual(request.value,{agent:'codex',surface:'chat',choices:{model:'a',options:{effort:'low',serviceTier:'priority'}}})
  assert.equal(h.commands.some(c=>c.args[1]==='models'||c.args[1]==='installed'),false)
  h.live.stagedTargetSelection={agent:'other',options:{model:'c',effort:'max',permissions:'must not escape'}}
  await assert.rejects(h.pick(before),/已变化/)
  assert.equal(h.opened.length,1)
  await h.pick(await h.state())
  assert.equal(h.opened[1].agent,'codex')
  assert.deepEqual(h.opened[1].value,{agent:'other',surface:'chat',choices:{model:'c',options:{effort:'max'}}})
  assert.ok(!h.calls.some(c=>c.method.includes('.set')))
})

test('Fast uses the native tier or boolean and never authorizes an unsupported option',async()=>{
  const models=[{...currentModels[0],serviceTiers:[{value:'priority'}],supportsFastMode:true},
    {...currentModels[1],supportsFastMode:true}]
  const h=harness({models,pick:{agent:'codex',model:'a',serviceTier:'priority',permissionMode:'full-access',arguments:'ignore'}})
  h.live.serviceTier='default'
  const before=await h.state()
  const choice=await h.pick(before)
  assert.deepEqual(choice,{agent:'codex',model:'a',serviceTier:'priority',home:false})
  const fast=await h.apply(before,choice)
  assert.equal(fast.serviceTier,'priority')
  assert.notEqual(fast.modelRevision,before.modelRevision)
  assert.equal(await h.pick(fast),null)
  await assert.rejects(h.apply(before,choice),/已变化/)
  for (const patch of [{fastMode:'true'},{serviceTier:'invalid'},{fastMode:'false',serviceTier:'default'}])
    await assert.rejects(h.apply(fast,{agent:'codex',model:'a',...patch}),/已变化/)
  await h.apply(fast,{agent:'codex',model:'a',serviceTier:'default'})
  delete h.live.serviceTier
  h.live.model='b'
  h.live.fastMode=true
  const off=await h.apply(await h.state(),{agent:'codex',model:'b',fastMode:'false'})
  assert.equal(off.fastMode,'false')
  const writes=h.calls.filter(c=>c.method==='agentSession.setOption')
  assert.deepEqual(writes.map(w=>[w.params.key,w.params.value]),[['serviceTier','priority'],['serviceTier','default'],['fastMode',false]])
})

test('a stale cross-agent catalog cannot authorize a missing or unavailable model',async()=>{
  for (const targetListing of [{models:[]},{origin:'unknown'},{unavailable:{reason:'notSignedIn'}},
    {error:{code:'model_catalog_unavailable'}}]) {
    const config={pick:{agent:'other',model:'c'}}
    const h=harness(config)
    const state=await h.state()
    assert.equal((await h.pick(state)).agent,'other')
    config.targetListing=targetListing
    const expected=targetListing.models?/已变化/:/^目标 Agent 的模型目录不可用，未切换。请检查账号或连接后重试。$/
    await assert.rejects(h.apply(state,{agent:'other',model:'c'}),{message:expected})
    assert.ok(!h.calls.some(c=>c.method.includes('.set')))
  }
})

test('unverifiable Bot ownership, stale state, unknown model or effort and missing fence cannot write',async()=>{
  for (const chats of [[],[{id:'root',home:true}],[{id:'old',home:false}],[{id:'root',closed:true,home:false}]]) {
    const h=harness({chats})
    await assert.rejects(h.apply(await h.state(),{agent:'other',model:'c',confirmHome:true}),/无法确认/)
    assert.equal(h.live.stagedTargetSelection,undefined)
  }
  for (const places of [[],[place,place],[{...place,paneKey:'other'}],[{...place,orcaSessionId:'other'}]]) {
    const h=harness({places})
    assert.equal(await h.state().catch(()=>null),null)
    assert.equal(h.calls.length,0)
  }
  const h=harness({noFence:true})
  const state=await h.state()
  for (const change of [{model:'b'},{model:'b',effort:'no'},{model:'invented'}])
    await assert.rejects(h.apply(state,{agent:'codex',...change}),/已变化/)
  h.live.model='b'
  await assert.rejects(h.apply(state,{agent:'codex',model:'a'}),/已变化/)
  assert.equal(h.calls.filter(c=>c.method.includes('.set')).length,0)
})

test('multiple queued jobs survive a dropped wake-up, with one-shot panel and generation ownership',async()=>{
  const {bridge,handlers}=harness({silent:true,timeout:1500})
  const reads=Promise.all([bridge.call(panel,target,{action:'read'}),bridge.call(panel,target,{action:'read'})])
  await tick()
  const wrong={id:'other'}
  assert.deepEqual(bridge.claim(wrong,generation),[])
  assert.deepEqual(bridge.claim(panel,'old'),[])
  const {models:jobs}=await handlers.bridgeHello({generation},{panel})
  assert.equal(jobs.length,2)
  assert.deepEqual(bridge.claim(panel,generation),[])
  for (const job of jobs.reverse()) {
    const done=(id,gen)=>handlers.completeModel({token:job.token,agent:'codex',generation:gen},{panel:id})
    assert.equal(done(wrong,generation),false)
    assert.equal(done(panel,'old'),false)
    assert.equal(done(panel,generation),true)
    assert.equal(done(panel,generation),false)
  }
  assert.equal((await reads).length,2)
  for (const request of [{action:'send'},{action:'setOption',params:{key:'permissionMode',envelope:{sessionId:'after-clear'}}},
    {action:'setTargetSelection',params:{envelope:{sessionId:'other'}}}])
    await assert.rejects(bridge.call(panel,target,request),/无法读取/)
})

test('a native pane mismatch, stale live feed, changed stamp and arbitrary actions are refused in the renderer',async()=>{
  const h=harness()
  const job={...target,action:'read',deadline:Date.now()+5000}
  const run=patch=>h.runtime({...job,...patch},()=>true)
  assert.equal((await run({paneKey:'wrong'})).error,'changed')
  const read=await run({host:'local',fenced:true})
  assert.equal(read.fence,8)
  assert.equal(h.calls[0].host.kind,'local')
  assert.deepEqual(structuredClone(read),JSON.parse(JSON.stringify(read)))
  const params={key:'permissionMode',envelope:{sessionId:'after-clear'}}
  for (const action of ['send','setOption','delete']) {
    assert.equal((await run({action,params,stamp:read.stamp})).error,'changed')
  }
  h.live.stagedTargetSelection={agent:'other'}
  assert.equal((await run({action:'setTargetSelection',params,stamp:read.stamp})).error,'changed')
  assert.equal((await h.runtime(job,()=>false)).error,'offline')
  assert.equal(h.calls.length,2)
})

test('one worker lock covers root, current id and replies across windows, with independent hosts',async()=>{
  const waiting=Promise.withResolvers()
  const entered=Promise.withResolvers()
  const h=harness({mutate:async(live,params)=>{
    entered.resolve()
    await waiting.promise
    live[params.key]=params.value
    return {ok:true}
  }})
  const before=await h.state()
  const switching=h.apply(before,{agent:'codex',model:'b'})
  await entered.promise
  await assert.rejects(h.reply(task,{...input,text:'test'},{id:'other'}),/切换模型/)
  await assert.rejects(h.lock({...task,session:'after-clear'},async()=>{}),/切换模型/)
  await assert.rejects(h.apply(before,{agent:'codex',model:'b'}),/切换模型/)
  assert.equal(await h.lock({...task,host:'elsewhere'},async()=>42),42)
  assert.deepEqual(await h.reply.receipts(task),{})
  waiting.resolve()
  const after=await switching
  await assert.rejects(h.reply(task,{...input,text:'test',modelRevision:before.modelRevision},panel),/已变化/)
  assert.match(await h.reply(task,{...input,text:'test',modelRevision:after.modelRevision},panel),/排队/)
  assert.equal(h.commands.filter(c=>c.args[1]==='send').length,1)
})

test('a refused second option leaves the first change visible and never sends a reply',async()=>{
  const h=harness({mutate:(live,params)=>{
    if (params.key==='effort') return {ok:false,refusal:{code:'unsupported'}}
    live[params.key]=params.value
    return {ok:true}
  }})
  await assert.rejects(h.apply(await h.state(),{agent:'codex',model:'b',effort:'high'}),/拒绝/)
  const actual=await h.state()
  assert.equal(actual.model,'b')
  assert.equal(actual.effort,'low')
  assert.equal(actual.unconfirmed,false)
  assert.equal(h.commands.some(c=>c.args[1]==='send'),false)
})

test('a claimed timeout cannot be retried or overtaken by a reply until the late write is observed',async()=>{
  const pending=Promise.withResolvers()
  let writes=0
  const places=[place]
  const h=harness({timeout:100,places,mutate:async(live,params)=>{
    writes++
    await pending.promise
    live[params.key]=params.value
    return {ok:true}
  }})
  const state=await h.state()
  await assert.rejects(h.apply(state,{agent:'codex',model:'b'}),/待核对/)
  assert.equal((await h.state()).unconfirmed,true)
  await assert.rejects(h.apply(state,{agent:'codex',model:'b'}),/待核对/)
  await assert.rejects(h.reply(task,{...input,text:'test'},panel),/待核对/)
  places.push(place)
  await assert.rejects(h.reply(task,{...input,text:'test'},panel),/待核对/)
  places.pop()
  assert.deepEqual(await h.reply.receipts(task),{})
  pending.resolve()
  await tick()
  const result=await h.state()
  assert.equal(result.model,'b')
  assert.equal(result.unconfirmed,false)
  assert.equal(writes,1)
  assert.match(await h.reply(task,{...input,text:'test',modelRevision:result.modelRevision},panel),/排队/)
})

test('a missing acknowledgement is reconciled from options without a second write',async()=>{
  let writes=0
  const h=harness({mutate:(live,p)=>{
    live[p.key]=p.value
    writes++
    throw Error('reply lost')
  }})
  const result=await h.apply(await h.state(),{agent:'codex',model:'b'})
  assert.equal(result.model,'b')
  assert.equal(writes,1)
})
