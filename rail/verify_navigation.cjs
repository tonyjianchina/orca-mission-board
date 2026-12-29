// Replay only the generated factory with controlled dependencies. Expected
// outcomes below do not come from the renderer, generator or ticket messages.
const fs=require('node:fs')
const vm=require('node:vm')
const assert=require('node:assert/strict')
const path=require('node:path')
const fixture={open:'./open-existing-structured-session-Fixture.js',reveal:'start',inventory:'list',
  store:'s',workspace:'w',host:'h',tab:'t',frames:'f'}
function sample(b=fixture) {
  const code=fs.readFileSync(path.join(__dirname,'vendor/bridge.js'),'utf8').replace('./__MB_OPEN__.js',b.open)
    .replace('__MB_REVEAL__',b.reveal).replace('__MB_INVENTORY__',b.inventory).replace('GENERATION12','123456789abc')
  return ';const useLocalMissionBoardRail=((__mbStore,__mbActivateWorktree,__mbTabHost,__mbActivateTab,__mbFocusInput,__mbFrames,__mbRpc,__mbFeed,__mbPane)=>{'+
    code+'return useLocalMissionBoardRail})(s,w,h,t,null,f,null,null,null);'
}
function factory(source,b) {
  const start=source.lastIndexOf(';const useLocalMissionBoardRail=')
  const end=source.indexOf('return useLocalMissionBoardRail})(',start)
  assert(start>=0 && end>start)
  const body=source.slice(start,end)
  const imp='import('+JSON.stringify(b.open)+')'
  assert.equal(body.split(imp).length,2)
  assert(body.includes('.'+b.reveal+'(') && body.includes('.'+b.inventory+'.refresh('))
  return body.replace(imp,'load()')+'return {selectBoardTask,navigateBoardTask}});useLocalMissionBoardRail'
}
const cases=[
  ['local','opened'],['stable','opened-local'],['receipt','opened'],['stale','opened-local'],
  ['wrong host','opened-local'],['wrong worktree','opened-local'],['wrong session','opened-local'],
  ['override','overridden'],['user','cancelled'],['cancel and override','cancelled'],
  ['duplicate','ambiguous'],['bad tab','failed'],['cold local','opened'],['cold hint','opened-local'],
  ['cold no hint','opened-local'],['gone','gone'],['workspace-missing','missing'],
  ['host-cannot-open','unsupported'],['unreachable','unreachable'],['ambiguous','ambiguous'],
  ['wrong reveal','failed'],['empty','tab-missing'],['slow import','timeout'],['slow reveal','timeout'],
  ['slow refresh','timeout'],['moved','cancelled'],['cancelled failure','cancelled'],['exception','failed']
]
async function verify(source=sample(),b=fixture) {
  const {pairedNavigation}=await import('../navigation-tickets.mjs')
  const code=factory(source,b)
  let count=0,assertions=0
  const eq=(a,b,label)=>{assert.equal(a,b,label);assertions++}
  for(const [name,expected] of cases) {
    const local=name.includes('local'),host=local?'local':'peer'
    const tab={id:'T',worktreeId:'W',entityId:'S',executionHostId:local?'local':'runtime:peer',
      groupId:'g',contentType:'agent-session'}
    const cold=cases.findIndex(c=>c[0]===name)>=12
    const tabs=cold?[]:[tab]
    if(name==='duplicate') tabs.push({...tab,id:'extra'})
    const state={unifiedTabsByWorktree:{W:tabs},getActiveTab(){return this.active},
      focusGroup(){},setActiveTabType(){},activateTab(){this.active=tab}}
    const frames=new Map([['peer:W',{snapshotVersion:1,activeSessionId:'S'}]])
    let now=5000,cancelled=false,reveals=0,activations=0
    const hang=()=>new Promise(()=>{})
    const deps={
      [b.reveal]:async arg=>{
        reveals++
        eq(arg.sessionId,'S',name)
        eq(arg.target.kind,local?'local':'environment',name)
        if(name==='slow reveal')return hang()
        if(name==='moved')state.activeWorktreeId='different'
        if(name==='cancelled failure')cancelled=true
        if(name==='exception'||cancelled)throw Error()
        if(['gone','host-cannot-open'].includes(name))return name
        if(['workspace-missing','unreachable','ambiguous'].includes(name))return {reason:name}
        return {worktreeId:'W',sessionId:name==='wrong reveal'?'X':'S'}
      },
      [b.inventory]:{refresh:async()=>{
        if(name==='slow refresh')return hang()
        if(name!=='empty') tabs.push(tab)
      }}
    }
    const globals={Date:{now:()=>now},load:()=>name==='slow import'?hang():Promise.resolve(deps),
      window:{addEventListener(){},removeEventListener(){}},document:{visibilityState:'visible'},
      setTimeout(fn,ms){
        now+=ms
        if(state.active) {
          if(['receipt','wrong host','wrong worktree','wrong session','override','cancel and override'].includes(name))
            frames.set(name==='wrong host'?'other:W':name==='wrong worktree'?'peer:other':'peer:W',
              {snapshotVersion:2,updatedAt:now,activeSessionId:name==='wrong session'?'other':'S'})
          if(name.includes('override'))state.active={id:'other'}
          if(name==='user'||name==='cancel and override')cancelled=true
        }
        queueMicrotask(fn)
      }}
    const api=vm.runInNewContext(code,globals)({getState:()=>state},(id,options)=>{
      state.activeWorktreeId=id
      state.activeWorkspaceExecutionHostId=options.executionHostId
      return true
    },(_,t)=>t.executionHostId,()=>{
      activations++
      state.active=name==='bad tab'?{id:'wrong'}:tab
      return true
    },null,frames)
    const request={host,worktree:name==='cold no hint'?null:'W',session:'S',requestStartedAt:now}
    const result=await api.selectBoardTask(request,()=>!cancelled)
    eq(result,expected,name)
    eq(reveals<=1,true,name)
    if(['timeout','gone','missing','unsupported','unreachable','ambiguous','tab-missing'].includes(expected))
      eq(activations,0,name)
    if(name==='local') {
      let claim,finish
      const tickets=pairedNavigation({panels:{handle:(_,h)=>claim=h},commands:{register:(_,h)=>finish=h},
        host:{call:async()=>{}}})
      const panel={id:'here',surface:'panel'}
      const {ticket}=tickets.open(host,{id:'W',session:'S'},panel)
      eq(claim({token:ticket},{panel:{id:'there'}}),null)
      await api.navigateBoardTask({readPanelEntry:async()=>({sessionToken:'x'}),
        panelAction:async({params})=>({ok:true,value:{output:claim(params.input,{panel})}}),
        invokeCommand:async({args})=>finish(args)},'local.mission-board',ticket,()=>true)
      eq(await tickets.result(ticket),'已打开原会话')
      count++
    }
    count++
  }
  // Real ticket, two windows. After reveal, only the owning window has a tab.
  for(const [name,expected] of [
    ['workspace','opened-owner'],['split','opened-owner'],['return to main','opened-owner'],
    ['other host','tab-missing'],['other session','tab-missing'],['self','tab-missing'],
    ['no owner api','tab-missing'],['refused','failed'],['early blur','cancelled'],
    ['user input','cancelled'],['lookup failed','tab-missing'],['remote','opened-owner'],
    ['two owners','ambiguous'],['local after refresh','opened'],
    ['legacy tab','opened-owner'],['session takes precedence','tab-missing'],
    ['split in sender','tab-missing'],['owner exception','failed'],['malformed reply','failed'],
    ['slow owner','timeout'],['slow switch','timeout'],['disposed','cancelled'],
    ['wrong revealed session','failed'],['editor link','opened-owner'],
    ['runtime ID in split','opened-owner'],['opaque split ID','opened-owner'],
    ['no split inventory','tab-missing'],['wrong split window','tab-missing'],
    ['duplicate split entries','ambiguous'],['split inventory cancelled','cancelled'],
    ['split moved here','opened']
  ]) {
    const host=name==='remote'?'peer A':'local',hostId=host==='local'?'local':'runtime:peer%20A'
    const id=hostId+'|W',key=name==='return to main'?'detached':'main'
    const ownerByWorkspace={},splitByWorkspace={}
    const split=session=>({windowKey:'detached',agentSessionIds:[session],tabIds:['structured-agent-session-'+session]})
    const opaque=['opaque split ID','no split inventory','wrong split window','duplicate split entries',
      'split inventory cancelled','split moved here'].includes(name)
    const targetTab=opaque?'custom-id':name==='runtime ID in split'?'agent-session:S':'structured-agent-session-S'
    if(name==='split'||opaque||name==='runtime ID in split')
      splitByWorkspace[id]=[{...split('S'),tabIds:['editor',targetTab]}]
    else if(name==='legacy tab') splitByWorkspace[id]=[{windowKey:'detached',tabIds:['structured-agent-session-S']}]
    else if(name==='session takes precedence') splitByWorkspace[id]=[{...split('X'),tabIds:['agent-session:S']}]
    else if(name==='split in sender') {
      ownerByWorkspace[id]='detached'
      splitByWorkspace[id]=[{...split('S'),windowKey:'main'}]
    }
    else if(name==='two owners') splitByWorkspace[id]=[split('S'),{...split('S'),windowKey:'second'}]
    else if(name==='other session') splitByWorkspace[id]=[split('X')]
    else if(name==='other host') ownerByWorkspace['runtime:other|W']='detached'
    else if(name!=='return to main') ownerByWorkspace[id]=name==='self'?key:'detached'
    let live=true,clock=Date.now(),selectedTab='editor'
    const hang=()=>new Promise(()=>{})
    const events={},calls=[],doc={visibilityState:'visible'}
    const win={addEventListener(k,fn){events[k]=fn},removeEventListener(k){delete events[k]}}
    const blur=()=>events.blur({type:'blur',target:win})
    if(name!=='no owner api') win.api={ownership:{windowKey:key,get:async()=>{
      if(name==='slow owner') return hang()
      if(name==='disposed') live=false
      if(name==='lookup failed') throw Error('unavailable')
      if(name==='early blur') blur()
      return {ownerByWorkspace,splitByWorkspace,claims:[]}
    },listOtherWindowTabs:name==='no split inventory'?undefined:async()=>{
      if(name==='split inventory cancelled')blur()
      if(name==='split moved here')loadHere()
      const tab={hostId,workspaceKey:'W',windowKey:'detached',contentType:'agent-session',entityId:'S',tabId:targetTab}
      const others=[{...tab,hostId:'other'},{...tab,workspaceKey:'other'},{...tab,entityId:'other'},
        {...tab,contentType:'editor'},{...tab,windowKey:'other'},{...tab,tabId:'outside'}]
      if(name!=='wrong split window')others.push(tab)
      if(name==='duplicate split entries')others.push(tab)
      return others
    },select:async(ref,opts)=>{
      calls.push([ref.hostId,ref.workspaceKey,opts.tabId,opts.focus])
      if(name==='owner exception') throw Error('closed')
      if(name==='malformed reply') return {ok:1}
      if(name==='slow switch') return hang()
      if(name==='refused') return {ok:false}
      // 1.4.324 focuses the window and returns ok even if the exact tab ID
      // lookup fails. The user must leave the previously selected editor.
      if(opts.tabId===targetTab)selectedTab=targetTab
      if(name==='user input') events.keydown({type:'keydown'})
      blur()
      doc.visibilityState='hidden'
      events.visibilitychange({type:'visibilitychange'})
      return {ok:true}
    }}}
    const state={unifiedTabsByWorktree:{},getActiveTab(){return this.active}}
    const loadHere=()=>{state.unifiedTabsByWorktree.W=[
      {id:'T',worktreeId:'W',entityId:'S',contentType:'agent-session',executionHostId:'local'}]}
    const deps={[b.reveal]:async()=>({sessionId:name==='wrong revealed session'?'X':'S',worktreeId:'W'}),[b.inventory]:{refresh:async()=>{
      if(name==='local after refresh')loadHere()
    }}}
    const globals={window:win,document:doc,load:async()=>deps,Date:{now:()=>clock},
      setTimeout(fn,ms){clock+=ms;queueMicrotask(fn)}}
    let activated=0,claim,finish,result
    const api=vm.runInNewContext(code,globals)({getState:()=>state},id=>{
      activated++;state.activeWorktreeId=id;return true
    },(_,t)=>t.executionHostId,()=>{state.active=state.unifiedTabsByWorktree.W[0];return true},null,new Map)
    const panel={id:'source',surface:name==='editor link'?'editor':'panel'}
    const tickets=pairedNavigation({panels:{handle:(_,h)=>claim=h},commands:{register:(_,h)=>finish=h},
      host:{call:async()=>{}}})
    const {ticket}=tickets.open(host,{id:name==='editor link'?null:'stale',session:'S'},panel)
    const entry=panel.surface==='editor'?'readCustomEditorEntry':'readPanelEntry'
    await api.navigateBoardTask({[entry]:async()=>({sessionToken:'x'}),
      panelAction:async({params})=>({ok:true,value:{output:claim(params.input,{panel})}}),
      invokeCommand:async({args})=>{result=args.result;finish(args)}},'local.mission-board',ticket,()=>live)
    eq(result,expected,name)
    const sent=expected==='opened-owner'||['refused','user input','owner exception','malformed reply','slow switch'].includes(name)
    if(expected==='opened-owner')eq(selectedTab,targetTab,name+' selected chat')
    eq(JSON.stringify(calls),JSON.stringify(sent?[[hostId,'W',targetTab,true]]:[]),name)
    eq(activated,expected==='opened'?1:0,name)
    eq(Object.keys(events).length,0,name)
    if(expected==='opened-owner')eq(await tickets.result(ticket),'已请求切换到原会话所在窗口',name)
    count++
  }
  return {cases:count,assertions}
}
module.exports={verify,factory,sample}
if(require.main===module) {
  const file=process.argv[2]
  verify(file?fs.readFileSync(file,'utf8'):undefined,file?JSON.parse(fs.readFileSync(process.argv[3])).bindings:undefined)
    .then(r=>console.log(JSON.stringify(r))).catch(e=>{console.error(e.stack);process.exitCode=1})
}
