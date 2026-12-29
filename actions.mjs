import {execFileSync} from 'node:child_process'
import {linkTarget,sessionLink} from './panel/session-link.js'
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

// An isolated editor can reject both Clipboard API and gesture-based copy.
// Accept only a board chat link and write its canonical form over stdin.
export function copySessionLink(board,link,write=execFileSync) {
  const address = sessionLink(linkTarget(board,link))
  if (!address) throw new Error('原对话链接无效')
  write('/usr/bin/pbcopy',[],{input:address,timeout:2000,env:{LANG:'en_US.UTF-8'}})
  return true
}

// Complete the panel request before waiting for the renderer command. The
// opaque ticket is unique to this click. Only the worker resolves a target.
export function pairedNavigation(orca) {
  let pending
  let lastPulse = 0
  const results = new Map()
  function finish(result) {
    const {token,target,timer} = pending
    clearTimeout(timer)
    pending = null
    const reference = target.session
      ? createHash('sha256').update(target.session).digest('hex').slice(0,12) : 'workspace'
    console.info('看板会话跳转',reference,result)
    results.set(token,{result,session:!!target.session})
    setTimeout(()=>results.delete(token),30000).unref()
  }
  function pulse() {
    if (!lastPulse) console.info('看板跳转接口已连接 · 按面板定位')
    lastPulse = Date.now()
    if (pending && !pending.claimed) return pending.token
    return null
  }
  // Orca assigns a public panel ID per renderer and contribution. A status
  // update reaches every window, but only the originating frame can claim it.
  orca.panels.handle('claimNavigation',(input,ctx)=>{
    if (!pending || pending.claimed || input?.token!==pending.token ||
        ctx.panel.id!==pending.panelId) return null
    pending.claimed = true
    clearTimeout(pending.timer)
    pending.timer = setTimeout(()=>finish('timeout'),18000)
    return pending.target
  })
  orca.commands.register('navigatePaired',input=>{
    if (pending?.claimed && input?.token===pending.token && typeof input.result==='string') {
      finish(input.result)
    }
    return null
  })
  function open(host,dest,panel) {
    if (pending) throw new Error('正在打开会话，请稍候')
    if (!panel?.id) throw new Error('无法识别来源窗口，请重新打开看板')
    const token = panel.surface+':'+randomUUID()
    const target = {host,worktree:dest.id ?? null,session:dest.session ?? null}
    const timer = setTimeout(()=>{
      if (pending?.token===token) finish(lastPulse> Date.now()-8000 ? 'unclaimed' : 'unavailable')
    },6500)
    pending = {token,target,timer,panelId:panel.id}
    // The periodic read sync also carries an unclaimed ticket, so a missed
    // status notification or transient focus change cannot drop the click.
    orca.host.call('statusBar.update',{id:'navigation',visible:false,text:token})
      .catch(()=>console.warn('看板跳转通知未送达'))
    return {ticket:token}
  }
  async function result(token) {
    if (pending?.token===token) return {ticket:token}
    const settled = results.get(token)
    if (!settled) throw new Error('跳转请求已过期，请重试')
    results.delete(token)
    const {result,session} = settled
    if (result==='opened') return session ? '已在本机打开原会话' : '已打开工作区'
    if (result==='cancelled') throw new Error('窗口或工作区已切换，已停止跳转')
    if (result==='unavailable') throw new Error('请按 ⌘R 重新加载 Orca 窗口，启用原会话跳转')
    if (result==='unclaimed') throw new Error('来源窗口未接收跳转请求，请重新打开看板')
    if (result==='gone') throw new Error('原会话已删除或无法恢复')
    if (result==='missing') throw new Error('当前窗口找不到对应工作区，请检查侧栏中的主机连接')
    if (result==='tab-missing' || result==='timeout') throw new Error('当前窗口未找到原会话标签页')
    if (session) throw new Error('未能选中原会话标签页')
    throw new Error('当前窗口未能打开工作区，请检查看板活动栏')
  }
  return {open,pulse,result,connected:()=>lastPulse>0}
}

// Without the optional renderer bridge, open the Bot chat via Orca CLI
// or the owning workspace. Never guess a tab from its title.
export function standardTarget(dest) {
  if (dest?.kind==='chat') return {...dest,id:undefined}
  if (dest?.kind==='session' || dest?.kind==='remote') {
    if (!dest.id) return null
    return {kind:dest.id.startsWith('folder:')?'workspace':'worktree',id:dest.id}
  }
  return dest
}

export async function navigate(orca, task, child, run = cli, openPaired) {
  const dest = child == null ? task.jump : task.children?.[child]?.jump
  if (!dest) throw new Error('没有可用的跳转目标')
  if (dest.kind==='session' || (dest.kind==='chat' && dest.id)) return openPaired(task.host,dest)
  if (openPaired && task.host!=='local' && (['worktree','remote'].includes(dest.kind) ||
      (dest.kind==='workspace' && dest.id.startsWith('folder:')))) {
    return openPaired(task.host,dest)
  }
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
    return '已打开工作区'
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

function answerFor(task,input) {
  if (!task.canReply || !task.session || input.confirm!==true ||
      input.version!==(task.version ?? null) || input.at!==task.at ||
      input.revision!==(task.question?.revision ?? null)) throw new Error('任务已变化，请重新打开详情')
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
