import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {JSDOM} from 'jsdom'
import {residentControls} from './resident.js'
import {railControls} from './rail.js'

test('常驻图标必须确认一次，不触发旧补丁；权限提示支持重试和关闭',async t=>{
  const {window}=new JSDOM(readFileSync(new URL('./index.html',import.meta.url),'utf8'))
  globalThis.document=window.document
  t.after(()=>{ delete globalThis.document; window.close() })
  const $=id=>document.getElementById(id)
  const actions=[]
  const legacy=railControls(()=>{throw Error('unexpected legacy change')})
  const display=residentControls(async (name,args)=>{
    actions.push([name,args])
    return {enabled:args.enabled,state:!args.enabled?'off':actions.length===1?'permission':'visible'}
  })
  legacy({hash:'one',active:false})
  display({enabled:false,state:'off'})
  assert.ok($('railOffer').hidden && $('residentOffer').hidden)
  $('residentToggle').click()
  assert.match($('residentNote').textContent,/整个 Orca/)
  assert.equal($('residentConfirm').textContent,'确认开启')
  $('residentClose').click()
  await $('residentConfirm').onclick()
  assert.deepEqual(actions,[])
  assert.ok($('railOffer').hidden)
  $('residentToggle').click()
  legacy({hash:'A',active:false,qualified:true,state:'factory',error:true})
  assert.ok($('railOffer').hidden && !$('residentOffer').hidden)
  assert.match($('railToggle').textContent,/需处理/)
  legacy({hash:'A',active:false,qualified:true,state:'factory'})
  assert.doesNotMatch($('railToggle').textContent,/需处理/)
  await Promise.all([$('residentConfirm').onclick(),$('residentConfirm').onclick()])
  assert.equal(actions.length,1)
  assert.match($('residentNote').textContent,/辅助功能/)
  assert.equal($('residentRetry').hidden,false)
  await $('residentRetry').onclick()
  assert.match($('residentNote').textContent,/已显示/)
  assert.ok($('residentRetry').hidden)
  display({enabled:true,state:'existing'})
  assert.match($('residentNote').textContent,/接替/)
  $('railToggle').click()
  assert.ok($('residentOffer').hidden)
  assert.ok(!$('railOffer').hidden)
  assert.equal($('railConfirm').textContent,'启用精准跳转并在升级后自动恢复')
  assert.equal($('railOnce').textContent,'仅启用本构建')
  assert.match($('railNote').textContent,/严格签名校验将失败/)
  $('residentToggle').click()
  assert.ok($('railOffer').hidden)
  await $('residentConfirm').onclick()
  assert.deepEqual(actions,[true,true,false].map(enabled=>['residentChange',{confirm:true,enabled}]))
  assert.equal($('residentConfirm').textContent,'确认开启')
})
