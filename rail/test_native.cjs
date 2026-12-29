// Replay the pinned Orca renderer reducers against synthetic panes only.
// Replace host I/O, workspace metadata and notification delivery at the edge.
const fs = require('node:fs')
const vm = require('node:vm')
const path = require('node:path')
const assert = require('node:assert/strict')
const {createHash} = require('node:crypto')
const assets = process.env.BOARD_TEST_DIR
  ? path.join(process.env.BOARD_TEST_DIR,'received')
  : '/Applications/Orca.app/Contents/Resources/app.asar.unpacked/out/renderer/assets'
const source = fs.readFileSync(path.join(assets,'I18nProvider-BPrCT72Y.js'),'utf8')
assert.ok([
  '48e1ebd20a7026451947f8c68302f2514a061ef0409e4fdd475276cceda5ec95',
  '6b9c6585f7677de41425ebe3b14cb6494d06360f0b648cbeb91a90efded87631',
  '00ab9dce1c7d681327104baf89a051aaa13481783bea4e7d4388b9e0d14f3984'
].includes(createHash('sha256').update(source).digest('hex')))
const pick = (start,end) => {
  const index = source.indexOf(start)
  const stop = source.indexOf(end,index)
  assert.ok(index >= 0 && stop > index)
  return source.slice(index,stop)
}
const functions = ['Lye','lo','so','co','Pye','oD','sD','zJt','BJt','rln']
  .map(name => pick('function '+name+'(','}function ')+'}')
const native = [
  ...functions, pick('function qIn(','function ZIn('),
  pick('var _hr={},vhr=',',yhr=e=>'),
  'const oo=new WeakMap(), zk=new Set(), Rk=new Map()',
  'const _It=()=>[], GIn=()=>null, KIn=()=>{}, aln=()=>{}',
  '({marks:vhr, reads:XIn})'
].join('\n')
const {marks,reads} = vm.runInNewContext(native)
const entry = process.env.BOARD_TEST_DIR
  ? fs.readFileSync(path.join(assets,'App-B2mvEcb7.js'),'utf8').split('async function syncBoardReads(').pop()
  : fs.readFileSync(path.join(__dirname,'native.js'),'utf8').split('async function syncBoardReads(').pop()
const bridgeSource = 'async function syncBoardReads('+entry.split('/*mission-board:end*/')[0]
const sync = vm.runInNewContext(bridgeSource+'\nsyncBoardReads',{document:{hasFocus:()=>true}})
function createStore(agents,pluginKey) {
  let state
  const set = fn => { state={...state,...fn(state)} }
  const getState = () => state
  state = {...marks(set,getState),...reads(set,getState),agentStatusByPaneKey:agents}
  const raise = key => state.markAgentAttentionUnread({
    workspaceId:'same-workspace',subjectKey:key,reason:'agent-completion'
  })
  return {getState,raise,poll:invokeCommand=>sync({getState},{invokeCommand},pluginKey,()=>true)}
}

module.exports = {createStore}

const testNavigation = require('./test_navigation.cjs')

async function run(pluginKey) {
  await testNavigation(pluginKey,bridgeSource)
  const {readBridge} = await import('../read-state.mjs')
  const bridge = readBridge()
  const rows = ['a','b','c'].map(id=>({id,lane:'done',at:101,
    native:{key:'structured-agent-session-'+id,at:101},read:false}))
  const keys = rows.map(row=>row.native.key)
  const agents = new Map(keys.map(key=>[key,{state:'done',updatedAt:101,stateStartedAt:100}]))
  const {getState,raise,poll:exchange} = createStore(agents,pluginKey)
  keys.forEach(raise)
  agents.get(keys[2]).state='waiting'
  const poll = (delay=()=>{}) => exchange(async ({args,pluginKey:key,commandId})=>{
    assert.equal(key,pluginKey)
    assert.equal(commandId,'syncRead')
    const {changes,acknowledge} = bridge.accept(rows,args.turns)
    for (const {row,read} of changes) row.read=read
    delay()
    return acknowledge
  })
  const bells = () => Object.keys(getState().unreadAgentCompletionPanes)
  await poll()
  getState().acknowledgeAgents([keys[0]])
  assert.equal(rows[0].read,false)
  await poll()
  assert.equal(rows[0].read,true)
  assert.deepEqual(bells(),keys.slice(1))
  rows[1].read=true
  bridge.request(rows)
  await poll()
  assert.deepEqual(bells(),keys.slice(2))
  assert.ok(getState().acknowledgedAgentsByPaneKey[keys[1]] >= 100)
  await poll()
  const first = rows[0]
  first.at=first.native.at=202
  agents.set(keys[0],{state:'done',updatedAt:202,stateStartedAt:201})
  raise(keys[0])
  await poll()
  assert.equal(first.read,false)
  bridge.request([first])
  await poll(()=>agents.set(keys[0],{state:'done',updatedAt:303,stateStartedAt:302}))
  assert.deepEqual(bells(),[keys[2],keys[0]])
  console.log('Native reducers: native → board, board → native, siblings, waiting, repeat, stale in-flight read passed')
}
if (require.main===module) run('local.mission-board').then(()=>run('tonyjianchina.mission-board'))
  .catch(e=>{console.error(e);process.exitCode=1})
