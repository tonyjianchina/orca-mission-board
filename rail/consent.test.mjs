import {test} from 'node:test'
import assert from 'node:assert/strict'
import {railController} from './lifecycle.mjs'
import {standardTarget,navigate} from '../actions.mjs'

test('every startup is read-only, including upgrades and unavailable helpers',async()=>{
  for (const state of ['present','available',null]) {
    const calls = []
    const rail = railController(async mode=>{
      calls.push(mode)
      if (!state) throw Error()
      return {hash:'old',state}
    })
    assert.equal((await rail.status()).active,state==='present')
    for (const input of [null,{}, {action:'enable',hash:'old'}, {action:'enable',confirm:true,hash:'other'}]) {
      await assert.rejects(rail.change(input))
    }
    assert.deepEqual(calls,['audit'])
  }
})

test('a click can change one exact build once and can be undone',async()=>{
  const calls = []
  const rail = railController(async (mode,hash)=>{
    calls.push([mode,hash])
    return mode==='enable'?{state:'present',hash:'B'}:{state:'available',hash:'A'}
  })
  const confirm = {action:'enable',hash:'A',confirm:true}
  const results = await Promise.allSettled([rail.change(confirm),rail.change(confirm)])
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1)
  await assert.rejects(rail.change(confirm))
  assert.equal((await rail.status()).active,true)
  await rail.change({action:'revert',hash:'B',confirm:true})
  assert.equal((await rail.status()).active,false)
  assert.deepEqual(calls,[['audit',undefined],['enable','A'],['revert','B']])
})

test('no bridge needed for a Bot chat or owning workspace', async()=>{
  const calls = []
  const run = async (host,args)=>calls.push([host,args])
  for (const dest of [{kind:'session',id:'repo::main',session:'s'},{kind:'chat',bot:'bot',id:'folder:b',session:'s'}]) {
    await navigate(null,{host:'peer',jump:standardTarget(dest)},null,run)
  }
  assert.deepEqual(calls,[['peer',['worktree','activate','--worktree','id:repo::main']],
    ['peer',['bot','chats','open','s','--bot','bot','--focus']]])
  assert.equal(standardTarget({kind:'session',session:'s'}),null)
})
