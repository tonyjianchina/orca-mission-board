import {createHash} from 'node:crypto'
import {existsSync,readFileSync} from 'node:fs'
import {homedir} from 'node:os'
import {join} from 'node:path'
export const assets='/Applications/Orca.app/Contents/Resources/app.asar.unpacked/out/renderer/assets'
export const markdown='CommentMarkdown-DFiW04di.js'
export function cachedRenderer() {
  try {
    const read=name=>readFileSync(new URL(name,import.meta.url))
    const key=createHash('sha256').update(read('./package-lock.json')).digest('hex')
    const dest=join(homedir(),'Library/Caches/orca-mission-board',process.platform+'-'+process.arch+'-'+key)
    const files=Object.keys(JSON.parse(read('./assets.json')))
    if(!files.includes(markdown) || !files.every(f=>existsSync(join(assets,f)))) return null
    if(!['acorn','eslint-scope','esbuild','jsdom','postcss'].every(name=>existsSync(join(dest,'node_modules',name,'package.json')))) return null
    return dest
  } catch {return null}
}
