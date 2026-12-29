// Exercise the desktop count selector and React subscribers from the exact
// renderer modules received by Electron. No Orca window or session is started.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const root = process.env.BOARD_QA_ROOT || path.resolve(__dirname,'../.orca/qa')
const load = require('node:module').createRequire(path.join(root,'package.json'))
const React = load('react')
const {create,act} = load('react-test-renderer')
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const dir = path.resolve(process.env.BOARD_TEST_DIR,'received')
assert.ok(dir.startsWith(path.resolve(require('node:os').tmpdir())))
const source = name => fs.readFileSync(path.join(dir,name),'utf8')
const is324 = fs.existsSync(path.join(dir,'I18nProvider-BPrCT72Y.js'))
let providers = source(is324 ? 'I18nProvider-BPrCT72Y.js' : 'I18nProvider-BXDZ2Rq6.js')
const app = source(is324 ? 'App-B2mvEcb7.js' : 'App-D03C50UW.js')
const catalog = source(is324 ? 'bot-catalog-B-LK7wnD.js' : 'bot-catalog-iqPFK8PN.js')
const nowModule = source(is324 ? 'use-bot-now-BMFf1ieb.js' : 'use-bot-now-Zl7tLw2f.js')
const baseline = fs.readFileSync(path.join(dir,'../badge-base.js'),'utf8')
const paths = JSON.parse(baseline.slice(baseline.indexOf('['),baseline.indexOf(']')+1))
const resolve = vm.runInNewContext(providers.split('\n',1)[0]+'\n__vite__mapDeps')
const indices = paths.map((_,i)=>i)
assert.deepEqual(Array.from(resolve(indices)),paths)
assert.deepEqual(Array.from(resolve(indices.reverse())),[...paths].reverse())
console.log('Verified Bot catalog dependency paths:',paths.length)

function extract(source,name) {
  const start = source.indexOf('function '+name+'(')
  const tail = source.slice(start).match(/\}(?=function |var |export\{)/)
  assert.ok(start>=0 && tail && tail.index<1400,name)
  return source.slice(start,start+tail.index+1)
}

// For a stock 324 provider exercise the opt-in adapter in memory only.
if(is324 && providers===baseline) {
  const adapter=fs.readFileSync(path.join(__dirname,'bot-badges.js'),'utf8').replace(
    /\b(Sve|ma|aa|g0e)\b/g,name=>({Sve:'Ave',ma:'Ca',aa:'ma',g0e:'w0e'})[name])
  providers=providers.replace('return t?t[e.id]??0:null}', 'return t?boardCount(e,t[e.id]??0):null}')
    .replace('if(r!==t.pairedServerAskBotIds)',
      'if(boardReplies?.length&&n?.othersLast!==t.needsYou?.othersLast)for(let [h,b]of boardReplies)h===e&&i(b);if(r!==t.pairedServerAskBotIds)')+
    '/*mission-board:badges*/'+adapter
}

async function verify(pluginKey) {
  const {botBadgeStatus} = await import('./lifecycle.mjs')
  const {build,syncReplies} = await import('../model.mjs')
  const now = 1798354371273
  const host = {id:'local',name:'本机'}
  const bot = {id:'home',hostId:'local'}
  const items = ['home','social'].map((id,index)=>({
    uid:'item-'+id, number:241+index, owner:{name:id,botId:id}, title:id,
    chat:{id:'chat-'+id}, status:'needs_you', lastActivityAt:now, version:1,
    question:{eventId:'e3496',text:'继续？'}, othersLastEventId:'e3511'
  }))
  const data = [{host,items,bots:[],workers:[],agents:[],spaces:[],trees:[],projects:[]}]
  const board = build({data,problems:[]},now)
  await syncReplies(board,async row=>row.number===241 ? {manual:'accepted'} : {})
  assert.equal(board.counts.needs,1)
  const state = {[pluginKey]:{'bot-replies':botBadgeStatus(data,board)}}
  let listener,release
  const plugins = {
    onStatusBarChanged(fn){listener=fn},
    statusBarState:()=>new Promise(resolve=>{release=resolve})
  }
  const adapter = providers.split('/*mission-board:badges*/')[1] || ''
  const functions = is324
    ? ['oi','w0e','E0e','D0e','q0e','xa','Z0e','ka','sve','kve','Ave']
    : ['Xr','g0e','v0e','y0e','z0e','fa','U0e','ba','$0e','xve','Sve']
  const code = [
    ...functions.map(name=>extract(providers,name)),
    is324 ? 'var Ca=oi(), ma=new Set, wa=new Map([["local",{}]])'
          : 'var ma=Xr(), aa=new Set, ha=new Map([["local",{}]])',
    adapter,extract(app,is324 ? 'Y1e' : 's_e'),
    is324 ? '({read:kve,subscribe:Ca.subscribe,perBot:E0e,feed:sve,total:Y1e,raw:wa})'
          : '({read:xve,subscribe:ma.subscribe,perBot:v0e,feed:$0e,total:s_e,raw:ha})'
  ].join('\n')
  const native = vm.runInNewContext(code,{
    window:{api:{plugins}},Date:{now:()=>now},setTimeout:()=>1,clearTimeout:()=>{}
  })
  const group = []
  native.perBot(key=>group.push([key,native.read(bot)]))
  const feed = event=>native.feed('local',{at:event,counts:{home:1,social:1},othersLast:{home:event,social:3511}})
  feed(3511)
  let total
  const readHook = is324 ? 'o2' : 'uy'
  const runtime = load('react/compiler-runtime')
  const subscribe = read=>React.useSyncExternalStore(native.subscribe,read,read)
  const publish = (_bot,count)=>{total=count}
  const hooks = vm.runInNewContext([
    extract(catalog,readHook),'const t='+readHook,extract(nowModule,'M'),extract(nowModule,'F'),
    '(bot,other)=>F(bot,{needsYou:other})'
  ].join('\n'),is324
      ? {j:runtime,E:runtime,$:subscribe,la:native.read,d:publish}
      : {A:runtime,E:runtime,Q:subscribe,un:native.read,h:publish})
  function Counter({other}) {
    return React.createElement('span',null,hooks(bot,other))
  }
  let tree
  await act(async()=>{tree=create(React.createElement(Counter,{other:0}))})
  assert.equal(total,1)
  await act(async()=>listener?.(state))
  assert.equal(total,0,'the answered Bot still has a native badge')
  assert.equal(tree.toJSON().children[0],'0')
  assert.equal(native.read({...bot,id:'social'}),1)
  assert.equal(native.raw.get('local').needsYou.counts.home,1)
  assert.deepEqual(group.at(-1),['local\0home',0])
  await act(async()=>release({}))
  assert.equal(total,0,'late initial state overrode a newer push')
  assert.equal(native.total(total,native.read(bot),true,1),2)
  await act(async()=>tree.update(React.createElement(Counter,{other:2})))
  assert.equal(total,2,'unrelated requests were hidden')
  await act(async()=>feed(3533))
  assert.equal(total,3,'new question with same count must reappear immediately')
  assert.deepEqual(group.at(-1),['local\0home',1])
  items[0].question.eventId='e3532'
  items[0].othersLastEventId='e3533'
  const second = build({data,problems:[]},now)
  await syncReplies(second,async row=>row.number===241 ? {manual:'accepted'} : {})
  await act(async()=>listener({[pluginKey]:{'bot-replies':botBadgeStatus(data,second)}}))
  assert.equal(total,2)
  await act(async()=>listener({}))
  assert.equal(total,3,'plugin removal did not restore native count')
  await act(async()=>tree.unmount())
  console.log('Native Bot selector, React count, group, new event and fallback passed')
}

verify('local.mission-board').then(()=>verify('tonyjianchina.mission-board')).catch(error=>{
  console.error(error)
  process.exitCode=1
})
