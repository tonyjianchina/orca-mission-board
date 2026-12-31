import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {JSDOM} from 'jsdom'
import {setupFullEdition} from './full-edition.js'

function fixture(t) {
  const {window} = new JSDOM(readFileSync(new URL('./index.html',import.meta.url),'utf8'))
  globalThis.document = window.document
  t.after(()=>{ window.close(); delete globalThis.document })
  return document.getElementById('fullEdition')
}

test('the full edition offer stays hidden without a host opener',t=>{
  const button = fixture(t)
  setupFullEdition({},assert.fail)
  assert.ok(button.closest('[hidden]'))
  assert.equal(button.onclick,null)
})

test('the full edition link cannot navigate by itself or from a scripted click',t=>{
  const button = fixture(t)
  const calls = []
  const openExternal = url=>{calls.push(url);return {opened:true}}
  setupFullEdition({shell:{openExternal}},assert.fail)
  assert.equal(button.closest('[hidden]'),null)
  assert.equal(button.type,'button')
  assert.equal(button.hasAttribute('href'),false)
  assert.equal(button.closest('a,form'),null)
  assert.equal(document.getElementById(button.getAttribute('aria-describedby')).role,'tooltip')
  assert.ok(button.closest('.brand-line').contains(document.getElementById('brand')))
  button.focus()
  button.click()
  assert.deepEqual(calls,[])
})
