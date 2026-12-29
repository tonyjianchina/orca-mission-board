import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {setImmediate as tick} from 'node:timers/promises'
import {JSDOM} from 'jsdom'
import {modelSwitcher} from './model-switcher.js'

const row={id:'a',at:1}
const data={version:null,revision:null}
const active={id:'a',label:'Model A',efforts:[]}
const levels=[{value:'low',label:'Low'},{value:'high',label:'High'}]
const state={agent:'codex',models:[active],model:'a',effort:'low',modelRevision:'one'}
const catalog={agent:'codex',models:[{...active,efforts:levels,defaultEffort:'high'},
  {id:'b',label:'Model B',efforts:[]}]}
const groups={home:true,agents:[{id:'codex',name:'Codex',models:catalog.models},
  {id:'alt',name:'Other',models:[{id:'second',label:'Alternative',isDefault:true,efforts:levels,defaultEffort:'low'}]}]}
const trusted={isTrusted:true}

function setup(t,overrides={}) {
  const {window}=new JSDOM(readFileSync(new URL('./index.html',import.meta.url),'utf8'))
  Object.assign(globalThis,{window,document:window.document,Option:window.Option})
  t.after(()=>{
    window.close()
    for (const key of ['window','document','Option']) delete globalThis[key]
  })
  const calls=[]
  const $=id=>document.getElementById(id)
  const api=modelSwitcher(async(name,input)=>{
    calls.push({name,input})
    assert.deepEqual(input,JSON.parse(JSON.stringify(input)))
    return overrides[name]?overrides[name](input):{modelState:state,modelChoices:groups,modelCatalog:catalog}[name]
  },()=>{})
  const render=(r=row,d=data)=>api.update(r,d,false,true,1)
  function select(id,value) {
    $(id).value=value
    $(id).onchange()
  }
  return {$,api,render,select,calls}
}

test('status loads without enumerating agents, late catalogs preserve effort and edited model',async t=>{
  const listing=Promise.withResolvers()
  const {$,api,render,select,calls}=setup(t,{modelChoices:()=>listing.promise})
  render()
  await tick()
  assert.deepEqual(calls.map(c=>c.name),['modelState'])
  assert.match($('modelTrigger').textContent,/Model A/)
  $('modelTrigger').click()
  await tick()
  assert.equal($('modelName').options.length,2)
  assert.equal($('modelEffort').value,'low')
  assert.equal($('modelApply').disabled,true)
  select('modelEffort','high')
  assert.equal($('modelApply').disabled,false)
  select('modelName','b')
  assert.ok($('modelEffort').parentElement.hidden)
  listing.resolve(groups)
  await tick()
  assert.equal($('modelName').value,'b')
  assert.equal($('modelAgent').options.length,2)
  assert.equal(api.close(true),true)
  assert.equal(document.activeElement,$('modelTrigger'))
  assert.equal(api.close(true),false)
  assert.equal(api.busy(),false)
})

test('Bot Home requires a second trusted click and does not erase drafts or double-submit',async t=>{
  const writing=Promise.withResolvers()
  const {$,api,render,select,calls}=setup(t,{switchModel:()=>writing.promise})
  const revealed=[]
  for (const id of ['modelOptions','reply']) $(id).scrollIntoView=opts=>revealed.push([id,opts.block])
  $('reply').value='draft'
  render()
  await tick()
  $('modelTrigger').click()
  await tick()
  select('modelAgent','alt')
  assert.equal($('modelName').value,'second')
  assert.equal($('modelAgent').title,'Other')
  assert.equal($('modelName').title,'Alternative · 默认')
  assert.equal($('modelEffort').title,'Low')
  await $('modelApply').onclick({isTrusted:false})
  assert.equal($('modelApply').textContent,'应用')
  await $('modelApply').onclick(trusted)
  assert.match($('modelStatus').textContent,/默认 Agent.*新会话.*自动化.*群组/)
  assert.equal(calls.length,3)
  select('modelEffort','high')
  assert.equal($('modelEffort').title,'High')
  assert.equal($('modelApply').textContent,'应用')
  await $('modelApply').onclick(trusted)
  const applying=$('modelApply').onclick(trusted)
  await $('modelApply').onclick(trusted)
  assert.ok(api.busy() && $('modelApply').disabled)
  assert.equal(calls.length,4)
  assert.deepEqual(calls.at(-1).input,{...row,...data,confirm:true,modelRevision:'one',agent:'alt',
    model:'second',effort:'high',confirmHome:true})
  writing.resolve({...state,modelRevision:'two',staged:{agent:'alt',model:'second',effort:'high'}})
  await applying
  assert.equal(api.busy(),false)
  assert.equal(api.revision(),'two')
  assert.equal($('reply').value,'draft')
  assert.match($('modelTrigger').textContent,/待切换.*alt.*Alternative.*High/)
  assert.equal($('modelOptions').hidden,true)
  assert.deepEqual(revealed,[['modelOptions','nearest'],['reply','nearest']])
})

test('cancellation does not wait for a catalog, and late failures cannot replace its result',async t=>{
  const catalog=Promise.withResolvers()
  const {$,api,render}=setup(t,{
    modelState:()=>({...state,staged:{agent:'alt',model:'second',effort:'high'}}),
    modelChoices:()=>catalog.promise,modelCatalog:()=>catalog.promise,switchModel:()=>state})
  render()
  await tick()
  $('modelTrigger').click()
  assert.equal($('modelCancel').disabled,false)
  await $('modelCancel').onclick(trusted)
  assert.equal(api.busy(),false)
  assert.ok($('modelOptions').hidden)
  catalog.reject(Error('timeout'))
  await tick()
  assert.doesNotMatch($('modelTrigger').title,/timeout|待切换|未能读取/)
  assert.match($('modelTrigger').textContent,/Model A/)
})

test('late state, switches, and catalog responses never move to a different card',async t=>{
  const stale=Promise.withResolvers(),writing=Promise.withResolvers()
  const {$,api,render,select}=setup(t,{modelState:({id})=>id==='old'?stale.promise:{...state,agent:id},
    switchModel:()=>writing.promise})
  render({id:'old',at:1},{...data})
  render({id:'codex',at:1},{...data})
  await tick()
  stale.resolve({...state,agent:'old'})
  await tick()
  assert.match($('modelTrigger').textContent,/codex/)
  $('modelTrigger').click()
  await tick()
  select('modelName','b')
  const promise=$('modelApply').onclick(trusted)
  assert.equal(api.busy(),true)
  api.reset()
  render({id:'new',at:1},{...data})
  writing.resolve({...state,model:'b'})
  await promise
  assert.match($('modelTrigger').textContent,/new/)
  assert.equal(api.busy(),false)
  assert.equal(api.revision(),null)
})

test('the compact other-answer row uses its footer, and a disabled bridge keeps the normal reply intact',async t=>{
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
