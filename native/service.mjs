// The installed plugin is immutable. Prepare pinned build tools in a private
// cache, then load the verified local renderer in this child process only.
import {execFile} from 'node:child_process'
import {createHash} from 'node:crypto'
import {access,copyFile,mkdir,mkdtemp,readFile,rename,rm} from 'node:fs/promises'
import {homedir} from 'node:os'
import {dirname,join} from 'node:path'
import {promisify} from 'node:util'
import {createRenderer} from './render.mjs'

async function dependencies() {
  const lock = await readFile(join(import.meta.dirname,'package-lock.json'))
  const key = createHash('sha256').update(lock).digest('hex')
  const cache = join(homedir(),'Library/Caches/orca-mission-board')
  const dest = join(cache,process.platform+'-'+process.arch+'-'+key)
  await mkdir(cache,{recursive:true,mode:0o700})
  try {
    await access(join(dest,'node_modules'))
    return dest
  } catch { /* Cold start. Publish only a completed install. */ }
  const temp = await mkdtemp(join(cache,'install-'))
  try {
    for (const file of ['package.json','package-lock.json']) {
      await copyFile(join(import.meta.dirname,file),join(temp,file))
    }
    await promisify(execFile)(join(dirname(process.execPath),'npm'),[
      'ci','--ignore-scripts','--no-audit','--no-fund','--prefer-offline',
      '--registry=https://registry.npmjs.org/','--fetch-retries=1','--fetch-timeout=20000'
    ],{cwd:temp,timeout:90000})
    try { await rename(temp,dest) } catch (err) {
      if (!['ENOTEMPTY','EEXIST'].includes(err.code)) throw err
      await access(join(dest,'node_modules'))
    }
    return dest
  } finally {
    await rm(temp,{recursive:true,force:true})
  }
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
