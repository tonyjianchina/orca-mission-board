import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {setTimeout as delay} from 'node:timers/promises'
import {JSDOM} from 'jsdom'
import {summary} from '../model.mjs'

function setupPanel(t) {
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

  return window
}

test('刷新时保留未变的卡片与焦点，详情过期后仍按最新目标跳转并锁定旧回复',async t=>{
  const window=setupPanel(t)
  const host = {id:'10000000-0000-4000-8000-000000000001',name:'公司'}
  const row = {id:host.id+'/agent/a',host:host.id,lane:'done',at:Date.now(),title:'已完成',
    source:'project',owner:'看板',canReply:true,jump:{kind:'session',session:'a'}}
  const detail = {at:row.at,revision:null,lane:row.lane,target:'session',choices:[],receipts:{},
    children:[{title:'子任务',jump:true}]}
  const events = new Map()
  const jumps = []
  const copies = []
  const visibility = []
  const problems = []
  window.orca = {plugin:{
    on:(name,fn)=>events.set(name,fn),
    async request(name,input) {
      if (name==='visibility') visibility.push(input)
      if (name==='snapshot') return summary({hosts:[host],rows:[row],at:Date.now(),problems},{[row.id]:row.at})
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
  // A visible board polls every four seconds, including when nothing
  // changed. A press or a keyboard action can straddle that completion.
  const title=document.querySelector('.card .title')
  const direct=document.querySelector('.card .go')
  const lane=document.querySelector('.lane.done .lane-title')
  assert.ok(title && direct && lane)
  title.focus()
  const lostFocus=[]
  title.addEventListener('blur',()=>lostFocus.push('blur'))
  await events.get('updated')()
  assert.equal(document.querySelector('.card .title')===title,true,'unchanged refresh replaced the current card')
  assert.equal(document.querySelector('.card .go')===direct,true)
  assert.equal(document.querySelector('.lane.done .lane-title')===lane,true)
  assert.equal(document.activeElement===title,true)
  assert.deepEqual(lostFocus,[])

  const clock=t.mock.method(Date,'now',()=>row.at+65_000)
  await events.get('updated')()
  assert.equal(document.querySelector('.card time').textContent,'1分')
  assert.equal(document.querySelector('.card .title')===title,true)
  clock.mock.restore()
  row.title='更新后的卡片'
  await events.get('updated')()
  assert.equal(document.querySelector('.card .title').textContent,row.title)
  assert.equal(title.isConnected,false)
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

  // Connectivity can change independently of the task list.
  const stillOpen=document.querySelector('.card .title')
  problems.push({label:'来源',code:'offline'})
  await events.get('updated')()
  assert.equal(document.querySelector('.card .title')===stillOpen,true)
  assert.equal($('reply').readOnly,true)
  assert.equal($('send').disabled,true)
  assert.match($('issues').textContent,/offline/)
  problems.length=0
  await events.get('updated')()
  assert.equal($('issues').hidden,true)
  assert.equal($('reply').value,'草稿')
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
  assert.deepEqual(jumps,[{id:row.id}])

  await openCard()
  assert.match($('context').textContent,/任务已变化/)
  assert.equal($('jump').hidden,false)
  assert.equal($('jump').textContent,'配对主机 · 原会话 ↗')

  row.jump = {kind:'chat',bot:'bot-1',session:'a'}
  await events.get('updated')()
  assert.equal($('jump').textContent,'配对主机 · 原会话 ↗')
  assert.equal(document.getElementById('conversation'),null)
  await $('jump').onclick()
  assert.equal(jumps.length,2)
  // Isolated editors can deny clipboard access. Verify the native fallback,
  // its independent title control, and that pasting alone does not navigate.
  assert.equal($('copySession').hidden,true)
  const session = '20000000-0000-4000-8000-000000000002'
  row.jump = {kind:'chat',bot:'bot-1',session}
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
  assert.deepEqual(jumps[2],{link})
  assert.equal($('openSession').hidden,true)
  assert.equal(search.value,'')
  row.jump = null
  await events.get('updated')()
  assert.equal($('jump').hidden,true)
  assert.equal($('copySession').hidden,true)
  assert.equal($('copySession').onclick,null)
})

test('连续阅读按任务保留顺序，更新、重读、加载失败和移出列表都不阻断切换',async t=>{
  const window=setupPanel(t)
  const host={id:'local',name:'本机'}
  const now=Date.now()
  const [a,b,c,d]=['A','B','C','D'].map((title,i)=>({
    id:'local/agent/'+title,host:host.id,title,lane:'done',roundId:title,at:now-i,source:'project',owner:'看板',canReply:true
  }))
  let rows=[a,b,c],pending
  const seen={},events=new Map()
  window.orca={plugin:{
    on:(name,fn)=>events.set(name,fn),
    async request(name,input) {
      if (name==='snapshot') return summary({hosts:[host],rows,at:Date.now(),problems:[]},seen)
      if (name==='mark') for (const {id,at} of input.rows) seen[id]=at
      if (name==='detail') {
        if (pending) return pending.promise
        const row=rows.find(r=>r.id===input.id)
        return {at:row.at,lane:row.lane,roundId:row.roundId,revision:null,choices:[],receipts:{}}
      }
    }
  }}
  await import('./board.js?reading-test')
  const $=id=>document.getElementById(id)
  const refresh=()=>events.get('updated')()
  const arrow=key=>document.body.dispatchEvent(new window.KeyboardEvent('keydown',{key,bubbles:true}))
  function check(title,position) {
    assert.equal($('title').textContent,title)
    assert.equal($('reading').hidden,false)
    assert.equal($('position').textContent,position)
  }
  document.querySelectorAll('.card .title')[1].click()
  for (let i=0;i<200 && !seen[b.id];i++) await delay(5)
  assert.equal(seen[b.id],b.at)
  check('B','2 / 3')
  b.at=now+1
  c.at=now+2
  rows=[d,c,b,a]
  await refresh()
  check('B','2 / 3')
  assert.equal($('reply').readOnly,true)
  assert.notEqual(seen[b.id],b.at)
  const review=$('feedback').querySelector('.review')
  review.focus()
  await refresh()
  assert.ok(document.activeElement===review)
  review.click()
  await delay(0)
  check('B','2 / 3')
  assert.equal(seen[b.id],b.at)
  assert.equal($('reply').readOnly,false)

  pending=Promise.withResolvers()
  $('nextResult').click()
  check('C','3 / 3')
  assert.ok($('nextResult').disabled)
  pending.reject(new Error('离线'))
  pending=null
  await delay(0)
  assert.match($('context').textContent,/离线/)
  assert.equal(seen[c.id],undefined)
  arrow('ArrowLeft')
  await delay(0)
  check('B','2 / 3')
  // A slow response after two rapid steps must not replace the selected result.
  pending=Promise.withResolvers()
  arrow('ArrowRight')
  check('C','3 / 3')
  const slow=pending
  pending=null
  arrow('ArrowLeft')
  slow.resolve({at:c.at,lane:c.lane,roundId:c.roundId,revision:null,choices:[],receipts:{}})
  await delay(0)
  check('B','2 / 3')
  assert.equal(seen[c.id],undefined)
  b.lane='running'
  b.roundId=null
  await refresh()
  check('B','2 / 3')
  assert.ok($('reply').readOnly)
  assert.match($('feedback').textContent,/任务已转为进行中/)
  assert.equal($('feedback').querySelector('.review').textContent,'查看最新进展')
  $('feedback').querySelector('.review').click()
  await delay(0)
  check('B','2 / 3')
  assert.equal($('phase').textContent,'进行中')
  c.roundId='new C'
  await refresh()
  check('B','2 / 2')
  assert.ok($('nextResult').disabled)
  c.roundId='C'
  rows=[d,c,a]
  await refresh()
  check('B','2 / 3')
  arrow('ArrowRight')
  await delay(0)
  check('C','2 / 2')
  assert.equal(seen[c.id],c.at)
  $('prevResult').click()
  await delay(0)
  check('A','1 / 2')
  assert.ok($('prevResult').disabled)
  $('close').click()
  arrow('ArrowRight')
  assert.ok($('drawer').hidden)
})

test('新轮次与旧轮次时间相同，旧回执和迟到详情都不能标读新结果',async t=>{
  const window=setupPanel(t)
  const host={id:'local',name:'本机'}
  const rows=['A','B'].map((title,i)=>({id:title,title,host:'local',at:Date.now()-i,
    source:'project',owner:'看板',lane:'done',roundId:'old',canReply:true}))
  const marks=[],events=new Map(),late=Promise.withResolvers()
  window.orca={plugin:{
    on:(name,fn)=>events.set(name,fn),
    async request(name,input) {
      if (name==='snapshot') return summary({hosts:[host],rows,at:Date.now(),problems:[]},{})
      if (name==='mark') marks.push(...input.rows)
      if (name==='detail') {
        const row=rows.find(r=>r.id===input.id)
        const data={at:row.at,lane:row.lane,roundId:row.roundId,revision:null,choices:[],receipts:{manual:'accepted'}}
        if (row.id==='B') await late.promise
        return data
      }
    }
  }}
  await import('./board.js?new-round')
  const $=id=>document.getElementById(id)
  document.querySelector('.card .title').click()
  for (let i=0;i<200 && !marks.length;i++) await delay(5)
  assert.deepEqual(marks.map(r=>r.roundId),['old'])
  rows[0].roundId='new'
  await events.get('updated')()
  await delay(0)
  assert.match($('feedback').textContent,/有新的完成结果/)
  assert.ok($('reply').readOnly)
  $('nextResult').click()
  rows[1].roundId='new'
  await events.get('updated')()
  late.resolve()
  await delay(0)
  assert.equal(marks.length,1)
  assert.ok($('prevResult').disabled)
  assert.equal($('reading').hidden,false)
})

test('社区版隐藏活动栏与模型切换入口，过期草稿严格校验非空同会话、同轮、同修订且目标无草稿',async t=>{
  const window=setupPanel(t)
  const host={id:'local',name:'Test'}
  const session='10000000-0000-4000-8000-000000000001'
  const otherSession='10000000-0000-4000-8000-000000000002'
  let row={id:'local/agent/'+session,host:host.id,lane:'needs',at:Date.now(),roundId:'r1',title:'Task',
    source:'project',owner:'Board',canReply:true,jump:{kind:'chat',bot:'bot-1',session},
    question:{revision:'rev-1'}}
  const events=new Map(),sends=[]
  window.orca={plugin:{
    on:(key,fn)=>events.set(key,fn),
    async request(name,input) {
      if (name==='snapshot') return summary({hosts:[host],rows:[row],at:Date.now(),problems:[]},{})
      if (name==='detail') return {at:row.at,revision:row.question?.revision ?? null,version:null,lane:row.lane,
        roundId:row.roundId ?? null,target:'chat',choices:[],available:true,receipts:{}}
      if (name==='reply') {sends.push(input);return 'OK'}
    }
  }}
  await import('./board.js?draft-guard-test')
  const $=id=>document.getElementById(id)
  const trusted={isTrusted:true}
  assert.equal($('railToggle'),null)
  assert.equal($('railOffer'),null)
  assert.equal($('modelTrigger'),null)
  assert.equal($('modelOptions'),null)

  async function open() {
    document.querySelector('.card .title').click()
    for (let i=0;i<200 && $('compose').hidden;i++) await delay(5)
    assert.equal($('compose').hidden,false)
  }

  // 1. 正常场景：同轮、同非空 sessionLink、同修订、目标无草稿 -> 提供「重读并保留草稿」，重读不触发发送
  await open()
  $('reply').value='draft-1'
  $('reply').oninput()
  window.dispatchEvent(new window.Event('pagehide'))
  row={...row,at:row.at+1}
  assert.equal(await events.get('updated')(),false)
  window.dispatchEvent(new window.Event('pageshow'))
  for (let i=0;i<100 && !$('reply').readOnly;i++) await delay(5)
  assert.ok($('send').disabled && $('reply').readOnly)
  assert.equal($('feedback').querySelector('button').textContent,'重读并保留草稿')
  $('feedback').querySelector('button').click()
  await delay(10)
  assert.equal($('reply').value,'draft-1')
  assert.equal($('send').disabled,false)
  assert.deepEqual(sends,[])

  // 2. 目标键已有草稿时拒迁，防止覆写目标草稿
  const existingAt = row.at + 10
  row={...row,at:existingAt}
  await events.get('updated')()
  await open()
  $('reply').value='target-draft'
  $('reply').oninput()
  row={...row,at:existingAt-1}
  await events.get('updated')()
  await open()
  $('reply').value='source-draft'
  $('reply').oninput()
  row={...row,at:existingAt}
  await events.get('updated')()
  assert.equal($('feedback').querySelector('button'),null)
  assert.match($('feedback').textContent,/任务已更新，请重新打开详情/)
  await open()
  assert.equal($('reply').value,'target-draft')

  // 3. 跨会话、换轮、换题（revision 变化）、双空 sessionLink 均禁止迁移草稿
  for (const mutation of [
    {at:row.at+20,jump:{kind:'chat',bot:'bot-1',session:otherSession}},
    {at:row.at+30,roundId:'r2'},
    {at:row.at+40,question:{revision:'rev-2'}}
  ]) {
    const base = {id:'local/agent/'+session,host:host.id,lane:'needs',at:mutation.at-1,roundId:'r1',title:'Task',
      source:'project',owner:'Board',canReply:true,jump:{kind:'chat',bot:'bot-1',session},question:{revision:'rev-1'}}
    row=base
    await events.get('updated')()
    await open()
    $('reply').value='sensitive-draft'
    $('reply').oninput()
    row={...base,...mutation}
    await events.get('updated')()
    assert.equal($('feedback').querySelector('button'),null)
    assert.match($('feedback').textContent,/任务已更新，请重新打开详情/)
  }

  // 双空 sessionLink（例如缺少可编码会话链接的可回复行）也不允许自动迁移
  row={id:'local/agent/no-link',host:host.id,lane:'needs',at:Date.now()+100,roundId:null,title:'NoLink',
    source:'project',owner:'Board',canReply:true,jump:{kind:'workspace',id:'repo::/a'},question:{revision:null}}
  await events.get('updated')()
  await open()
  $('reply').value='no-link-draft'
  $('reply').oninput()
  row={...row,at:row.at+1}
  await events.get('updated')()
  assert.equal($('feedback').querySelector('button'),null)
  assert.match($('feedback').textContent,/任务已更新，请重新打开详情/)

  // 4. 恢复正常单次发送
  row={id:'local/agent/'+session,host:host.id,lane:'needs',at:Date.now()+200,roundId:'r3',title:'Task',
    source:'project',owner:'Board',canReply:true,jump:{kind:'chat',bot:'bot-1',session},question:{revision:'rev-3'}}
  await events.get('updated')()
  await open()
  $('reply').value='final-reply'
  $('reply').oninput()
  $('send').onclick(trusted)
  await delay(10)
  assert.equal(sends.length,1)
  assert.equal(sends[0].text,'final-reply')
})

for (const surface of ['panel','editor']) {
  test('共用 HTML 入口时按宿主实际位置显示宽屏按钮 · '+surface,async t=>{
    const window = setupPanel(t)
    const calls = []
    const events = new Map()
    // Orca may inject the editor API into both frames when they share an entry.
    window.orca = {
      document:{async get(){calls.push('document')}},
      plugin:{
        on:(name,fn)=>events.set(name,fn),
        async request(name) {
          if (name==='snapshot') return {...summary({hosts:[],rows:[],at:Date.now(),problems:[]},{}),surface}
          if (name==='wide') calls.push('wide')
        }
      }
    }
    await import('./board.js?surface='+surface)
    await delay(0)
    await events.get('updated')()
    const wide = document.getElementById('wide')
    assert.equal(wide.hidden,surface==='editor')
    if (surface==='panel') wide.click()
    assert.deepEqual(calls,surface==='panel'?['wide']:['document'])
  })
}

test('中文界面主对话卡片、tooltip 与右栏标题统一带 Bot 前缀，底部元数据不变且不误改非主对话',async t=>{
  const window=setupPanel(t)
  const host={id:'local',name:'本机'}
  const now=Date.now()
  const rows=[
    {id:'local/agent/opc',host:'local',lane:'done',at:now,source:'bot',botId:'opc',owner:'OPC 经营看板',title:'主对话',home:true},
    {id:'local/agent/yg',host:'local',lane:'done',at:now-1,source:'bot',botId:'yg',owner:'余光',title:'【余光】-主对话',home:true},
    {id:'local/agent/empty',host:'local',lane:'done',at:now-2,source:'bot',botId:'empty',owner:'   ',title:'主对话',home:true},
    {id:'local/agent/normal',host:'local',lane:'done',at:now-3,source:'bot',botId:'opc',owner:'OPC 经营看板',title:'整理周报'},
    {id:'local/item/bot-item',host:'local',lane:'done',at:now-4,source:'bot',botId:'opc',owner:'OPC 经营看板',title:'主对话',number:12},
    {id:'local/agent/proj',host:'local',lane:'done',at:now-5,source:'project',owner:'看板项目',title:'主对话'}
  ]
  const events=new Map()
  window.orca={plugin:{
    on:(name,fn)=>events.set(name,fn),
    async request(name,input) {
      if (name==='snapshot') return summary({hosts:[host],rows,at:now,problems:[]},{})
      if (name==='detail') {
        const row=rows.find(r=>r.id===input.id)
        return {at:row.at,lane:row.lane,roundId:row.roundId??null,revision:null,choices:[],receipts:{}}
      }
      if (name==='mark') return true
    }
  }}
  await import('./board.js?zh-home-title')
  await delay(0)
  const $=id=>document.getElementById(id)
  const cardById=id=>document.querySelector(`.card[data-row-id="${id}"]`)
  const opcTitle=cardById('local/agent/opc').querySelector('.title')
  assert.equal(opcTitle.textContent,'【OPC 经营看板】-主对话')
  assert.equal(opcTitle.title,'【OPC 经营看板】-主对话')
  assert.equal(cardById('local/agent/opc').querySelector('.host').textContent,'本机')
  assert.equal(cardById('local/agent/opc').querySelector('.owner').textContent,'OPC 经营看板')
  assert.equal(cardById('local/agent/yg').querySelector('.title').textContent,'【余光】-主对话')
  assert.equal(cardById('local/agent/empty').querySelector('.title').textContent,'主对话')
  assert.equal(cardById('local/agent/normal').querySelector('.title').textContent,'整理周报')
  assert.equal(cardById('local/item/bot-item').querySelector('.title').textContent,'主对话')
  assert.equal(cardById('local/agent/proj').querySelector('.title').textContent,'主对话')

  opcTitle.click()
  for (let i=0;i<200 && $('context').textContent==='正在读取…';i++) await delay(5)
  assert.equal($('title').textContent,'【OPC 经营看板】-主对话')
  assert.equal($('meta').textContent,'本机 · OPC 经营看板')
  await events.get('updated')()
  assert.equal($('title').textContent,'【OPC 经营看板】-主对话')
  $('close').click()
})
