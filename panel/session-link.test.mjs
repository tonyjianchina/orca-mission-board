import {test} from 'node:test'
import assert from 'node:assert/strict'
import {copySessionLink,resolveNavigationTarget} from '../actions.mjs'
import {linkTarget,sessionLink} from './session-link.js'
import {build,summary} from '../model.mjs'
import activate, {deactivate} from '../worker.mjs'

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

test('基础模式链接解析：在表可打开，离表或无工作区归档项目返回无目标且不调用 CLI',async t=>{
  const at = Date.now()
  const archivedProject = {id:host+'/agent/'+session,host,source:'project',lane:'done',at,owner:'project',title:'task'}
  const data = [{host:{id:host,name:'Peer'},bots:[],agents:[],trees:[],spaces:[],items:[],projects:[],workers:[]}]
  const built = build({data,problems:[]},at,{[archivedProject.id]:archivedProject})
  const snapshot = summary(built,{})
  assert.equal(snapshot.rows[0].sessionLink,link)
  assert.equal(resolveNavigationTarget(built.rows[0]),null)
  assert.deepEqual(linkTarget({...board,rows:[]},link),{host,jump:{kind:'session',session}})

  // worker 级 jump：在表 Bot 可打开；离表或无工作区归档项目抛出清晰提示且零 CLI 调用
  const handlers = new Map()
  const storage = new Map()
  const cliCalls = []
  const botId = 'bot-private'
  const botSession = '30000000-0000-4000-8000-000000000003'
  const botLink = 'orca-board://session/'+botSession+'?host='+host
  const mockOrca = {
    storage:{get:async k=>storage.get(k),set:async(k,v)=>storage.set(k,v)},
    host:{call:async ()=>({workspaces:[],opened:true})},
    commands:{register(){}},
    panels:{handle:(n,fn)=>handlers.set(n,fn),post(){}},
    events:{on(){}}
  }
  const feedData = [
    {host:{id:'local',name:'Local'},bots:[],agents:[],trees:[],spaces:[],items:[],projects:[],workers:[]},
    {host:{id:host,name:'Peer'},bots:[{id:botId,name:'Bot'}],agents:[],trees:[],spaces:[],
      items:[{uid:'u1',number:1,version:1,status:'needs_you',lastActivityAt:at,chat:{id:botSession},
        owner:{name:'Bot',botId},title:'Active bot item',links:[]}],
      projects:[],workers:[]}
  ]
  activate(mockOrca,{
    collector:()=>async()=>({data:feedData,problems:[]}),
    readBotSidebar:async()=>({}),
    cli:async(h,args)=>{cliCalls.push([h,args]);return {}},
    showBoard:async()=>{}
  })
  t.after(()=>deactivate())
  await handlers.get('snapshot')({mode:'group'},{panel:{id:'p1',surface:'panel'}})
  const msg = await handlers.get('jump')({link:botLink})
  assert.equal(msg,'已向配对主机请求打开会话')
  assert.deepEqual(cliCalls,[[host,['bot','chats','open',botSession,'--bot',botId,'--focus']]])

  // 离表链接：零 CLI 调用并报统一错误
  await assert.rejects(handlers.get('jump')({link}),/当前没有可打开的会话或工作区/)
  assert.equal(cliCalls.length,1)
})

test('链接不能指定其他命令、文件或陌生主机，也不能向剪贴板传入任意内容',()=>{
  for (const value of [null,{},'https://example.test/',link+'#extra',link+'&host=local',
    link.replace(host,session),link.replace(session,'invalid'),link+'\n--environment',link+'?worktree=/file']) {
    assert.throws(()=>copySessionLink(board,value,assert.fail),/原对话链接无效|请先连接/)
  }
})
