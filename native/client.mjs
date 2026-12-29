import {cachedRenderer} from './resources.mjs'
let reported=false
function fallback(reason) {
  if(!reported) console.info('使用 Markdown-it · '+reason)
  reported=true
  return null
}
import {fork} from 'node:child_process'
import {constants,existsSync} from 'node:fs'
import {access} from 'node:fs/promises'
import {delimiter,join} from 'node:path'

async function start() {
  const paths = ['/usr/local/bin','/opt/homebrew/bin','/usr/bin','/bin']
  for (const dir of paths) {
    const execPath = join(dir,'node')
    try { await access(execPath,constants.X_OK) } catch { continue }
    return fork(new URL('./service.mjs',import.meta.url),['--service'],{
      execPath,execArgv:[],stdio:['ignore','ignore','ignore','ipc'],
      env:{HOME:process.env.HOME,PATH:paths.join(delimiter)}
    })
  }
  throw Error('Node.js 不可用')
}

export function markdownService() {
  if (existsSync(new URL('./prebuilt',import.meta.url)) ||
      !cachedRenderer()) return fallback('无匹配的本地组件或缓存')
  const pending = new Map()
  let child,ready = false,sequence = 0
  function close(reason) {
    if (!child) return
    child.kill()
    child = null
    for (const resolve of pending.values()) resolve(null)
    if (reason) fallback(reason)
  }
  const startup = start().then(proc=>{
    child = proc
    const timer = setTimeout(()=>close('启动超时'),110000)
    proc.on('message',message=>{
      if (message.ready) {
        ready = true
        clearTimeout(timer)
        console.info('原生 Markdown 已就绪')
      } else if (message.error) close(message.error)
      else pending.get(message.id)?.(message.result)
    })
    proc.on('error',()=>close('进程不可用'))
    proc.on('exit',()=>{
      clearTimeout(timer)
      close('进程已退出')
    })
  }).catch(()=>fallback('无法启动 Node.js'))
  async function request(input) {
    await startup
    if (!child) return null
    if (!ready) return {loading:true}
    const text = input?.text
    if (pending.size>=12 || !(text===null || (typeof text==='string' && text.length<=20000))) return null
    return new Promise(resolve=>{
      const id = ++sequence
      const timer = setTimeout(()=>close('渲染超时'),10000)
      pending.set(id,result=>{
        clearTimeout(timer)
        pending.delete(id)
        resolve(result)
      })
      child.send({id,text},error=>{if (error) close('进程通信失败')})
    })
  }
  return {request,close}
}
