import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {constants,lstatSync,readFileSync,realpathSync} from 'node:fs'
import {copyFile,lstat,mkdir,realpath} from 'node:fs/promises'
import {homedir} from 'node:os'
import {basename,dirname,join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {questionDetails} from './model.mjs'
import {unansweredChoices} from './panel/filter.js'
import {linkTarget,sessionLink} from './panel/session-link.js'
import {boardDirectory,cli} from './sources.mjs'

const defaultPlugins = () => join(homedir(),'Library/Application Support/orca/plugins')
const moduleRoot = import.meta.url.startsWith('file:') ? dirname(fileURLToPath(import.meta.url)) : null

export function installationKey(root, directory = defaultPlugins()) {
  if (!root) return null
  try {
    if (realpathSync(root)!==root) return null
    const parent = dirname(root)
    const key = basename(parent)
    const hash = basename(root)
    if (dirname(parent)!==directory || !/^[\w-]+\.mission-board$/.test(key) ||
        !/^[0-9a-f]{64}$/.test(hash)) return null
    const manifestPath = join(root,'orca-plugin.json')
    const workerPath = join(root,'worker.mjs')
    const currentPath = join(parent,'current')
    if (!lstatSync(manifestPath).isFile() || realpathSync(manifestPath)!==manifestPath) return null
    if (!lstatSync(workerPath).isFile() || realpathSync(workerPath)!==workerPath) return null
    if (!lstatSync(currentPath).isFile() || realpathSync(currentPath)!==currentPath) return null
    const manifest = JSON.parse(readFileSync(manifestPath,'utf8'))
    if (manifest.id==='mission-board' && manifest.main==='worker.mjs' &&
        readFileSync(currentPath,'utf8').trim()===hash) return key
  } catch { /* Uninstalled or replaced while running. */ }
  return null
}

// Orca registers the editor file's parent as a workspace. Keep it independent
// of the plugin's changing installation hash and of the user's current project.
export async function showBoard(run = cli, key = undefined, directory = join(homedir(),boardDirectory)) {
  const resolvedKey = key === undefined ? installationKey(moduleRoot) : key
  if (!resolvedKey) throw new Error('无法定位已安装的任务看板')
  await mkdir(directory,{recursive:true,mode:0o700})
  if (await realpath(directory)!==directory) throw new Error('看板目录指向其他位置')
  const file = join(directory,'任务看板.orcaboard')
  try {
    await copyFile(new URL('./任务看板.orcaboard',import.meta.url),file,constants.COPYFILE_EXCL)
  } catch (error) {
    if (error.code!=='EEXIST') throw error
    if (!(await lstat(file)).isFile()) throw new Error('看板文件无效')
  }
  const result = await run('local',['plugin','open',resolvedKey,'--editor',file])
  try {
    const {repo} = await run('local',['repo','show','--repo','path:'+directory])
    if (repo.path===directory && repo.kind==='folder' && repo.id && !repo.hiddenAt) {
      await run('local',['repo','hide','--repo','id:'+repo.id,'--host','local'])
    }
  } catch (error) {
    // The editor may already belong to a registered parent workspace.
    if (error.message!=='repo_not_found') console.warn('无法隐藏看板目录',error.message)
  }
  return result
}

// An isolated editor can reject both Clipboard API and gesture-based copy.
// Accept only a board chat link and write its canonical form over stdin.
export function copySessionLink(board,link,write=execFileSync) {
  const address = sessionLink(linkTarget(board,link))
  if (!address) throw new Error('原对话链接无效')
  write('/usr/bin/pbcopy',[],{input:address,timeout:2000,env:{LANG:'en_US.UTF-8'}})
  return true
}

// Open the Bot chat via Orca CLI or the owning workspace. Never guess a tab from its title.
export function standardTarget(dest) {
  if (dest?.kind==='chat') return {...dest,id:undefined}
  if (dest?.kind==='session' || dest?.kind==='remote') {
    if (!dest.id) return null
    return {kind:dest.id.startsWith('folder:')?'workspace':'worktree',id:dest.id}
  }
  return dest
}

export function resolveNavigationTarget(task,child) {
  const dest = child==null ? task.jump : task.children?.[child]?.jump
  return standardTarget(dest)
}

export async function navigate(orca, task, child, run = cli) {
  const dest = resolveNavigationTarget(task,child)
  if (!dest) throw new Error('没有可用的跳转目标')
  if (dest.kind==='workspace' && task.host!=='local' && dest.id.startsWith('folder:')) {
    await run(task.host,['worktree','activate','--worktree','id:'+dest.id])
    return '已向配对主机请求打开工作区'
  }
  if (dest.kind === 'workspace') {
    const result = await orca.host.call('workspace.open',{workspaceId:dest.id})
    if (!result.opened) throw new Error('工作区未打开')
    return task.host === 'local' ? '已打开工作区' : '已在本机打开配对主机的工作区'
  }
  if (dest.kind === 'chat') {
    await run(task.host,['bot','chats','open',dest.session,'--bot',dest.bot,'--focus'])
    return task.host === 'local' ? '已请求打开会话' : '已向配对主机请求打开会话'
  }
  if (dest.kind === 'worktree') {
    await run(task.host,['worktree','activate','--worktree','id:' + dest.id])
    return task.host==='local'?'已打开工作区':'已向配对主机请求打开工作区'
  }
  if (dest.kind === 'bot') {
    await run(task.host,['open','--new-window','--bot',dest.bot])
    return task.host === 'local' ? '已打开 Bot' : '已向配对主机请求打开 Bot'
  }
  throw new Error('无法打开此目标')
}

function choiceLine(question,choice,english) {
  const {index,picks} = choice || {}
  const decision = Number.isInteger(index) && question.choices[index]
  if (!decision?.question || !Array.isArray(picks) || !picks.length ||
      (!decision.multi && picks.length!==1) || new Set(picks).size!==picks.length ||
      [...picks].some(p=>!Number.isInteger(p) || !decision.replies[p]?.label)) {
    throw new Error('问题或选项已变化，请在原会话核对')
  }
  const labels = decision.replies.filter((_,i)=>picks.includes(i)).map(r=>r.label)
  return {index,line:decision.question+' → '+labels.join(english?', ':'、')}
}

export function checkRevision(task,input) {
  if (!task.canReply || !task.session ||
      input.version!==(task.version ?? null) || input.at!==task.at ||
      (input.roundId ?? null)!==(task.roundId ?? null) ||
      input.revision!==(task.question?.revision ?? null)) throw new Error('任务已变化，请重新打开详情')
}

function answerFor(task,input) {
  checkRevision(task,input)
  if (input.confirm!==true) throw new Error('任务已变化，请重新打开详情')
  const q = task.question
  const english = input.locale==='en-US'
  const prefix = task.number ? (english?'Item #':'关于事项 #')+task.number : ''
  const question = english ? ' (question '+q?.event+')' : '（问题 '+q?.event+'）'
  if (input.choice===undefined && input.answers===undefined) {
    const text = typeof input.text==='string' && input.text.trim()
    if (!text || text.length>2000 || text.startsWith('--')) throw new Error('请核对回复内容')
    const target = q?.event && task.lane!=='done' ? prefix+question : prefix
    return {keys:['manual'],message:target ? target+(english?': ':'：')+text : text}
  }
  const answers = input.answers===undefined ? [input.choice] : input.answers
  if (!q?.available || input.text!==undefined || (input.answers!==undefined && input.choice!==undefined) ||
      !Array.isArray(answers) || !answers.length || answers.length>q.choices.length) {
    throw new Error('问题或选项已变化，请在原会话核对')
  }
  const lines = Array.from(answers,choice=>choiceLine(q,choice,english)).sort((a,b)=>a.index-b.index)
  const keys = lines.map(answer=>String(answer.index))
  if (new Set(keys).size!==keys.length) throw new Error('同一问题只能提交一次')
  const message = prefix+question+'\n'+lines.map(answer=>answer.line).join('\n')
  return {keys,message}
}

export async function checkDestination(task,handle,run=cli) {
  const current = await run(task.host,['agent','show',handle])
  if (current.kind!=='chat' || current.orcaSessionId!==task.session) throw new Error('会话标识已变化，请刷新')
  if (task.number && !current.places?.length) {
    const {chats} = await run(task.host,['bot','chats','--bot',task.jump.bot])
    if (!chats.some(c=>c.id===task.session && !c.closed)) throw new Error('请先打开原会话')
  } else if (!current.places?.some(a=>a.kind==='chat' && (task.number || a.updatedAt===task.at))) {
    throw Object.assign(Error('会话状态已变化，请在原会话中核对'),{code:'stale_chat'})
  }
  const place = current.places?.length===1 ? current.places[0] : null
  if (!task.number) return place
  const {item} = await run(task.host,['bot','item','show',String(task.number)])
  // The displayed completion time may include a later turn in the same chat.
  const changed = task.lane==='done'
    ? item.status!=='done' || item.closedAt!==task.closedAt
    : ['canceled','done'].includes(item.status) || (item.lastActivityAt || item.updatedAt)!==task.at
  if (item.uid!==task.uid || item.number!==task.number || item.chat?.id!==task.session ||
      item.owner?.botId!==task.jump.bot || changed || questionDetails(item).revision!==task.question.revision) {
    throw new Error('事项或问题已变化，请重新打开详情')
  }
  return place
}

// agent show returns the durable CLI id even after /clear. Its single chat
// place identifies the live session alias so concurrent replies lock both ids.
export function sessionTarget(task,place) {
  if (place?.kind!=='chat' || place.orcaSessionId!==task.session ||
      (place.hostId && !['local',task.host,'runtime:'+task.host].includes(place.hostId))) return null
  const sessionId=/^structured-agent-session-(.+):[^:]+$/.exec(place.paneKey)?.[1]
  if (!sessionId || sessionId.startsWith('bot-group-')) return null
  return {host:task.host,sessionId,paneKey:place.paneKey}
}

export function conversationLock() {
  const pending = new Set()
  return async (task,fn)=>{
    const held = new Set()
    function reserve(session) {
      const key=JSON.stringify([task.host,session])
      if (held.has(key)) return
      if (pending.has(key)) throw Error('当前会话正在发送，请稍后重试')
      pending.add(key)
      held.add(key)
    }
    try {
      reserve(task.session)
      return await fn(place=>{
        const target=sessionTarget(task,place)
        if (target) reserve(target.sessionId)
        return target
      })
    } finally { for (const key of held) pending.delete(key) }
  }
}

export function replyHandler(run=cli,storage=new Map(),lock=conversationLock()) {
  // Follow-ups belong to one completion, independently of prior question receipts.
  function storageKey(task) {
    const turn = task.lane==='done' ? ['done',task.roundId ?? task.at] : task.question?.event || task.at
    return createHash('sha256').update(JSON.stringify([
      task.host,task.id,turn
    ])).digest('hex')
  }
  async function receipts(task) {
    return await storage.get(storageKey(task)) || {}
  }
  async function reply(task,input) {
    const {keys,message} = answerFor(task,input)
    return lock(task,async reserve=>{
      const prior = await receipts(task)
      if (prior.manual || keys.some(key=>prior[key])) throw new Error('已有提交记录，请在原会话核对')
      if (input.answers && keys.length!==unansweredChoices(task.question.choices,prior).length) {
        throw new Error('请选完所有待答项后一起提交')
      }
      const handle = 'orca_session_id:'+task.session
      reserve(await checkDestination(task,handle,run))
      // All answers in one message share a single reservation and receipt object.
      const id = storageKey(task)
      function save(status) {
        const record = {...prior}
        for (const key of keys) record[key] = status
        return storage.set(id,record)
      }
      await save('unknown')
      try {
        const result = await run(task.host,['agent','send',handle,message])
        if (result?.status!=='accepted' || result.receipt?.orcaSessionId!==task.session ||
            !result.receipt.requestId)
          throw new Error('invalid_receipt')
        await save('accepted')
        const received = keys.length>1 ? '原会话已接收 '+keys.length+' 项答复' : '原会话已接收'
        return result.receipt.delivery==='admitted_queued' ? received+'，正在排队' : received
      } catch {
        throw new Error('未能确认送达，请在原会话核对，已暂停重复提交')
      }
    })
  }
  reply.receipts = receipts
  return reply
}
