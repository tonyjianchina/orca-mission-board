import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {bridgeWindows,bridgeStatus,parseRail,railController} from './lifecycle.mjs'
import {pairedNavigation} from '../navigation-tickets.mjs'
import {navigate,resolveNavigationTarget} from '../actions.mjs'
const gen='0123456789ab'
function windows(stale=[]) {
  let time=0
  const events=[]
  const status={active:true,bridgeGen:gen,installEventId:'id',staleAtCommit:stale,
    capabilities:{navigationBridge:true}}
  const api=bridgeWindows(()=>status,async (...entry)=>{
    await new Promise(resolve=>setImmediate(resolve))
    events.push(entry)
    return true
  },()=>time)
  return {...api,status,events,advance:ms=>time+=ms}
}
test('unknown window never asks for reload, heartbeat TTL is per window and generation',async()=>{
  const w=windows()
  await w.update('A')
  w.advance(7000)
  assert.equal((await w.update('A')).notice,false)
  assert.deepEqual(w.events,[])
  await w.update('A',gen)
  assert(w.usable('A'))
  assert(!w.usable('B'))
  assert(!w.usable('A','ffffffffffff'))
  w.advance(5000)
  await w.update('A',gen)
  w.advance(14999)
  assert(w.usable('A'))
  w.advance(1)
  assert(!w.usable('A'))
  assert.deepEqual(w.events,[['confirm','id']])
})
test('two stale panels serialize durable consumption before a single delivery',async()=>{
  const w=windows(['A','B'])
  await Promise.all(['A','B'].map(id=>w.update(id)))
  w.advance(5999)
  assert.equal((await w.update('A')).notice,false)
  w.advance(1)
  const results=await Promise.all(['A','B'].map(id=>w.update(id)))
  assert.equal(results.filter(r=>r.notice).length,1)
  assert.deepEqual(w.events,[['consume','id']])
  await w.update('C',gen)
  assert(w.status.firstLaunchConfirmed)
  assert.equal((await w.update('B')).notice,false)
  w.status.active=false
  assert(!w.usable('C'))
})
test('old generation is evidence and cannot claim the new ticket',async()=>{
  const w=windows()
  await w.update('A','aaaaaaaaaaaa')
  w.advance(6000)
  assert(!w.usable('A'))
  assert((await w.update('A')).notice)
})
test('ASCII IPC and minimum permissions',()=>{
  const m=JSON.parse(readFileSync(new URL('../orca-plugin.json',import.meta.url)))
  assert.deepEqual(m.capabilities.map(c=>c.kind),['workspace:read','workspace:write','storage:own'])
  const signal=bridgeStatus({needs:99999999999,unread:1},{active:true,bridgeGen:gen},98765)
  assert.match(signal.text,/^[\x20-\x7e]{1,64}$/)
  assert(signal.tooltip.length<=256 && !signal.visible)
})
test('negative JSON still carries diagnostics, retry never grants',async()=>{
  assert.equal(parseRail('{"state":"needs-diagnostic","error":true}').state,'needs-diagnostic')
  const calls=[]
  const c=railController(async name=>{calls.push(name);return {state:'needs-diagnostic'}})
  await c.change({action:'retry'})
  assert.deepEqual(calls,['audit','audit'])
})
test('typed fallback and truthful paired CLI',async()=>{
  const task={host:'peer',jump:{kind:'session',session:'s'},children:[{jump:{kind:'remote',id:'tree'}}]}
  assert.equal(resolveNavigationTarget(task,null,false),null)
  assert.equal(resolveNavigationTarget(task,0,false).kind,'worktree')
  assert.equal(await navigate(null,task,0,async()=>{}),'已向配对主机请求打开工作区')
})
test('all terminal responses include a bilingual message and unknown errors fail',async()=>{
  const locale=readFileSync(new URL('../panel/locale.js',import.meta.url),'utf8')
  let claim,finish
  const panel={id:'a',surface:'editor'}
  const navigation=pairedNavigation({panels:{handle:(_,f)=>claim=f},commands:{register:(_,f)=>finish=f},host:{call:async()=>{}}})
  for(const result of ['opened','opened-local','overridden','cancelled','gone','missing','unsupported','unreachable',
    'ambiguous','tab-missing','timeout','unclaimed','unavailable','failed','wrong']) {
    const {ticket:token}=navigation.open('peer',{session:'S'},panel)
    claim({token},{panel})
    finish({token,result})
    let message
    try {message=await navigation.result(token);assert(result.startsWith('opened'))}
    catch(e){assert(!result.startsWith('opened'));message=e.message}
    assert(locale.includes('"'+message+'":'),message)
  }
})
test('324 read adapter preserves manual read checks and exact turn evidence',async()=>{
  const {runInNewContext}=await import('node:vm')
  const sync=runInNewContext(readFileSync(new URL('./native.js',import.meta.url),'utf8')+'\nsyncBoardReads',{generation:gen})
  const key='structured-agent-session-x',acks=[]
  const agent={state:'done',stateStartedAt:10,updatedAt:11}
  const state={agentStatusByPaneKey:new Map([[key,agent]]),unreadAgentCompletionPanes:{[key]:'agent-completion'},
    manuallyUnreadTurnsByPaneKey:{},acknowledgedAgentsByPaneKey:{},acknowledgeAgents:keys=>acks.push(...keys)}
  for(const stale of [false,true]) await sync({getState:()=>state},{invokeCommand:async({args})=>{
    assert.equal(args.generation,gen)
    assert.equal(args.turns[0][0],key)
    if(stale) agent.updatedAt++
    return [key]
  }},'publisher.mission-board',()=>true)
  assert.deepEqual(acks,[key])
})
