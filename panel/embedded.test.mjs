import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {JSDOM} from 'jsdom'
import {railControls} from './rail.js'

test('左侧入口统一启用嵌入与升级恢复，保留单次授权和撤销',async t=>{
  const {window}=new JSDOM(readFileSync(new URL('./index.html',import.meta.url),'utf8'))
  globalThis.document=window.document
  t.after(()=>{ delete globalThis.document; window.close() })
  const $=id=>document.getElementById(id)
  const calls=[]
  const initial={hash:'A',active:false,qualified:true,state:'factory',generation:1}
  const display=railControls(async (name,input)=>{
    assert.equal(name,'railChange')
    calls.push(input)
    return {...initial,changed:true}
  })
  display(initial)
  assert.equal($('residentToggle'),null)
  assert.ok($('railOffer').hidden)
  $('railToggle').click()
  assert.match($('railNote').textContent,/严格签名校验将失败/)
  assert.match($('railConfirm').textContent,/安装左侧入口并在升级后自动恢复/)
  assert.equal($('railOnce').textContent,'仅启用本构建')
  $('railClose').click()
  await $('railConfirm').onclick()
  assert.deepEqual(calls,[])
  $('railToggle').click()
  await Promise.all([$('railConfirm').onclick(),$('railConfirm').onclick()])
  assert.deepEqual(calls,[{action:'enable-auto',confirm:true,hash:'A',generation:1,clearDisabled:true}])
  display({...initial,active:true,scope:'auto-heal-mac',hash:'B'})
  $('railToggle').click()
  assert.match($('railNote').textContent,/本机升级自动恢复已开启/)
  await $('railConfirm').onclick()
  assert.equal(calls[1].action,'revoke-revert')
})
