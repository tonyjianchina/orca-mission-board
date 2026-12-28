import {createRequire} from 'node:module'
import {mkdtemp,writeFile,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {tmpdir} from 'node:os'
import {setTimeout as delay} from 'node:timers/promises'

// Only the verified, locally built component runs here. Never enable script
// execution, resource loading or IPC in the virtual document.
export async function createRenderer(directory,js) {
  const {JSDOM,VirtualConsole} = createRequire(join(directory,'package.json'))('jsdom')
  const {window} = new JSDOM('<!doctype html><body/>',{
    pretendToBeVisual:true,virtualConsole:new VirtualConsole()
  })
  globalThis.window = window
  for (const key of ['document','MutationObserver','DOMParser','XMLSerializer','Element','Node',
    'HTMLElement','SVGElement','HTMLDivElement','Document','DocumentFragment','NodeFilter']) globalThis[key] = window[key]
  for (const key of ['requestAnimationFrame','cancelAnimationFrame','getComputedStyle']) globalThis[key] = window[key].bind(window)
  const temp = await mkdtemp(join(tmpdir(),'mission-board-'))
  let renderDocument
  try {
    const path = join(temp,'document.mjs')
    await writeFile(path,js,{mode:0o600})
    ;({renderDocument} = await import(pathToFileURL(path)))
  } finally {
    await rm(temp,{recursive:true,force:true})
  }
  return async text=>{
    const host = document.createElement('div')
    document.body.append(host)
    let failed = false
    let unmount
    try {
      unmount = renderDocument(host,text,()=>{failed=true})
      for (let attempt=0; attempt<75; attempt++) {
        await delay(20)
        if (failed) return null
        const math = [...host.querySelectorAll('[data-math-source]')]
        const graphs = [...host.querySelectorAll('.mermaid-block')]
        if (math.every(el=>el.querySelector('.katex,.katex-error')) &&
            graphs.every(el=>el.querySelector('svg,.mermaid-error,pre'))) break
      }
      const html = host.innerHTML
      return Buffer.byteLength(JSON.stringify(html))<800000 ? html : null
    } finally {
      unmount?.()
      host.remove()
    }
  }
}
