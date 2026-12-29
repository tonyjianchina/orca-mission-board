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
  return {cases:count,assertions}
}
module.exports={verify,factory,sample}
if(require.main===module) {
  const file=process.argv[2]
  verify(file?fs.readFileSync(file,'utf8'):undefined,file?JSON.parse(fs.readFileSync(process.argv[3])).bindings:undefined)
    .then(r=>console.log(JSON.stringify(r))).catch(e=>{console.error(e.stack);process.exitCode=1})
}
