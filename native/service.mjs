import {cachedRenderer} from './resources.mjs'
import {createRenderer} from './render.mjs'

process.on('disconnect',()=>process.exit())
let phase = '客户端版本不匹配'
try {
  const directory=cachedRenderer()
  if (!directory) throw Error()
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
