import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdir,mkdtemp,rm,symlink,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {taskDescription,openTaskFile} from './task-files.mjs'

test('只展示本机任务工作区内的文件，打开前复核任务、文件与路径',async t=>{
  const base = await mkdtemp(join(tmpdir(),'board-files-'))
  t.after(()=>rm(base,{recursive:true,force:true}))
  const root = join(base,'workspace')
  const file = '同步记录/年度报告 12月.md'
  await mkdir(join(root,'同步记录'),{recursive:true})
  await writeFile(join(root,file),'ok')
  await writeFile(join(base,'outside.md'),'outside')
  await symlink(base,join(root,'escape'))
  const session = '12345678-abcd'
  const id = 'folder:1234'
  const message = ['同步记录已写入',file,'../outside.md','escape/outside.md','/outside.md','缺失.md','.private.md','https://example.org/file.md'].join('`，`')
  const row = {at:42,host:'local',agent:'dsh',session,jump:{kind:'session',id,session},detail:'`'+message+'`'}
  const input = {at:42,file}
  const opened = []
  async function run(host,args) {
    assert.equal(host,'local')
    if (args[0]==='agent') return {entries:[{role:'assistant',text:row.detail}]}
    if (args[0]==='worktree') return {worktree:{id,path:root}}
    opened.push(args)
    return {opened:true}
  }
  assert.deepEqual((await taskDescription(row,run)).files,[file])
  assert.deepEqual((await taskDescription({...row,host:'remote'},async()=>({}))).files,[])
  await assert.rejects(openTaskFile(row,{...input,at:41},run))
  await assert.rejects(openTaskFile(row,{...input,file:'../outside.md'},run))
  await writeFile(join(root,'unmentioned.md'),'unmentioned')
  await assert.rejects(openTaskFile(row,{...input,file:'unmentioned.md'},run))
  await openTaskFile(row,input,run)
  await rm(join(root,file))
  await symlink(join(base,'outside.md'),join(root,file))
  await assert.rejects(openTaskFile(row,input,run))
  assert.deepEqual(opened,[['file','open','--path',file,'--worktree','id:'+id,'--focus']])
})
