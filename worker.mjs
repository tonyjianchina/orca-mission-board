import {linkTarget} from './panel/session-link.js'
import {completionState,sameCompletion} from './read-state.mjs'
import {collector as defaultCollector,cli as defaultCli} from './sources.mjs'
import {createRefreshScheduler} from './refresh-scheduler.mjs'
import {readBotSidebar as defaultReadBotSidebar} from './bot-sidebar.mjs'
import {openTaskFile,taskDescription} from './task-files.mjs'
import {build,summary,badge,syncReplies} from './model.mjs'
import {copySessionLink,resolveNavigationTarget,navigate,replyHandler,showBoard as defaultShowBoard,conversationLock} from './actions.mjs'
import {illustrationFor,imageChunk,imageInfo} from './attachments.mjs'

let disposeBoard
export async function deactivate() {
  disposeBoard?.()
  disposeBoard = undefined
}

export default function activate(orca, deps = {}) {
  const makeCollector = deps.collector ?? defaultCollector
  const readSidebar = deps.readBotSidebar ?? defaultReadBotSidebar
  const runCli = deps.cli ?? defaultCli
  const openWideBoard = deps.showBoard ?? defaultShowBoard
  const collect = makeCollector(orca, runCli)
  let workspaceChanged = false
  const schedule = createRefreshScheduler(refreshBoard)
  const refresh = () => schedule.refresh()
  disposeBoard = () => {
    schedule.dispose()
  }
  let board
  let english = false
  let state
  let writes = Promise.resolve()
  async function loadState() {
    if (state) return
    state = await orca.storage.get('completion-v2') ||
      {seen:await orca.storage.get('seen') || {}, inbox:{}}
  }

  function serialize(fn) {
    const write = writes.then(fn)
    writes = write.catch(()=>{})
    return write
  }

  async function publish(next, changes=[]) {
    const updated = completionState(next,state,changes)
    if (JSON.stringify(updated)!==JSON.stringify(state)) {
      await orca.storage.set('completion-v2',updated)
    }
    state = updated
    // Don't change the round on rows held by in-flight detail or reply requests.
    next = {...next,rows:next.rows.map(row=>{
      const roundId = row.lane==='done' ? state.rounds[row.id].id : undefined
      return row.roundId===roundId ? row : {...row,roundId}
    })}
    next.counts.unread = next.rows.filter(r=>r.lane==='done' && state.seen[r.id]!==r.at).length
    const status = badge(next,english)
    try {
      await orca.host.call('statusBar.update',status)
    }
    catch {
      if (!next.problems.some(p=>p.label==='状态栏')) next.problems.push({label:'状态栏',code:'update_failed'})
    }
    board = next
    orca.panels.post('updated',{at:next.at})
    return status
  }

  async function update(reason) {
    const quick = reason==='timer' && !board?.problems.length
    const reloadDirectory = workspaceChanged || !!board?.problems.length
    workspaceChanged = false
    const [feed] = await Promise.all([collect({quick,reloadDirectory}),loadState()])
    const sidebar = await readSidebar(feed.data)
    for (const {host} of feed.data) {
      if (sidebar[host.id]?.length) host.sidebar = sidebar[host.id]
    }
    await serialize(async ()=>{
      const next = build(feed,Date.now(),state.inbox,state.rounds)
      await syncReplies(next,reply.receipts)
      const previousLog = board?.log
      const status = await publish(next)
      board.log = JSON.stringify({hosts:feed.data.map(d=>[d.host.name,d.bots.length,d.trees.length,d.agents.length]),
        counts:next.counts,issues:next.problems.map(p=>p.code),badge:status.text})
      if (board.log!==previousLog) console.info('看板同步',board.log)
    })
  }

  async function refreshBoard(reason) {
    try {
      await update(reason)
      return !board.problems.length
    } catch (error) {
      console.warn('看板同步失败', error.code || error.name)
      if (!board) board = build({data:[],problems:[]})
      board.problems = [{label:'看板同步',code:'sync_failed',at:board.rows.length ? board.at : null}]
      await orca.host.call('statusBar.update',badge(board,english)).catch(()=>{})
      orca.panels.post('updated',{at:board.at})
      return false
    }
  }

  function find(input) {
    const row = board?.rows.find(t=>t.id===input.id)
    if (!row) throw new Error('任务已变化，请刷新')
    return row
  }

  function mark(input) {
    return serialize(async ()=>{
      const targets = input.rows || [input]
      if (!targets.length || input.read===false) throw new Error('请选择未读的完成结果')
      const changes = targets.map(target=>{
        const row = find(target)
        if (!sameCompletion(row,target)) throw new Error('完成记录已变化，请刷新')
        return {row,read:true}
      })
      await publish(board,changes)
      return true
    })
  }

  const lock = conversationLock()
  const reply = replyHandler(runCli,orca.storage,lock)

  async function open() {
    await openWideBoard(runCli)
    return '已请求打开任务看板'
  }
  orca.commands.register('showBoard',open)
  orca.panels.handle('wide',open)
  registerPanelWidths(orca,serialize)
  orca.panels.handle('snapshot',async (input,ctx)=>{
    if (input?.locale && english!==(input.locale==='en-US')) {
      english = input.locale==='en-US'
      if (board) await orca.host.call('statusBar.update',badge(board,english)).catch(()=>{})
    }
    if (!board) await refresh()
    else if (input?.refresh) await schedule.afterCurrent()
    // Keep the summary and its navigation targets on the same refresh.
    const {log,...snapshot} = summary(board,state?.seen || {})
    snapshot.surface = ctx.panel.surface
    snapshot.rows = snapshot.rows.map((row,i)=>{
      const target = resolveNavigationTarget(board.rows[i],null)
      return {...row,jump:!!target,target:target?.kind || null}
    })
    const view = ['group','status'].includes(input?.mode) ? input.mode : ''
    console.info('看板读取',ctx.panel.surface,snapshot.at,snapshot.counts.needs,snapshot.counts.running,view)
    return snapshot
  })
  orca.panels.handle('detail',async input=>{
    const row = find(input)
    const description = await taskDescription(row,runCli)
    const target = child=>resolveNavigationTarget(row,child)
    return {lane:row.lane,roundId:row.roundId ?? null,...description,criteria:row.criteria || '',
      urls:row.urls || [],images:imageInfo(row.question),askedAt:row.question?.askedAt || null,
      event:row.question?.event || null,actor:row.question?.actor?.kind || null,
      hasHistory:row.host==='local' && !!row.uid && !row.question?.event,
      context:row.question?.context || '',available:!!row.question?.available,
      revision:row.question?.revision || null,receipts:row.canReply ? await reply.receipts(row) : {},
      choices:row.choices || [],version:row.version ?? null,at:row.at ?? null,
      target:target(null)?.kind || null,children:(row.children || []).map((c,i)=>({title:c.title,lane:c.lane,workspace:c.workspace || '',jump:!!target(i)}))}
  })
  orca.panels.handle('openTaskFile',input=>openTaskFile(find(input),input,runCli))
  orca.panels.handle('illustration',async input=>{
    const row = find(input)
    if (row.question?.revision!==input.revision) return null
    return imageInfo(await illustrationFor(row))
  })
  orca.panels.handle('image',input=>imageChunk(find(input),input))
  orca.panels.handle('copySession',input=>copySessionLink(board,input.link))
  orca.panels.handle('jump',async input=>{
    const fromLink = input.link!=null
    const task = fromLink ? linkTarget(board,input.link) : find(input)
    const dest = resolveNavigationTarget(task,input.child)
    if (!dest) {
      if (fromLink) throw new Error('当前没有可打开的会话或工作区')
      throw new Error('没有可用的跳转目标')
    }
    return navigate(orca,task,input.child,runCli)
  })
  orca.panels.handle('mark',mark)
  orca.panels.handle('reply',async input=>{
    if (board.problems.length || Date.now()-board.at>90000) throw new Error('数据不完整，请先刷新')
    const task = find(input)
    try {
      return await reply(task,input)
    } finally {
      void reply.receipts(task).then(receipts=>{
        const key = String(input.choice?.index ?? 'manual')
        if (!input.answers && !receipts[key]) return
        const nextState = input.answers ? {receipts} : {key,status:receipts[key]}
        orca.panels.post('reply-state',{id:task.id,at:task.at,roundId:task.roundId ?? null,revision:task.question?.revision || null,...nextState})
      }).catch(()=>console.warn('答复状态同步失败'))
      // A collection begun before submission may still contain the old question.
      void schedule.afterCurrent()
    }
  })
  orca.panels.handle('visibility',(visible,ctx)=>{
    schedule.visibility(ctx.panel.id,visible===true)
    return true
  })
  orca.events.on('agent.status.changed',()=>schedule.signal())
  orca.events.on('workspace.changed',()=>{
    workspaceChanged = true
    schedule.signal()
  })
  void refresh()
}

export function registerPanelWidths(orca,serialize) {
  for (const key of ['sidebarWidth','drawerWidth']) {
    orca.panels.handle(key,width=>serialize(async ()=>{
      if (width == null) return (await orca.storage.get(key)) ?? null
      // A drawer width of zero restores its responsive default.
      if (!Number.isSafeInteger(width) || width < (key==='drawerWidth' ? 0 : 1)) {
        throw new Error('侧栏宽度无效')
      }
      await orca.storage.set(key,width)
      if (key==='drawerWidth') orca.panels.post('drawer-width',width)
      return width
    }))
  }
}
