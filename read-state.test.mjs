import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {build, summary} from './model.mjs'
import {completionState,sameCompletion} from './read-state.mjs'
import {checkRevision,replyHandler} from './actions.mjs'
import {initial,select} from './panel/filter.js'
import {day} from './sources.mjs'

const now = 1798369000000
const empty = {seen:{},inbox:{},since:now-100}
const host = {id:'local',name:'本机'}
function agent(id, at=now) {
  return {kind:'chat',orcaSessionId:id,paneKey:'structured-agent-session-'+id+':pane',
    worktreeId:'same',workspace:'产品',title:'结果 '+id,state:'done',updatedAt:at}
}
function feed(agents=[], items=[]) {
  return {data:[{host,agents,items,spaces:[],bots:[],workers:[],projects:[],trees:[]}],problems:[]}
}

test('完成总数包含未读，筛选范围和连续阅读顺序独立',()=>{
  const board = build(feed([agent('a'),agent('b',now-1),agent('c',now-2)]),now)
  const state = completionState(board,empty)
  const first = summary(board,state.seen)
  const filter = {...initial,lane:'unread'}
  const reading = select(first,filter).unread
  const after = summary(board,{[reading[0].id]:now})
  const open = select(after,filter)
  assert.equal(open.counts.done,3)
  assert.equal(open.unread.length,2)
  assert.deepEqual(open.groups[0].rows,reading.slice(1))
  assert.equal(select(after,{...filter,query:'结果 b'}).unread.length,1)
  const done = select(after,initial).groups.find(group=>group.lane==='done')
  assert.equal(done.rows.at(-1).id,reading[0].id)
  const updated = summary(board,{[reading[0].id]:now})
  updated.rows[2].at=now+1
  updated.rows.reverse()
  const refreshed = select(updated,filter)
  assert.deepEqual(refreshed.groups[0].rows.map(r=>r.id),[reading[2].id,reading[1].id])
  assert.equal(refreshed.unread.length,2)
})

test('初次接入沿用旧记录，原生未读可恢复，跨天仅保留未读摘要',()=>{
  const board = build(feed([agent('one',now-50),agent('two',now-10)]),now)
  const [row,other] = board.rows
  const baseline = completionState(board,{seen:{[other.id]:other.at}})
  assert.deepEqual(baseline.inbox,{})
  const state = completionState(board,baseline,[{row,read:false}])
  assert.equal(state.inbox[row.id].detail,undefined)
  assert.deepEqual(JSON.parse(JSON.stringify(state)),state)
  const archived = build(feed(),now+day+1,state.inbox)
  assert.equal(archived.counts.done,1)
  assert.equal(archived.rows[0].id,row.id)
  const after = completionState(archived,state,[{row,read:true}])
  assert.equal(build(feed(),now+day+2,after.inbox).counts.done,0)
  const latest = build(feed([agent('two',now+day+500)]),now+day+501)
  assert.equal(completionState(latest,after).inbox[row.id],undefined)
})

test('升级保留同一完成结果的旧回复回执，后续新一轮即使同一时间也不沿用',async()=>{
  const source={...agent('legacy'),lastAssistantMessage:'previous result'}
  const board=build(feed([source]),now)
  const [row]=board.rows
  const {id,at}=row
  const legacyKey=createHash('sha256').update(JSON.stringify([row.host,id,['done',at]])).digest('hex')
  for (const status of ['accepted','unknown']) {
    const store=new Map([[legacyKey,{manual:status}]])
    const reply=replyHandler(()=>assert.fail('must not contact the host'),store)
    for (const old of [{seen:{[id]:at}},{inbox:{[id]:{id,at,lane:'done',host:row.host}}}]) {
      const first=completionState(board,old)
      const roundId=first.rounds[id].id
      const current={...row,roundId}
      assert.deepEqual(await reply.receipts(current),{manual:status})
      await assert.rejects(reply(current,{at,roundId,version:null,revision:null,confirm:true,text:'draft'}),/已有提交记录/)
      const renamed=build(feed([{...source,title:'renamed',updatedAt:at+1}]),now+1)
      const kept=completionState(renamed,JSON.parse(JSON.stringify(first)))
      assert.deepEqual(await reply.receipts({...renamed.rows[0],roundId:kept.rounds[id].id}),{manual:status})
      const next=build(feed([{...source,lastAssistantMessage:'next result'}]),now+2)
      const fresh=completionState(next,first)
      assert.deepEqual(await reply.receipts({...next.rows[0],roundId:fresh.rounds[id].id}),{})
      assert.equal(store.size,1)
    }
    for (const prior of [{seen:{[id]:at-1}},{inbox:{[id]:{id,at:at-1}}}]) {
      const roundId=completionState(board,prior).rounds[id].id
      assert.deepEqual(await reply.receipts({...row,roundId}),{})
    }
  }
})

test('仅改名、时间、主机短暂缺失不重复提醒。结果变化即使同时间也换轮且隔离回执',async()=>{
  const input={...agent('a'),lastAssistantMessage:'first answer'}
  const old=build(feed([input]),now)
  const [row]=old.rows
  const {id}=row
  const first=completionState(old,empty,[{row,read:true}])
  const offline=completionState(build({data:[],problems:[{code:'offline'}]},now+1),first)
  const newer={...input,title:'改名',updatedAt:now+10}
  const board=build(feed([newer]),now+10)
  const kept=completionState(board,offline)
  const roundId=kept.rounds[id].id
  assert.equal(roundId,first.rounds[id].id)
  assert.equal(kept.seen[id],now+10)
  assert.ok(sameCompletion({...board.rows[0],roundId},{id,at:now,roundId}))
  assert.equal(JSON.stringify(kept.rounds).includes(input.lastAssistantMessage),false)
  const next=build(feed([{...newer,lastAssistantMessage:'second answer'}]),now+11)
  const fresh=completionState(next,kept)
  const second={...next.rows[0],roundId:fresh.rounds[id].id}
  assert.ok(fresh.inbox[id])
  assert.notEqual(second.roundId,roundId)
  assert.equal(sameCompletion(second,{id,at:second.at,roundId}),false)
  assert.throws(()=>checkRevision(second,{at:second.at,revision:null,version:null,roundId}),/已变化/)
  const keys=[]
  const replies=replyHandler(undefined,{get:key=>keys.push(key)})
  for (const r of [{...row,roundId},{...board.rows[0],roundId},second]) await replies.receipts(r)
  assert.equal(keys[0],keys[1])
  assert.notEqual(keys[0],keys[2])
  const expired=completionState(build(feed(),now+day+100),kept)
  assert.equal(expired.rounds[id],undefined)
})

test('已完成 Bot 主会话重跑、待确认只保留一张活动卡，再完成或重新关闭才提醒',()=>{
  const item={uid:'bot',number:8,status:'done',closedAt:now-5,title:'任务',owner:{name:'B',botId:'b'},chat:{id:'a'}}
  const snapshot=(state,change={},previous={})=>build(feed([{...agent('a'),state,lastAssistantMessage:'ok'}],
    [{...item,...change}]),now,previous.inbox,previous.rounds)
  const board=snapshot('done')
  const [row]=board.rows
  const {id}=row
  const first=completionState(board,empty,[{row,read:true}])
  assert.equal(completionState(snapshot('done',{title:'新标题',version:9}),first).seen[id],now)
  assert.ok(completionState(snapshot('done',{closedAt:now-2}),first).inbox[id])
  for (const [state,lane] of [['working','running'],['blocked','needs']]) {
    const active=snapshot(state,{},first)
    assert.deepEqual(active.rows.map(r=>[r.id,r.lane]),[[id,lane]])
    assert.ok(!active.rows[0].canReply && !active.rows[0].question)
    const moved=completionState(active,first)
    assert.deepEqual(snapshot(state,{},moved).rows.map(r=>r.lane),[lane])
    assert.ok(!moved.seen[id] && !moved.inbox[id])
    const next=completionState(board,moved)
    assert.ok(next.inbox[id])
    assert.notEqual(next.rounds[id].id,first.rounds[id].id)
  }
})

test('跨版本兼容 1.7.2 持久化 completion-v2 结构：数值时间戳与 UUID 轮次、旧 floor/start/confirmed、无 id 过渡态及跨天归档',()=>{
  const board=build(feed([{...agent('a'),lastAssistantMessage:'旧完成结果'}]),now)
  const [row]=board.rows
  const {id}=row
  // 1.7.2 持久化结构：旧已读时间戳轮次（含残留 floor/start/confirmed）、跨天未读摘要、无 id 过渡态
  const legacyTimestampRound = {id:now,at:now,floor:10,start:10,confirmed:true,hash:row.resultHash}
  const archivedId = 'local/agent/archived-1'
  const v172State = {
    since:now-2*day,
    seen:{[id]:now},
    inbox:{[archivedId]:{id:archivedId,host:'local',lane:'done',at:now-2*day,title:'跨天未读',source:'project',owner:'看板',note:'摘要',number:null}},
    rounds:{
      [id]:legacyTimestampRound,
      [archivedId]:{id:'uuid-archived-1',at:now-2*day,floor:0},
      'local/agent/in-flight':{at:now-1000,floor:5}
    }
  }
  const loaded = completionState(board,JSON.parse(JSON.stringify(v172State)))
  // 保留原数值时间戳轮次 id 类型与已读状态
  assert.strictEqual(loaded.rounds[id].id,now)
  assert.equal(loaded.rounds[id].floor,10)
  assert.equal(loaded.rounds[id].start,10)
  assert.equal(loaded.rounds[id].confirmed,true)
  assert.equal(loaded.seen[id],now)
  // 离线归档未读保留在 inbox
  assert.equal(loaded.inbox[archivedId].title,'跨天未读')
  // 同时间不同结果摘要触发新轮次（UUID）并重新标为未读
  const newResultBoard = build(feed([{...agent('a'),lastAssistantMessage:'全新完成结果'}]),now)
  const updated = completionState(newResultBoard,loaded)
  assert.notEqual(updated.rounds[id].id,now)
  assert.equal(typeof updated.rounds[id].id,'string')
  assert.ok(updated.inbox[id])
  // 本地标读后重启重新加载仍保持已读与 confirmed
  const marked = completionState(newResultBoard,updated,[{row:newResultBoard.rows[0],read:true}])
  assert.equal(marked.seen[id],now)
  assert.equal(marked.rounds[id].confirmed,true)
  const restarted = completionState(newResultBoard,JSON.parse(JSON.stringify(marked)))
  assert.equal(restarted.seen[id],now)
  assert.equal(restarted.inbox[id],undefined)
  assert.equal(restarted.rounds[id].id,marked.rounds[id].id)
})

test('无正文的工作区需观测到新一轮活动，同名配对主机阅读状态独立',()=>{
  const data=feed().data[0]
  const create=(state,at)=>build({data:[host,{id:'other',name:'本机'}].map(host=>({...data,host,
    spaces:[{id:'w',name:'W',status:{state,lastActivityAt:at}}]})),problems:[]},at)
  const initial=create('done',now)
  const [row,other]=initial.rows
  const first=completionState(initial,empty,[{row,read:true}])
  const second=completionState(create('done',now+1),first)
  assert.equal(second.seen[row.id],now+1)
  assert.ok(second.inbox[other.id])
  const working=completionState(create('working',now+2),second)
  assert.equal(working.inbox[other.id],undefined)
  assert.ok(completionState(create('done',now+3),working).inbox[row.id])
})

test('同一个 Bot 的多条完成事项不带 native 桥接字段，均计入完成列',()=>{
  const items = ['first','last'].map((uid,i)=>({
    uid,number:i+1,status:'done',owner:{name:'大管家',botId:'bot'},chat:{id:'a'},
    closedAt:now-10+i,title:'完成事项 '+uid
  }))
  const board = build(feed([agent('a')],items),now)
  assert.equal(board.rows.every(r=>!('native' in r)),true)
  assert.equal(board.counts.done,2)
})
