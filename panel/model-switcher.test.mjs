import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {setImmediate as tick} from 'node:timers/promises'
import {JSDOM} from 'jsdom'
import {modelSwitcher} from './model-switcher.js'

const row={id:'a',at:1}
const data={version:null,revision:null}
const state={agent:'codex',label:'Model A',model:'a',effort:'low',modelRevision:'one'}
const selection={agent:'alt',model:'second',effort:'high',home:true}
const trusted={isTrusted:true}

function setup(t,overrides={}) {
  const {window}=new JSDOM(readFileSync(new URL('./index.html',import.meta.url),'utf8'))
  Object.assign(globalThis,{window,document:window.document})
  t.after(()=>{
    window.close()
    delete globalThis.window
    delete globalThis.document
  })
  const calls=[]
  const $=id=>document.getElementById(id)
  const api=modelSwitcher(async(name,input)=>{
    calls.push({name,input})
    assert.deepEqual(input,JSON.parse(JSON.stringify(input)))
    if (overrides[name]) return overrides[name](input)
    if (name==='modelState') return state
    if (name==='pickModel') return null
    throw Error('unexpected '+name)
  },()=>{})
  const render=(r=row,d=data)=>api.update(r,d,false,true,1)
  const open=()=> $('modelTrigger').onclick(trusted)
  return {$,api,render,open,calls}
}

test('one trusted native trigger passes frame coordinates, no duplicate selectors or catalog queries',async t=>{
  const waiting=Promise.withResolvers()
  const {$,api,render,open,calls}=setup(t,{pickModel:()=>waiting.promise})
  render()
  await tick()
  const trigger=$('modelTrigger')
  assert.equal(trigger.getAttribute('aria-haspopup'),'dialog')
  assert.equal($('compose').querySelectorAll('select').length,0)
  assert.match(trigger.textContent,/Model A/)
  trigger.getBoundingClientRect=()=>({right:248,top:74,bottom:102})
  trigger.click()
  assert.deepEqual(calls.map(c=>c.name),['modelState'])
  const opening=open()
  await open()
  assert.ok(api.busy() && trigger.disabled)
  assert.equal(trigger.getAttribute('aria-expanded'),'true')
  assert.deepEqual(calls[1],{name:'pickModel',input:{...row,...data,modelRevision:'one',
    anchor:{right:248,top:74,bottom:102,width:window.innerWidth}}})
  waiting.resolve(null)
  await opening
  assert.equal(api.busy(),false)
  assert.equal(api.revision(),null)
  assert.equal(trigger.getAttribute('aria-expanded'),'false')
  assert.equal(document.activeElement,trigger)
  assert.equal(calls.length,2)
})

test('same-agent changes keep drafts and show Fast after the confirmed readback',async t=>{
  const choice={agent:'codex',model:'b',effort:'high',serviceTier:'priority',home:false}
  const {$,open,render,calls,api}=setup(t,{pickModel:()=>choice,
    switchModel:()=>({...choice,label:'Model B',modelRevision:'two'})})
  render()
  await tick()
  $('reply').value='draft'
  await open()
  assert.deepEqual(calls.map(c=>c.name),['modelState','pickModel','switchModel'])
  assert.deepEqual(calls[2].input,{...row,...data,...choice,modelRevision:'one',confirm:true})
  assert.match($('modelTrigger').textContent,/Model B.*high.*Fast/)
  assert.equal(api.revision(),'two')
  assert.equal(document.activeElement,$('reply'))
  assert.equal($('reply').value,'draft')
})

test('Bot Home requires separate trusted confirmation and supports dismissal and cancellation',async t=>{
  const writing=Promise.withResolvers()
  const {$,api,render,open,calls}=setup(t,{pickModel:()=>selection,
    switchModel:input=>input.cancel?state:writing.promise})
  $('reply').value='draft'
  render()
  await tick()
  await open()
  assert.match($('modelStatus').textContent,/alt.*默认 Agent.*新会话.*自动化.*群组/)
  assert.equal(api.busy(),true)
  assert.equal(api.close(true),true)
  assert.equal(api.close(true),false)
  assert.equal(api.busy(),false)
  await open()
  await $('modelApply').onclick({isTrusted:false})
  assert.equal(calls.length,3)
  const committing=$('modelApply').onclick(trusted)
  await $('modelApply').onclick(trusted)
  assert.ok(api.busy() && $('modelApply').disabled)
  assert.equal(calls.length,4)
  assert.deepEqual(calls.at(-1).input,{...row,...data,...selection,confirm:true,modelRevision:'one',confirmHome:true})
  writing.resolve({...state,modelRevision:'two',staged:{...selection,label:'Alternative'}})
  await committing
  assert.equal(api.busy(),false)
  assert.equal(api.revision(),'two')
  assert.match($('modelTrigger').textContent,/待切换.*alt.*Alternative.*high/)
  assert.equal($('modelCancel').hidden,false)
  assert.equal($('modelApply').hidden,true)
  await $('modelCancel').onclick(trusted)
  assert.equal(calls.at(-1).input.cancel,true)
  assert.equal(calls.at(-1).input.modelRevision,'two')
  assert.equal($('reply').value,'draft')
  assert.equal($('modelOptions').hidden,true)
})

test('selection cannot migrate to a different card or a now read-only detail',async t=>{
  const pending=Promise.withResolvers()
  const {$,api,render,open,calls}=setup(t,{pickModel:()=>pending.promise,modelState:({id})=>({...state,label:id})})
  render()
  await tick()
  const old=open()
  render({...row,id:'new'},{...data})
  await tick()
  pending.resolve({agent:'codex',model:'b'})
  await old
  assert.match($('modelTrigger').textContent,/new/)
  assert.equal(api.busy(),false)
  assert.equal(api.revision(),null)
  render()
  await tick()
  const changing=open()
  api.update(row,data,true,true,1)
  await changing
  assert.equal(calls.some(c=>c.name==='switchModel'),false)
})

test('native picker failure leaves the draft intact and the original reply usable',async t=>{
  const {$,api,render,open,calls}=setup(t,{pickModel:()=>{throw Error('offline')}})
  $('reply').value='unsent'
  render()
  await tick()
  await open()
  assert.equal(api.busy(),false)
  assert.equal($('reply').value,'unsent')
  assert.match($('modelStatus').textContent,/offline/)
  assert.equal(calls.some(c=>c.name==='switchModel'),false)
  await $('modelRefresh').onclick()
  assert.ok($('modelOptions').hidden)
})

test('a failed Bot switch stays visible across automatic model reads and clears on explicit refresh',async t=>{
  const {$,api,render,open,calls}=setup(t,{
    pickModel:()=>selection,
    switchModel:()=>{throw Error('目标 Agent 不可用')}
  })
  render()
  await tick()
  $('reply').value='draft'
  await open()
  api.update(row,data,false,true,2)
  await $('modelApply').onclick(trusted)
  assert.equal(api.busy(),false)
  assert.equal($('modelOptions').hidden,false)
  assert.equal($('modelStatus').textContent,'目标 Agent 不可用')
  api.update(row,data,false,true,3)
  await tick()
  await api.changed(row.id)
  await tick()
  assert.equal($('modelOptions').hidden,false)
  assert.equal($('modelStatus').textContent,'目标 Agent 不可用')
  assert.match($('modelTrigger').textContent,/Model A/)
  assert.equal(calls.filter(c=>c.name==='switchModel').length,1)
  assert.equal($('reply').value,'draft')
  await $('modelRefresh').onclick()
  assert.equal($('modelOptions').hidden,true)
  assert.equal($('reply').value,'draft')
})

test('a successful background read clears a transient read error',async t=>{
  let offline=true
  const {$,api,render}=setup(t,{modelState:()=>{
    if (offline) throw Error('offline')
    return state
  }})
  render()
  await tick()
  assert.equal($('modelStatus').textContent,'offline')
  offline=false
  api.changed(row.id)
  await tick()
  assert.match($('modelTrigger').textContent,/Model A/)
  assert.ok($('modelOptions').hidden)
})

test('compact other-answer row uses its footer and an incompatible bridge has no trigger',async t=>{
  const {$,api,render,calls}=setup(t)
  api.update(row,data,false,false,0)
  assert.equal($('modelTrigger').hidden,true)
  assert.equal(calls.length,0)
  $('compose').classList.add('other')
  render()
  await tick()
  assert.equal($('modelTrigger').parentElement,$('send').parentElement)
  assert.equal($('modelTrigger').hidden,false)
  api.reset()
  $('compose').classList.remove('other')
  render(row,{...data})
  await tick()
  assert.equal($('modelTrigger').parentElement,$('composeHead'))
})
