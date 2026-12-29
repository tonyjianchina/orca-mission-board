import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {setTimeout as delay} from 'node:timers/promises'
import {JSDOM} from 'jsdom'
import {summary} from '../model.mjs'

test('详情过期后仍按最新目标跳转，旧回复和关联任务保持锁定',async t=>{
  const {window} = new JSDOM(readFileSync(new URL('./index.html',import.meta.url),'utf8'),{pretendToBeVisual:true})
  const {document,Option} = window
  const matchMedia = ()=>({matches:false,addEventListener(){}})
  class ResizeObserver { observe() {} }
  Object.assign(globalThis,{window,document,Option,matchMedia,ResizeObserver})
  t.mock.method(globalThis,'setInterval',()=>{})
  t.after(()=>{
    window.close()
    for (const key of ['window','document','Option','matchMedia','ResizeObserver']) delete globalThis[key]
  })

  const host = {id:'10000000-0000-4000-8000-000000000001',name:'公司'}
  const row = {id:host.id+'/agent/a',host:host.id,lane:'done',at:Date.now(),title:'已完成',
    source:'project',owner:'看板',canReply:true,jump:{kind:'session',session:'a'}}
  const detail = {at:row.at,revision:null,lane:row.lane,target:'session',choices:[],receipts:{},
    children:[{title:'子任务',jump:true}]}
  const events = new Map()
  const jumps = []
  const copies = []
  const visibility = []
  window.orca = {plugin:{
    on:(name,fn)=>events.set(name,fn),
    async request(name,input) {
      if (name==='visibility') visibility.push(input)
      if (name==='snapshot') return summary({hosts:[host],rows:[row],at:Date.now(),problems:[]},{[row.id]:row.at})
      if (name==='detail') return detail
      if (name==='copySession') { copies.push(input.link); return true }
      if (name==='jump') jumps.push(input)
    }
  }}
  await import('./board.js')
  assert.deepEqual(visibility,[true])
  window.dispatchEvent(new window.Event('pagehide'))
  assert.equal(await events.get('updated')(),false)
  window.dispatchEvent(new window.Event('pageshow'))
  assert.deepEqual(visibility,[true,false,true])
  await delay(0)
  const $ = id=>document.getElementById(id)
  // Opening a detail waits on a dynamic module import, not just the next tick.
  async function openCard() {
    document.querySelector('.card .title').click()
    for (let i=0;i<200 && $('context').textContent==='正在读取…';i++) await delay(5)
    assert.notEqual($('context').textContent,'正在读取…')
  }
  await openCard()
  $('reply').value = '草稿'
  $('reply').oninput()
  assert.equal($('send').disabled,false)

  row.at++
  await events.get('updated')()
  assert.match($('feedback').textContent,/任务已更新/)
  assert.equal($('reply').readOnly,true)
  assert.equal($('send').disabled,true)
  assert.equal($('children').querySelector('button').disabled,true)
  assert.equal($('jump').hidden,false)
  assert.equal($('jump').textContent,'配对主机 · 原会话 ↗')
  await $('jump').onclick()
  assert.deepEqual(jumps,[{id:row.id,tickets:true}])

  await openCard()
  assert.match($('context').textContent,/任务已变化/)
  assert.equal($('jump').hidden,false)
  assert.equal($('jump').textContent,'配对主机 · 原会话 ↗')

  row.jump = {kind:'session',session:'a'}
  await events.get('updated')()
  assert.equal($('jump').textContent,'配对主机 · 原会话 ↗')
  assert.equal(document.getElementById('conversation'),null)
  await $('jump').onclick()
  assert.equal(jumps.length,2)
  // Isolated editors can deny clipboard access. Verify the native fallback,
  // its independent title control, and that pasting alone does not navigate.
  assert.equal($('copySession').hidden,true)
  const session = '20000000-0000-4000-8000-000000000002'
  row.jump = {kind:'chat',session}
  await events.get('updated')()
  assert.equal($('copySession').hidden,false)
  assert.equal($('copySession').parentElement,$('title').parentElement)
  await $('copySession').onclick()
  const link = 'orca-board://session/'+session+'?host='+host.id
  assert.deepEqual(copies,[link])
  assert.match($('toast').textContent,/已复制/)
  const search = $('search')
  search.value = link
  search.oninput()
  assert.equal($('openSession').hidden,false)
  search.dispatchEvent(new window.KeyboardEvent('keydown',{key:'Enter',isComposing:true}))
  assert.equal(jumps.length,2)
  search.dispatchEvent(new window.KeyboardEvent('keydown',{key:'Enter'}))
  await delay(0)
  assert.deepEqual(jumps[2],{link,tickets:true})
  assert.equal($('openSession').hidden,true)
  assert.equal(search.value,'')
  row.jump = null
  await events.get('updated')()
  assert.equal($('jump').hidden,true)
  assert.equal($('copySession').hidden,true)
  assert.equal($('copySession').onclick,null)
})

test('model writes block every submission path, Escape closes the selector first, stale drafts require review',async t=>{
  const {window}=new JSDOM(readFileSync(new URL('./index.html',import.meta.url),'utf8'),{pretendToBeVisual:true})
  const {document,Option}=window
  const matchMedia=()=>({matches:false,addEventListener(){}})
  class ResizeObserver { observe() {} }
  Object.assign(globalThis,{window,document,Option,matchMedia,ResizeObserver})
  t.mock.method(globalThis,'setInterval',()=>{})
  t.after(()=>{
    window.close()
    for (const key of ['window','document','Option','matchMedia','ResizeObserver']) delete globalThis[key]
  })
  const host={id:'local',name:'Test'}
  const session='10000000-0000-4000-8000-000000000001'
  const row={id:'local/agent/'+session,host:host.id,lane:'needs',at:Date.now(),title:'Task',
    source:'project',owner:'Board',canReply:true,jump:{kind:'session',session}}
  const choice={question:'Which?',replies:[{label:'First'},{label:'Second'}]}
  const events=new Map(),sends=[]
  const models=[{id:'a',label:'Data A',efforts:[]},{id:'b',label:'Data B',efforts:[]}]
  let value={agent:'codex',model:'a',effort:'',models,modelRevision:'v1'}
  let choices=[choice],writing,stateReads=0
  window.orca={plugin:{
    on:(key,fn)=>events.set(key,fn),
    async request(name,input) {
      if (name==='snapshot') return {...summary({hosts:[host],rows:[row],at:Date.now(),problems:[]},{}),modelBridge:true}
      if (name==='detail') return {at:row.at,revision:null,version:null,lane:row.lane,target:'session',
        choices,available:true,receipts:{}}
      if (name==='modelState') {stateReads++;return value}
      if (name==='pickModel') return writing?{agent:'codex',model:value.model==='a'?'b':'a'}:null
      if (name==='switchModel') {
        await writing.promise
        value={...value,model:input.model,modelRevision:'v2'}
        return value
      }
      if (name==='reply') {sends.push(input);return 'OK'}
    }
  }}
  await import('./board.js?model-test')
  const $=id=>document.getElementById(id)
  const trusted={isTrusted:true}
  async function open() {
    document.querySelector('.card .title').click()
    for (let i=0;i<200 && ($('compose').hidden || $('modelTrigger').disabled);i++) await delay(5)
    assert.equal($('compose').hidden,false)
  }
  await open()
  await $('modelTrigger').onclick(trusted)
  assert.ok($('modelOptions').hidden && !$('drawer').hidden)
  for (const type of ['single','multiple','combined']) {
    if (type!=='single') {
      choices=type==='multiple'?[{...choice,multi:true}]:[choice,choice]
      await open()
      for (const b of document.querySelectorAll('.decision .option-row:first-child .option')) b.onclick(trusted)
    }
    $('reply').value='draft'
    $('reply').oninput()
    writing=Promise.withResolvers()
    const changing=$('modelTrigger').onclick(trusted)
    await delay(0)
    assert.ok($('send').disabled && $('submitAll').disabled)
    assert.equal($('reply').readOnly,false)
    $('send').onclick(trusted)
    $('reply').onkeydown({...trusted,key:'Enter',preventDefault(){}})
    $('submitAll').onclick(trusted)
    for (const b of $('choices').querySelectorAll('button')) {
      assert.ok(b.disabled)
      b.onclick(trusted)
    }
    assert.deepEqual(sends,[])
    writing.resolve()
    await changing
    assert.equal($('reply').value,'draft')
    assert.equal($('send').disabled,false)
  }
  window.dispatchEvent(new window.Event('pagehide'))
  row.at++
  assert.equal(await events.get('updated')(),false)
  window.dispatchEvent(new window.Event('pageshow'))
  for (let i=0;i<100 && !$('reply').readOnly;i++) await delay(5)
  assert.ok($('send').disabled && $('reply').readOnly)
  assert.equal($('feedback').querySelector('button').textContent,'重读并保留草稿')
  $('feedback').querySelector('button').click()
  await delay(10)
  assert.equal($('reply').value,'draft')
  assert.equal($('send').disabled,false)
  assert.deepEqual(sends,[])
  const before=stateReads
  $('send').onclick(trusted)
  await delay(10)
  assert.equal(sends.length,1)
  assert.equal(stateReads,before,'should not read the old task version immediately after sending')
  row.at++
  await events.get('updated')()
  await delay(10)
  assert.equal(stateReads,before+1,'refresh the new task revision once it arrives')
})
