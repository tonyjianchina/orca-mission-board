import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {JSDOM} from 'jsdom'
import {registerPanelWidths} from '../worker.mjs'
import {setupSidebars} from './sidebar.js'

function handlers(storage,post=()=>{}) {
  const calls = new Map()
  registerPanelWidths({storage,panels:{handle:(key,fn)=>calls.set(key,fn),post}},fn=>fn())
  return (key,width)=>calls.get(key)(width)
}

function board(t,request) {
  const {window} = new JSDOM(readFileSync(new URL('./index.html',import.meta.url),'utf8'))
  const {document} = window
  globalThis.window = window
  globalThis.document = document
  t.after(()=>{window.close();delete globalThis.window;delete globalThis.document})
  const drawer = document.getElementById('drawer')
  const grip = document.getElementById('drawerGrip')
  drawer.hidden = false
  Object.defineProperty(drawer,'offsetWidth',{get:()=>parseInt(drawer.style.getPropertyValue('--drawer-width')) || 416})
  grip.setPointerCapture = grip.releasePointerCapture = ()=>{}
  grip.hasPointerCapture = ()=>true
  const control = setupSidebars(request,assert.fail)
  const press = key=>{
    const event = new window.KeyboardEvent('keydown',{key,cancelable:true,bubbles:true})
    grip.dispatchEvent(event)
    return event.defaultPrevented
  }
  function resize(width) {
    window.innerWidth = width
    window.dispatchEvent(new window.Event('resize'))
  }
  return {drawer,grip,press,resize,control}
}

const pointer = clientX=>({isPrimary:true,button:0,pointerId:7,clientX,preventDefault(){}})
const tick = ()=>new Promise(resolve=>setImmediate(resolve))

test('右栏向左拖动变宽，只在松开时保存，重新加载仍生效且不修改左栏',async t=>{
  const storage = new Map([['sidebarWidth',214]])
  const events = []
  const {drawer,grip,resize} = board(t,handlers(storage,(...args)=>events.push(args)))
  await tick()
  grip.onpointerdown(pointer(600))
  grip.onpointermove(pointer(480))
  assert.equal(drawer.offsetWidth,536)
  assert.equal(storage.has('drawerWidth'),false)
  grip.onpointerup(pointer(480))
  await tick()
  assert.deepEqual(events,[['drawer-width',536]])
  const request = handlers(storage)
  assert.equal(await request('drawerWidth'),536)
  assert.equal(await request('sidebarWidth'),214)
  resize(400)
  assert.equal(drawer.offsetWidth,368)
  assert.equal(grip.getAttribute('aria-valuenow'),'368')
  resize(1200)
  assert.equal(drawer.offsetWidth,536)
  assert.equal(events.length,1)
})

test('恢复宽度、拖动取消、键盘微调和双击恢复自适应宽度',async t=>{
  const storage = new Map([['drawerWidth',610]])
  const {drawer,grip,press,control} = board(t,handlers(storage))
  await tick()
  assert.equal(drawer.offsetWidth,610)
  grip.onpointerdown(pointer(200))
  grip.onpointermove(pointer(900))
  assert.equal(drawer.offsetWidth,280)
  assert.equal(press('Escape'),true)
  assert.equal(drawer.offsetWidth,610)
  grip.onpointerup(pointer(900))
  assert.equal(press('ArrowLeft'),true)
  assert.equal(drawer.offsetWidth,618)
  assert.equal(press('ArrowRight'),true)
  assert.equal(drawer.offsetWidth,610)
  control.sync(550)
  assert.equal(drawer.offsetWidth,550)
  grip.ondblclick()
  assert.equal(drawer.style.getPropertyValue('--drawer-width'),'')
  assert.equal(storage.get('drawerWidth'),0)
})

test('迟到的初始宽度不覆盖新调整，非法宽度不会写入存储',async t=>{
  const storage = new Map()
  const request = handlers(storage)
  let complete
  const {drawer,press} = board(t,(name,width)=>name==='drawerWidth' && width==null
    ? new Promise(resolve=>{complete=resolve}) : request(name,width))
  press('ArrowLeft')
  complete(720)
  await tick()
  assert.equal(drawer.offsetWidth,424)
  for (const value of [-1,1.5,'600',NaN]) await assert.rejects(request('drawerWidth',value),/宽度无效/)
  assert.equal(storage.get('drawerWidth'),424)
  await assert.rejects(request('sidebarWidth',0),/宽度无效/)
})
