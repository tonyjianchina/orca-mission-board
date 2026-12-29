import {realpath,stat} from 'node:fs/promises'
import {isAbsolute,join,relative} from 'node:path'
import {agentMessage,cli,expandDetail} from './sources.mjs'

// The worker owns workspace resolution. Do not resolve paired or archived
// references against the machine displaying the board.
async function localFiles(row,text,run) {
  const target = row.jump
  if (row.host!=='local' || row.archived || !row.session || !target?.id ||
      target.session!==row.session || !['session','chat'].includes(target.kind)) return []
  const names = new Set()
  for (const [,file] of text.matchAll(/(?<!`)`([^`\n]{1,512}\.md)`(?!`)/gi)) {
    if (/^[~-]|[\\:\x00-\x1f]/.test(file) || file.split('/').some(part=>!part || part.startsWith('.'))) continue
    names.add(file)
    if (names.size===32) break
  }
  if (!names.size) return []
  const {worktree} = await run('local',['worktree','show','--worktree','id:'+target.id])
  if (worktree?.id!==target.id || !isAbsolute(worktree.path)) return []
  const root = await realpath(worktree.path)
  const files = await Promise.all([...names].map(async file=>{
    try {
      const path = await realpath(join(root,file))
      const rel = relative(root,path)
      if (!rel || isAbsolute(rel) || rel.split('/').some(part=>part.startsWith('.'))) return
      if ((await stat(path)).isFile()) return file
    } catch { /* Missing and inaccessible files remain plain text. */ }
  }))
  return files.filter(Boolean)
}

export async function taskDescription(row,run=cli) {
  if (row.archived) {
    // Only agent rows encode a session. An item UUID must never be used as one.
    const session = row.jump?.session
    const body = session && row.id===row.host+'/agent/'+session
      ? await agentMessage(row.host,session,run,true) : ''
    const fallback = row.detail || row.note || '暂时无法读取这条任务的正文，请稍后重试。'
    return {detail:body || fallback,files:[]}
  }
  let detail = row.detail || ''
  if (row.session && detail && (row.agent || detail.split('\n\n').at(-1).length>=40)) {
    detail = expandDetail(detail,await agentMessage(row.host,row.session,run))
  }
  detail = detail.slice(0,20000)
  return {detail,files:await localFiles(row,detail,run).catch(()=>[])}
}

export async function openTaskFile(row,input,run=cli) {
  if (input.at!==row.at || !(await taskDescription(row,run)).files.includes(input.file)) {
    throw new Error('任务或文件已变化，请重新打开详情')
  }
  const result = await run('local',['file','open','--path',input.file,'--worktree','id:'+row.jump.id,'--focus'])
  if (!result?.opened) throw new Error('未能在原工作区打开文件')
  return '已在原工作区打开文件'
}
