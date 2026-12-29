import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {createRequire} from 'node:module'
import {setImmediate as tick} from 'node:timers/promises'

const {nativePicker}=createRequire(import.meta.url)('./vendor/analyzer.cjs')
const chunk=prefix=>'./'+prefix+'-TEST.js'
const composer=`
import {x as D} from "./AgentLaunchPickerDropdown-TEST.js"
import {y as catalog} from "./use-new-tab-agent-menu-rows-TEST.js"
import {z as agents} from "./useDetectedAgents-TEST.js"
function rows(){const menu=catalog(work,true,detection);return agents(work,menu,!0,agent)}
function picker(){return runtime.jsx(D,{variant:"switcher",entries,value,agent,draftScope,onPick,onClose,
  browseOnTab,selectAgentOnTab,flatModelList,inPopover,effortDefault,onPaneChange})}`
function discover(source,exports='x,y,z') {
  return nativePicker(chunk,file=>file===chunk('NativeChatComposer')?source:
    'const x=1,y=2,z=3;export{'+exports+'}')
}

test('follow the composer imports, including renamed exports, and reject incompatible switchers',()=>{
  const result=discover(composer)
  assert.deepEqual(result.dropdown,{file:chunk('AgentLaunchPickerDropdown'),symbol:'x'})
  assert.deepEqual(result.menu,{file:chunk('use-new-tab-agent-menu-rows'),symbol:'y'})
  assert.deepEqual(result.entries,{file:chunk('useDetectedAgents'),symbol:'z'})
  for (const source of [composer.replace('switcher','launcher'),composer.replace('onPick','onAccept'),
    composer.replace('catalog(work,true','catalog(work,false'),composer.replace('function picker()','function picker(D)'),
    composer+'\nruntime.jsx(D,{variant:"switcher"})']) assert.throws(()=>discover(source))
  assert.throws(()=>discover(composer,'x,y'))
})

const source=readFileSync(new URL('./vendor/bridge.js',import.meta.url),'utf8')
  .replace(/import\("\.\/(__MB_\w+__)\.js"\)/g,'modules')
const model={placeholderCount:2}
const chat={surfaces:['terminal','chat'],defaultSurface:'terminal',catalog:{models:[
  {id:'b',chatEfforts:[{value:'high'}],serviceTiers:[{value:'priority'}]}, {id:'c'}
]}}
const guest='orca://board'
const frame={src:guest,clientWidth:600,getBoundingClientRect:()=>({left:30,top:100,width:600})}
const value={agent:'one',surface:'chat',choices:{model:'a',options:{effort:'high',serviceTier:'priority'}}}
const job={host:'local',worktreeId:'work',agent:'one',guest,value,anchor:{right:250,top:320,bottom:340,width:300}}
async function open(overrides={},frames=[frame]) {
  const calls=[],state=[]
  let node,timer,current=true,index
  const React={Component:class {},useState(initial){
    const i=index++
    if (!(i in state)) state[i]=initial
    return [state[i],v=>{state[i]=v}]
  }}
  const jsx=(type,props)=>({type,props})
  const run=runInNewContext(source+'\nopenModelPicker',{
    modules:{__MB_DROPDOWN__:'native',__MB_MENU__:(...args)=>{calls.push(args);return {model}},
      __MB_ENTRIES__:(...args)=>{calls.push(args);return [{surfaces:['terminal']},chat]}},
    document:{querySelectorAll:()=>frames},setTimeout:fn=>(timer=fn),clearTimeout:()=>{timer=null}
  })
  const result=run(React,{jsx},v=>{node=v},{...job,deadline:Date.now()+90000,...overrides},()=>current)
  await tick()
  return {calls,result:result.then(v=>structuredClone(v)),get mounted(){return !!node},
    invalidate(){current=false},timeout(){timer()},unmount(){new node.type().componentWillUnmount()},
    render(){
      index=0
      const dialog=new node.type().render().type()
      assert.equal(dialog.type,'dialog')
      assert.equal(dialog.props.children.type,'native')
      return {style:dialog.props.style,menu:dialog.props.children.props}
    }}
}

test('native chat choices preserve compatible effort and speed and exclude launcher fields',async()=>{
  const p=await open()
  const {menu,style}=p.render()
  assert.deepEqual(structuredClone(p.calls),[['work',true,{kind:'local',worktreeId:'work'}],['work',model,true,'one']])
  assert.equal(menu.variant,'switcher')
  assert.equal(menu.entries.length,1)
  assert.equal(menu.entries[0].defaultSurface,'chat')
  assert.match(style.left,/530px/)
  assert.match(style.top,/440px/)
  menu.onPick('one',{choices:{model:'b',options:{permissionMode:'ignore',argv:['private']}}},chat)
  const draft=p.render().menu.value
  assert.deepEqual(structuredClone(draft.choices),{model:'b',options:{effort:'high',serviceTier:'priority'}})
  p.render().menu.onClose()
  assert.deepEqual(await p.result,{pick:{agent:'one',model:'b',effort:'high',serviceTier:'priority'}})
  assert.equal(p.mounted,false)
})

test('use the paired host inventory and do not carry options to an incompatible model or agent',async()=>{
  const p=await open({host:'home'},[frame,frame])
  const {menu,style}=p.render()
  assert.equal(style.margin,'auto')
  assert.deepEqual(structuredClone(p.calls),[[{workspace:{kind:'floating',runtimeEnvironmentId:'home'}},true,
    {kind:'runtime',environmentId:'home',worktreeId:'work'}],[undefined,model,true,'one']])
  menu.onPick('one',{choices:{model:'c'}},chat)
  assert.deepEqual(structuredClone(p.render().menu.value.choices.options),{})
  menu.onPick('two',{choices:{model:'b'}},chat)
  menu.onClose()
  assert.deepEqual(await p.result,{pick:{agent:'two',model:'b'}})
})

test('closing untouched returns no selection and expiry, disposal or unmount discards a pick',async()=>{
  const dismissed=await open()
  dismissed.render().menu.onClose()
  assert.deepEqual(await dismissed.result,{pick:null})
  for (const end of [p=>p.timeout(),p=>p.unmount(),p=>{p.invalidate();p.render().menu.onClose()}]) {
    const p=await open()
    p.render().menu.onPick('one',{choices:{model:'b'}},chat)
    end(p)
    assert.deepEqual(await p.result,{error:'offline'})
    assert.equal(p.mounted,false)
  }
})
