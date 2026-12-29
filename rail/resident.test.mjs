import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtemp,readFile,readdir,realpath,rm,stat,symlink,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {basename,dirname,join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {createResident} from './resident.mjs'
import {buildButton,cleanButton,openBound} from './resident-host.mjs'

function setup(t) {
  const settings = new Map()
  const storage = {get:async k=>settings.get(k),set:async (k,v)=>settings.set(k,v)}
  const children = [],opened = []
  let pid = 800
  const make = ()=>{
    const controller = createResident({storage,
      launch:async ({event,exit})=>{
        const child = {event,exit,pid,stopped:false,sent:[],send:v=>child.sent.push(v),
          stop:()=>{ child.stopped=true }}
        children.push(child)
        return child
      },
      open:async id=>{ if (id!==pid) throw Error('wrong host'); opened.push(id) }
    })
    t.after(()=>controller.stop())
    return controller
  }
  return {make,children,opened,setPid:value=>{pid=value}}
}

test('用户仅启用一次，Orca 替换应用并重启到新进程后自动恢复，不继承旧版补丁授权',async t=>{
  const {make,children,setPid,opened} = setup(t)
  const first = make()
  await first.ready
  assert.equal(children.length,0)
  await assert.rejects(first.change({enabled:true}))
  await first.change({enabled:true,confirm:true})
  assert.equal(children.length,1)
  await first.stop()
  assert.equal(children[0].stopped,true)
  setPid(801)
  const second = make()
  await second.ready
  assert.equal(children.length,2)
  await children[1].event('open')
  assert.deepEqual(opened,[])
  await children[1].event('visible')
  await children[0].event('open')
  await children[1].event('open')
  assert.deepEqual(opened,[801])
  await second.change({enabled:false,confirm:true})
  await children[1].event('open')
  assert.equal(children[1].stopped,true)
  const third = make()
  await third.ready
  assert.equal(children.length,2)
  assert.deepEqual(opened,[801])
})

test('点击仅路由到同一个已确认的本机进程和有效安装',async()=>{
  let target={kind:'local'},app={pid:123,running:true},current=true,installed='test.mission-board'
  const commands=[]
  const cli = async(host,args)=>{
    assert.equal(host,'local')
    if (args[0]==='status') return {target,app}
    commands.push(args)
  }
  const show = (run,key)=>run('local',['plugin','open',key])
  const open = (fn=show)=>openBound(123,()=>current,()=>true,{
    runLocal:cli,show:fn,key:'test.mission-board',installed:()=>installed})
  await open()
  app.pid=124
  await assert.rejects(open(),/host/)
  app.pid=123
  target.kind='remote'
  await assert.rejects(open(),/host/)
  target.kind='local'
  app.running=false
  await assert.rejects(open(),/failed/)
  app.running=true
  await assert.rejects(open(run=>run('remote',['plugin','open'])),/host/)
  current=false
  await assert.rejects(open(),/host/)
  current=true
  installed=null
  await assert.rejects(open(),/host/)
  assert.deepEqual(commands,[['plugin','open','test.mission-board']])
})

test('打开编辑器触发遮挡后继续清理看板目录，停用或遮挡时禁止再次打开',async()=>{
  let visible=true,active=true
  const commands=[],key='test.mission-board'
  const runLocal=async(_,args)=>{
    if(args[0]==='status')return {target:{kind:'local'},app:{running:true,pid:7}}
    commands.push(args)
    if(args[0]==='plugin')visible=false
  }
  const show=async run=>{
    await run('local',['plugin','open',key])
    assert.equal(visible,false)
    await run('local',['repo','show'])
    await run('local',['repo','hide'])
    await assert.rejects(run('local',['plugin','open',key]),/host/)
    active=false
    await assert.rejects(run('local',['repo','hide']),/host/)
  }
  const open=()=>openBound(7,()=>active,()=>visible,{runLocal,show,key,installed:()=>key})
  await open()
  active=true
  await assert.rejects(open(),/host/)
  assert.deepEqual(commands,[['plugin','open',key],['repo','show'],['repo','hide']])
})

test('菜单遮挡时不打开，发送到组件的状态仅包含数字，异常退出后旧请求无效',async t=>{
  const {make,children,opened}=setup(t)
  const worker=make()
  worker.update({needs:8,running:4,unread:3,message:'private text'},false)
  await worker.change({enabled:true,confirm:true})
  const [child]=children
  assert.deepEqual(child.sent,['stats 8 4 3 0'])
  await child.event('visible')
  for (const reason of ['covered','hostWindow','hostPanel','floating','menu','modal','occupied','overlay','checking']) {
    await child.event('visible')
    await child.event(reason)
    assert.equal(worker.status().state,reason)
    await child.event('open')
  }
  worker.update({needs:-1,running:'7',unread:1e10},true)
  assert.equal(child.sent.at(-1),'stats 0 0 999999 1')
  child.exit()
  await child.event('visible')
  await child.event('open')
  assert.deepEqual(opened,[])
  assert.equal(worker.status().state,'failed')
  await worker.change({enabled:false,confirm:true})
  assert.deepEqual(worker.status(),{state:'off',enabled:false})
})

test('权限不足不会循环拉起，用户重试可以恢复，连点只执行一次',async t=>{
  const {make,children,opened}=setup(t)
  const worker=make()
  await worker.change({enabled:true,confirm:true})
  await children[0].event('permission')
  children[0].exit()
  assert.deepEqual(worker.status(),{state:'permission',enabled:true})
  await worker.change({enabled:true,confirm:true})
  const active=children[1]
  await active.event('visible')
  await Promise.all([active.event('open'),active.event('open')])
  assert.deepEqual(opened,[800])
  assert.equal(active.sent.at(-1),'done')
})

test('未确认或未能保存的开关不会启动组件，退出期间迟到的编译结果立即终止',async()=>{
  let starts=0,stops=0,resolve
  const controller=createResident({
    storage:{get:async()=>false,set:async()=>{throw Error('storage')}},
    launch:async()=>{starts++}
  })
  await assert.rejects(controller.change({enabled:'yes',confirm:true}))
  await assert.rejects(controller.change({enabled:true,confirm:true}),/storage/)
  assert.equal(starts,0)
  const late=createResident({
    storage:{get:async()=>true},
    launch:()=>new Promise(done=>{resolve=done})
  })
  await new Promise(done=>setImmediate(done))
  await late.stop()
  resolve({stop(){stops++}})
  await late.ready
  assert.equal(stops,1)
})

test('编译 macOS 组件，测量相邻空位、短窗口、缩放和负坐标', {skip:process.platform!=='darwin'},async t=>{
  const dir=await mkdtemp(join(tmpdir(),'board-placement-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  const cwd=fileURLToPath(new URL('.',import.meta.url))
  for (const name of ['placement-test','Resident']) {
    const output=join(dir,name)
    execFileSync('/usr/bin/xcrun',['--sdk','macosx','clang','-fobjc-arc','-Wall','-Werror',
      '-framework','Cocoa','-framework','ApplicationServices',name+'.m','-o',output],{cwd,timeout:30000})
    if (name==='placement-test') execFileSync(output,[],{timeout:5000})
  }
})

test('独立图标以有名称的辅助应用运行，升级旧缓存并在元数据或程序损坏时重建', {skip:process.platform!=='darwin'},async t=>{
  const dir=await mkdtemp(join(await realpath(tmpdir()),'board-button-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  const key='residentExecutable-v1',old='a'.repeat(64)
  const storage=new Map([[key,{source:old,binary:old}]])
  await writeFile(join(dir,old),'legacy')
  const file=await buildButton(storage,dir)
  await assert.rejects(stat(join(dir,old)),{code:'ENOENT'})
  const contents=dirname(dirname(file)),plist=join(contents,'Info.plist')
  const info=JSON.parse(execFileSync('/usr/bin/plutil',['-convert','json','-o','-',plist]))
  assert.equal(info.CFBundleIdentifier,'io.github.tonyjianchina.mission-board.resident')
  assert.equal(info.CFBundlePackageType,'APPL')
  assert.equal(info.LSUIElement,true)
  assert.equal(info.CFBundleExecutable,basename(file))
  assert.equal(basename(dirname(contents)),info.CFBundleName+'.app')
  assert.equal((await stat(file)).mode&0o777,0o700)
  assert.equal(await buildButton(storage,dir),file)
  await writeFile(plist,'damaged')
  const next=await buildButton(storage,dir)
  assert.notEqual(next,file)
  await assert.rejects(stat(file),{code:'ENOENT'})
  await writeFile(next,'damaged')
  const last=await buildButton(storage,dir)
  assert.notEqual(last,next)
  assert.equal(last,await buildButton(storage,dir))
  await cleanButton(storage,dir)
  assert.equal(storage.size,0)
  assert.deepEqual(await readdir(dir),[])
})

test('清理常驻图标时不跟随缓存目录链接，拒绝越界路径',async t=>{
  const dir=await mkdtemp(join(await realpath(tmpdir()),'board-clean-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  const keep=join(dir,'Mission Board Button.app')
  await writeFile(keep,'keep')
  await symlink(dir,join(dir,'app-abcdef'))
  for (const app of ['app-abcdef','.', 'app-abcdef/..']) {
    const storage=new Map([['residentExecutable-v1',{source:'b'.repeat(64),app}]])
    await cleanButton(storage,dir)
    assert.equal(await readFile(keep,'utf8'),'keep')
  }
})
