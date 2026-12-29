import test from 'node:test'
import assert from 'node:assert/strict'
import {build, summary} from './model.mjs'
import {completionState,readBridge} from './read-state.mjs'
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
  const open = select(after,filter,reading)
  assert.equal(open.counts.done,3)
  assert.equal(open.unread.length,2)
  assert.equal(open.groups[0].rows[0].id,reading[0].id)
  assert.equal(select(after,filter).groups[0].rows.length,2)
  assert.equal(select(after,{...filter,query:'结果 b'}).unread.length,1)
  assert.equal(select(after,initial).groups[3].rows.at(-1).id,reading[0].id)
  const updated = summary(board,{[reading[0].id]:now})
  updated.rows[2].at=now+1
  updated.rows.reverse()
  const refreshed = select(updated,filter,reading)
  assert.deepEqual(refreshed.groups[0].rows.map(r=>r.id),reading.map(r=>r.id))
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
  assert.ok(completionState(latest,after).inbox[row.id])
})

test('旧回执、同名远端会话和同工作区兄弟会话不能代替本机本轮结果',()=>{
  const input = feed([agent('a'),agent('b')])
  input.data.push({...input.data[0],host:{id:'other',name:'配对'}})
  const {rows} = build(input,now)
  const local = rows.filter(r=>r.native)
  assert.equal(local.length,2)
  const [a,b] = local
  const bridge = readBridge()
  const current = [a.native.key,now,now-1,true]
  const peer = [b.native.key,now,now-1,true]
  assert.deepEqual(bridge.accept(rows,[[a.native.key,now-1,now-2,false]]).changes,[])
  bridge.accept(rows,[current,peer],now)
  bridge.request([a],now)
  assert.deepEqual(bridge.accept(rows,[current,peer],now+1).acknowledge,[a.native.key])
  assert.deepEqual(bridge.accept(rows,[[a.native.key,now,now,true]],now+2).acknowledge,[])
  bridge.request([a],now+3)
  assert.deepEqual(bridge.accept(rows,[current],now+40000).acknowledge,[])
})

test('同一个 Bot 的多条完成事项只关联当前会话的最新一条',()=>{
  const items = ['first','last'].map((uid,i)=>({
    uid,number:i+1,status:'done',owner:{name:'大管家',botId:'bot'},chat:{id:'a'},
    closedAt:now-10+i,title:'完成事项 '+uid
  }))
  const board = build(feed([agent('a')],items),now)
  assert.deepEqual(board.rows.filter(r=>r.native).map(r=>r.uid),['last'])
  assert.equal(board.counts.done,2)
})
