import {execFile} from 'node:child_process'
import {constants,readFileSync,realpathSync} from 'node:fs'
import {access} from 'node:fs/promises'
import {homedir} from 'node:os'
import {basename,delimiter,dirname,isAbsolute,join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {promisify} from 'node:util'

const plugins = join(homedir(),'Library/Application Support/orca/plugins')

export function installationKey(root, directory = plugins) {
  const parent = dirname(root)
  const key = basename(parent)
  const hash = basename(root)
  if (dirname(parent)!==directory || !/^[\w-]+\.mission-board$/.test(key) ||
      !/^[0-9a-f]{64}$/.test(hash)) return null
  try {
    const script = join(root,'rail/restore.py')
    const manifest = JSON.parse(readFileSync(join(root,'orca-plugin.json'),'utf8'))
    if (manifest.id==='mission-board' && manifest.main==='worker.mjs' &&
        realpathSync(script)===script && readFileSync(join(parent,'current'),'utf8').trim()===hash) return key
  } catch { /* Uninstalled or replaced while starting. */ }
  return null
}

export const pluginKey = import.meta.url.startsWith('file:')
  ? installationKey(dirname(dirname(fileURLToPath(import.meta.url)))) : null

const run = promisify(execFile)

async function probePython(path) {
  await access(path,constants.X_OK)
  await run(path,['-IB','-c','import sys; sys.exit(sys.version_info < (3, 9))'],{timeout:3000})
}

export async function findPython(probe = probePython, path = process.env.PATH || '') {
  // Finder-launched workers can have a minimal PATH. Prefer standalone
  // installations before Apple's developer-tools shim.
  const directories = new Set(['/usr/local/bin','/opt/homebrew/bin','/usr/bin',...path.split(delimiter)])
  for (const directory of directories) {
    if (!isAbsolute(directory)) continue
    const python = join(directory,'python3')
    try {
      await probe(python)
      return python
    } catch { /* Missing, broken or too old. Only retry the probe, never startup. */ }
  }
  return null
}

export async function restoreRail() {
  // New point releases must pass the isolated loader and rail checks first.
  if (!pluginKey) {
    return {active:false,notice:'当前运行目录未识别为正式看板，已保留左下角入口'}
  }
  const script = fileURLToPath(new URL('./restore.py',import.meta.url))
  const python = await findPython()
  if (!python) {
    const notice = '看板活动栏未启用，已保留左下角入口 · 找不到可用的 Python 3.9 或更高版本'
    console.warn(notice)
    return {active:false,notice}
  }
  return new Promise(resolve=>{
    execFile(python,['-IB',script,'startup'],
      {timeout:30000,maxBuffer:16384}, (error,out)=>{
        let result
        try { result = JSON.parse(out) } catch { /* interrupted or missing runtime */ }
        if (!error && ['present','installed'].includes(result?.state)) {
          console.info('看板活动栏',JSON.stringify(result))
          resolve({active:true,installed:result.state==='installed',notice:''})
        } else if (!error && result?.state==='disabled') {
          resolve({active:false,notice:''})
        } else {
          const reason = result?.state==='review-required'
            ? '此版本需先通过隔离加载验证'
            : result?.reason || error?.code || '检查失败'
          const notice = '看板活动栏未启用，已保留左下角入口 · '+reason
          console.warn(notice)
          resolve({active:false,notice})
        }
      })
  })
}

export function railStatus(status,rail) {
  if (rail.active) {
    // A window already showing the button hides this item via entry.js.
    if (rail.installed) status.text += ' · ⌘R 显示左侧入口'
    status.tooltip = status.tooltip.replace('打开跨主机任务看板 · ','打开跨主机任务看板 · 活动栏 · ').slice(0,256)
  } else if (rail.notice) {
    status.text += ' · 活动栏异常'
    status.tooltip = (rail.notice+' · '+status.tooltip).slice(0,256)
    status.icon = 'warning'
    status.tone = 'warning'
  }
  return status
}

// Orca publishes a count and the maximum othersLastEventId of the unsnoozed
// items for each Bot. Only reconcile an exact match to that desktop snapshot.
export function botBadgeStatus(sources,board) {
  const signal = {id:'bot-replies',visible:false,text:String(board.at),tooltip:''}
  if (board.problems.length) return signal
  const answered = new Map(board.rows.filter(row=>row.replied && row.lane==='waiting')
    .map(row=>[row.id,row]))
  if (!answered.size) return signal
  for (const {host,items} of sources) {
    if (!host.id || !/^[\w.-]+$/.test(host.id)) continue
    const machine = host.id==='local' ? 'local' : 'runtime:'+host.id
    const groups = new Map()
    const unique = new Map(items.map(item=>[item.uid,item]))
    for (const item of unique.values()) {
      if (item.status!=='needs_you' || item.snoozedUntil>board.at) continue
      const id = item.owner?.botId
      if (!id || !/^[\w.-]+$/.test(id)) continue
      const group = groups.get(id) || {count:0,last:0,answered:0}
      const event = /^e([0-9]+)$/.exec(item.othersLastEventId)
      group.last = Math.max(group.last,event ? Number(event[1]) : NaN)
      group.count++
      const row = answered.get(host.id+'/item/'+item.uid)
      if (row?.jump?.bot===id && row.question?.event && row.question.event===item.question?.eventId) {
        group.answered++
      }
      groups.set(id,group)
    }
    for (const [bot,group] of groups) {
      if (!group.answered || !Number.isSafeInteger(group.last) || !group.last) continue
      // Only whole records fit in a hidden status item. Any unmatched Bot
      // falls back to its own current count, including on older clients.
      const row = [machine,bot,group.count,group.last,group.answered].join('/')
      const next = signal.tooltip ? signal.tooltip+';'+row : row
      if (next.length<=256) signal.tooltip = next
    }
  }
  return signal
}
