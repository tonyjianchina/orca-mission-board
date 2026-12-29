import {test} from 'node:test'
import assert from 'node:assert/strict'
import {JSDOM} from 'jsdom'
import {readFileSync} from 'node:fs'

test('English UI, one explicit confirmation and optional undo',async t=>{
  const {window} = new JSDOM(readFileSync(new URL('./index.html',import.meta.url),'utf8'))
  window.orca = {locale:'en-GB'}
  Object.assign(globalThis,{window,document:window.document})
  t.after(()=>{window.close();delete globalThis.window;delete globalThis.document})
  const {translateShell} = await import('./locale.js')
  translateShell()
  const {railControls} = await import('./rail.js')
  const calls = []
  const display = railControls(async (name,input)=>{
    calls.push([name,input])
    if (name==='railChange') return {hash:'B',active:input.action==='enable',changed:true}
  })
  const $ = id=>document.getElementById(id)
  assert.equal($('brand').textContent,'Mission Board')
  assert.equal($('search').placeholder,'Search tasks, text or owners')
  display({hash:'A',active:false,qualified:true,state:'factory'})
  assert.ok($('railOffer').hidden)
  display({active:false})
  assert.ok($('railOffer').hidden && !$('railToggle').hidden)
  $('railToggle').click()
  assert.ok(!$('railOffer').hidden && $('railConfirm').hidden && !$('railRetry').hidden)
  display({state:'pending-recovery',transaction:'conflict-manual-recovery'})
  assert.ok($('railRecover').hidden && $('railRestore').hidden && !$('railRevoke').hidden)
  display({hash:'A',active:false,qualified:true,state:'factory'})
  assert.match($('railNote').textContent,/Orca.app/)
  assert.deepEqual(calls,[])
  await $('railClose').onclick()
  assert.deepEqual(calls,[])
  display({hash:'A',active:false,qualified:true,state:'factory'})
  assert.ok($('railOffer').hidden)
  $('railToggle').click()
  await Promise.all([$('railConfirm').onclick(),$('railConfirm').onclick()])
  assert.deepEqual(calls,[['railChange',{action:'enable',confirm:true,hash:'A',clearDisabled:true}]])
  $('railToggle').click()
  assert.equal($('railConfirm').textContent,'Revoke and restore')
  await $('railConfirm').onclick()
  assert.deepEqual(calls[1],['railChange',{action:'revoke-revert',confirm:true,hash:'B'}])
})
