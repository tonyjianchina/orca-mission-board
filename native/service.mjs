// The installed plugin is immutable. Only reuse existing pinned tools in a private
// cache, then load the verified local renderer in this child process only.
import {createHash} from 'node:crypto'
import {access,readFile} from 'node:fs/promises'
import {homedir} from 'node:os'
import {join} from 'node:path'
import {createRenderer} from './render.mjs'

async function dependencies() {
  const lock = await readFile(join(import.meta.dirname,'package-lock.json'))
  const key = createHash('sha256').update(lock).digest('hex')
  const cache = join(homedir(),'Library/Caches/orca-mission-board')
  const dest = join(cache,process.platform+'-'+process.arch+'-'+key)
  await access(join(dest,'node_modules'))
  return dest
}

process.on('disconnect',()=>process.exit())
let phase = '客户端版本不匹配'
try {
  await access('/Applications/Orca.app/Contents/Resources/app.asar.unpacked/out/renderer/assets/CommentMarkdown-DFiW04di.js')
  phase = '无法准备 npm 依赖'
  const directory = await dependencies()
  process.env.ORCA_BOARD_BUILD_DEPS = directory
  phase = '组件校验或构建失败'
  const {js,styles} = await import('./build.mjs')
  const render = await createRenderer(directory,js)
  if (!(await render('**OK**'))?.includes('<strong')) throw Error()
  let queue = Promise.resolve()
  process.on('message',({id,text})=>{
    queue = queue.then(async ()=>{
      const result = text===null ? styles : await render(text).catch(()=>null)
      if (process.connected) process.send({id,result})
    })
  })
  process.send({ready:true})
} catch {
  process.send({error:phase},()=>process.exit(1))
}
