import {createHash,randomUUID} from 'node:crypto'
import {constants} from 'node:fs'
import {copyFile,lstat,mkdir,realpath} from 'node:fs/promises'
import {homedir} from 'node:os'
import {join} from 'node:path'
import {questionDetails} from './model.mjs'
import {unansweredChoices} from './panel/filter.js'
import {boardDirectory,cli} from './sources.mjs'
import {pluginKey} from './rail/lifecycle.mjs'

// Orca registers the editor file's parent as a workspace. Keep it independent
// of the plugin's changing installation hash and of the user's current project.
export async function showBoard(run = cli, key = pluginKey, directory = join(homedir(),boardDirectory)) {
  if (!key) throw new Error('无法定位已安装的任务看板')
  await mkdir(directory,{recursive:true,mode:0o700})
  if (await realpath(directory)!==directory) throw new Error('看板目录指向其他位置')
  const file = join(directory,'任务看板.orcaboard')
  try {
    await copyFile(new URL('./任务看板.orcaboard',import.meta.url),file,constants.COPYFILE_EXCL)
  } catch (error) {
    if (error.code!=='EEXIST') throw error
    if (!(await lstat(file)).isFile()) throw new Error('看板文件无效')
  }
  const result = await run('local',['plugin','open',key,'--editor',file])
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

// Status changes reach every window. Only the focused rail can claim a
// request, once, and only the worker supplies the actual destination.
export function pairedNavigation(orca) {
  let pending
  orca.commands.register('navigatePaired',input=>{
    if (!pending || input?.token!==pending.token) return null
    if (!pending.claimed) {
      if (input.result!==undefined) return null
      pending.claimed = true
      clearTimeout(pending.timer)
      pending.timer = setTimeout(()=>pending.finish('timeout'),18000)
      return pending.target
    }
    if (typeof input.result==='string') pending.finish(input.result)
    return null
  })
  return (host,dest)=>{
    if (pending) throw new Error('正在打开配对主机的任务，请稍候')
    const token = randomUUID()
    const target = {host,worktree:dest.id,session:dest.session}
    return new Promise((resolve,reject)=>{
      function finish(result) {
        if (pending?.token!==token) return
        clearTimeout(pending.timer)
        pending = null
        const reference = target.session
          ? createHash('sha256').update(target.session).digest('hex').slice(0,12) : 'workspace'
        console.info('看板配对跳转',reference,result)
        if (result==='opened') {
          resolve(target.session ? '已在本机打开原会话' : '已在本机打开配对主机的工作区')
          return
        }
        const errors = {
          unavailable:'请在 Orca 1.4.324 中启用看板活动栏，按 ⌘R 重新加载窗口后再试',
          missing:'当前窗口找不到配对工作区，请检查侧栏中的主机连接',
          timeout:'配对主机的会话标签页尚未同步，请刷新后重试',
          cancelled:'窗口或工作区已切换，已停止跳转'
        }
        reject(new Error(errors[result] || '未能在当前窗口打开配对任务'))
      }
      pending = {token,target,finish,timer:setTimeout(()=>finish('unavailable'),3000)}
      orca.host.call('statusBar.update',{id:'navigation',visible:false,text:token})
        .catch(()=>finish('unavailable'))
    })
  }
}

export async function navigate(orca, task, child, run = cli, openPaired) {
  const dest = child == null ? task.jump : task.children?.[child]?.jump
  if (!dest) throw new Error('没有可用的跳转目标')
  if (task.host!=='local' && (['session','worktree','remote'].includes(dest.kind) ||
      (dest.kind==='workspace' && dest.id.startsWith('folder:')))) {
    return openPaired(task.host,dest)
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
    return '已打开工作区'
  }
  if (dest.kind === 'bot') {
    await run(task.host,['open','--new-window','--bot',dest.bot])
    return task.host === 'local' ? '已打开 Bot' : '已向配对主机请求打开 Bot'
  }
  throw new Error('无法打开此目标')
}

function choiceLine(question,choice) {
  const {index,picks} = choice || {}
  const decision = Number.isInteger(index) && question.choices[index]
  if (!decision?.question || !Array.isArray(picks) || !picks.length ||
      (!decision.multi && picks.length!==1) || new Set(picks).size!==picks.length ||
      [...picks].some(p=>!Number.isInteger(p) || !decision.replies[p]?.label)) {
    throw new Error('问题或选项已变化，请在原会话核对')
  }
  const labels = decision.replies.filter((_,i)=>picks.includes(i)).map(r=>r.label)
  return {index,line:decision.question+' → '+labels.join('、')}
}

function answerFor(task,input) {
  if (!task.canReply || !task.session || input.confirm!==true ||
      input.version!==(task.version ?? null) || input.at!==task.at ||
      input.revision!==(task.question?.revision ?? null)) throw new Error('任务已变化，请重新打开详情')
  const q = task.question
  const prefix = task.number ? '关于事项 #'+task.number : ''
  if (input.choice===undefined && input.answers===undefined) {
    const text = typeof input.text==='string' && input.text.trim()
    if (!text || text.length>2000 || text.startsWith('--')) throw new Error('请核对回复内容')
    const target = q?.event && task.lane!=='done' ? prefix+'（问题 '+q.event+'）' : prefix
    return {keys:['manual'],message:target ? target+'：'+text : text}
  }
  const answers = input.answers===undefined ? [input.choice] : input.answers
  if (!q?.available || input.text!==undefined || (input.answers!==undefined && input.choice!==undefined) ||
      !Array.isArray(answers) || !answers.length || answers.length>q.choices.length) {
    throw new Error('问题或选项已变化，请在原会话核对')
  }
  const lines = Array.from(answers,choice=>choiceLine(q,choice)).sort((a,b)=>a.index-b.index)
  const keys = lines.map(answer=>String(answer.index))
  if (new Set(keys).size!==keys.length) throw new Error('同一问题只能提交一次')
  const message = prefix+'（问题 '+q.event+'）\n'+lines.map(answer=>answer.line).join('\n')
  return {keys,message}
}

async function checkDestination(task,handle,run) {
  const current = await run(task.host,['agent','show',handle])
  if (current.kind!=='chat' || current.orcaSessionId!==task.session) throw new Error('会话标识已变化，请刷新')
  if (task.number && !current.places?.length) {
    const {chats} = await run(task.host,['bot','chats','--bot',task.jump.bot])
    if (!chats.some(c=>c.id===task.session && !c.closed)) throw new Error('请先打开原会话')
  } else if (!current.places?.some(a=>a.kind==='chat' && (task.number || a.updatedAt===task.at))) {
    throw new Error('会话状态已变化，请在原会话中核对')
  }
  if (!task.number) return
  const {item} = await run(task.host,['bot','item','show',String(task.number)])
  // The displayed completion time may include a later turn in the same chat.
  const changed = task.lane==='done'
    ? item.status!=='done' || item.closedAt!==task.closedAt
    : ['canceled','done'].includes(item.status) || (item.lastActivityAt || item.updatedAt)!==task.at
  if (item.uid!==task.uid || item.number!==task.number || item.chat?.id!==task.session ||
      item.owner?.botId!==task.jump.bot || changed || questionDetails(item).revision!==task.question.revision) {
    throw new Error('事项或问题已变化，请重新打开详情')
  }
}

export function replyHandler(run=cli,storage=new Map()) {
  const pending = new Set()
  // Follow-ups belong to one completion, independently of prior question receipts.
  function storageKey(task) {
    const turn = task.lane==='done' ? ['done',task.at] : task.question?.event || task.at
    return createHash('sha256').update(JSON.stringify([
      task.host,task.id,turn
    ])).digest('hex')
  }
  async function receipts(task) {
    return await storage.get(storageKey(task)) || {}
  }
  async function reply(task,input) {
    const {keys,message} = answerFor(task,input)
    const destination = JSON.stringify([task.host,task.session])
    if (pending.has(destination)) throw new Error('当前会话正在发送')
    pending.add(destination)
    try {
      const prior = await receipts(task)
      if (prior.manual || keys.some(key=>prior[key])) throw new Error('已有提交记录，请在原会话核对')
      if (input.answers && keys.length!==unansweredChoices(task.question.choices,prior).length) {
        throw new Error('请选完所有待答项后一起提交')
      }
      const handle = 'orca_session_id:'+task.session
      await checkDestination(task,handle,run)
      // All answers in one message share a single reservation and receipt.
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
            !result.receipt.requestId) throw new Error('invalid_receipt')
        await save('accepted')
        const received = keys.length>1 ? '原会话已接收 '+keys.length+' 项答复' : '原会话已接收'
        return result.receipt.delivery==='admitted_queued' ? received+'，正在排队' : received
      } catch {
        throw new Error('未能确认送达，请在原会话核对，已暂停重复提交')
      }
    } finally { pending.delete(destination) }
  }
  reply.receipts = receipts
  return reply
}
