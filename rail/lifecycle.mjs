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

const root = import.meta.url.startsWith('file:') ? dirname(dirname(fileURLToPath(import.meta.url))) : null
export const pluginKey = root ? installationKey(root) : null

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

async function runRail(mode,expected) {
  if (!pluginKey || installationKey(root)!==pluginKey) throw Error('inactive')
  // restore.py explicitly targets /Applications/Orca.app. A second copy of
  // Orca must neither inspect that installation as its own nor change it.
  if (!realpathSync(process.execPath).startsWith('/Applications/Orca.app/Contents/')) throw Error('different_host')
  const python = await findPython(async file=>{
    // Apple's developer tools shim may prompt for an install on a clean Mac.
    if (file==='/usr/bin/python3') await run('/usr/bin/xcode-select',['-p'])
    await probePython(file)
  },'')
  if (!python) throw Error('unavailable')
  const args = ['-IB',join(root,'rail/restore.py'),mode]
  if (expected) args.push('--expected',expected)
  const {stdout} = await run(python,args,{timeout:24000,maxBuffer:16384,
    env:{HOME:homedir(),PATH:'/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin'}})
  return JSON.parse(stdout)
}

// Only the panel can request a change. A confirmation applies to the exact
// resource seen on this Mac, never to a future Orca build.
export function railController(execute=runRail) {
  let current = {active:false}
  let busy = false
  function describe(info,changed=false) {
    return {active:info.state==='present',version:info.version,hash:info.hash,changed}
  }
  const ready = execute('audit').then(info=>{ current = describe(info) }).catch(()=>{})
  return {
    async status() { await ready; return current },
    async change(input) {
      await ready
      if (busy || !current.hash || input?.confirm!==true || input.hash!==current.hash ||
          input.action!==(current.active?'revert':'enable')) throw Error('活动栏状态已变化，请刷新')
      busy = true
      try {
        current = describe(await execute(input.action,current.hash),true)
        return current
      } catch {
        try { current = describe(await execute('audit')) } catch { current = {active:false} }
        throw Error('无法更改活动栏，请继续从状态栏打开看板')
      } finally { busy = false }
    }
  }
}

export function railStatus(status,rail) {
  if (rail.active) {
    // A window already showing the button hides this item via entry.js.
    status.tooltip = status.tooltip.replace('打开跨主机任务看板 · ','打开跨主机任务看板 · 活动栏 · ').slice(0,256)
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
