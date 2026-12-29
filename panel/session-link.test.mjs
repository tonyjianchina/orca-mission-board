import {test} from 'node:test'
import assert from 'node:assert/strict'
import {copySessionLink} from '../actions.mjs'
import {linkTarget,sessionLink} from './session-link.js'
import {build,summary} from '../model.mjs'

const host = '10000000-0000-4000-8000-000000000001'
const session = '20000000-0000-4000-8000-000000000002'
const link = 'orca-board://session/'+session+'?host='+host
const local = {host:'local',jump:{kind:'session',session,id:'repo::/not-shared'}}
const peer = {host,jump:{kind:'chat',session,id:'folder:private',bot:'private'}}
const board = {hosts:[{id:'local'},{id:host}],rows:[local,peer]}

test('复制原对话只带主机和会话 ID，同名或同 ID 的另一个主机不会被选中',()=>{
  assert.equal(sessionLink(peer),link)
  assert.deepEqual(linkTarget(board,' '+link+' '),peer)
  assert.deepEqual(linkTarget(board,sessionLink(local)),local)
  assert.equal(sessionLink({...peer,jump:{kind:'workspace',session}}),null)
  assert.equal(sessionLink({...peer,jump:{kind:'chat',session:'invalid'}}),null)
  assert.equal(sessionLink({host}),null)
  const calls = []
  assert.equal(copySessionLink(board,link,(...args)=>calls.push(args)),true)
  assert.equal(calls.length,1)
  const [binary,args,options] = calls[0]
  assert.equal(binary,'/usr/bin/pbcopy')
  assert.deepEqual(args,[])
  assert.equal(options.input,link)
})

test('已关闭且已读移出看板的原会话仍可凭链接恢复',()=>{
  const at = Date.now()
  const row = {id:host+'/agent/'+session,host,source:'project',lane:'done',at,owner:'project',title:'task'}
  const data = [{host:{id:host},bots:[],agents:[],trees:[],spaces:[],items:[],projects:[],workers:[]}]
  const snapshot = summary(build({data,problems:[]},at,{[row.id]:row}),{})
  assert.equal(snapshot.rows[0].sessionLink,link)
  assert.deepEqual(linkTarget({...board,rows:[]},link),{host,jump:{kind:'session',session}})
})

test('链接不能指定其他命令、文件或陌生主机，也不能向剪贴板传入任意内容',()=>{
  for (const value of [null,{},'https://example.test/',link+'#extra',link+'&host=local',
    link.replace(host,session),link.replace(session,'invalid'),link+'\n--environment',link+'?worktree=/file']) {
    assert.throws(()=>copySessionLink(board,value,assert.fail),/原对话链接无效|请先连接/)
  }
})
