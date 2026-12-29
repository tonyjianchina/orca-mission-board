import {t} from './locale.js'
import {el} from './dom.js'
import {renderMarkdown} from './markdown.js'

// One registry per open detail. Dispose the previous React root before
// replacing its content, including when a live progress note is refreshed.
export function detailDocuments(renderDocument) {
  const roots = new Map()
  function dispose(host) {
    const unmount = roots.get(host)
    roots.delete(host)
    unmount?.()
  }
  function show(host,text,decorate) {
    dispose(host)
    host.classList.remove('markdown')
    host.replaceChildren()
    if (!text) return
    function plain() {
      renderMarkdown(text,host)
      decorate?.(host)
    }
    if (!renderDocument) return plain()
    const content = el('div','chat-document')
    host.append(content)
    function fallback() {
      // Late errors must never replace the next selection or a newer note.
      if (content.parentNode!==host || !roots.has(host)) return
      dispose(host)
      plain()
    }
    try {
      const unmount = renderDocument(content,text,()=>queueMicrotask(fallback),decorate)
      decorate?.(content)
      roots.set(host,unmount)
    } catch {
      plain()
    }
  }
  function clear() {
    for (const host of roots.keys()) dispose(host)
  }
  return {show,clear}
}

// Keep file activation separate from external URLs. Never navigate to file://.
export function linkTaskFiles(node,files,open) {
  if (!files?.length) return
  for (const code of node.querySelectorAll('code')) {
    const file = code.textContent
    if (!files.includes(file) || code.closest('pre,a,button,[data-native-chat-code-block]') || code.childElementCount) continue
    const link = el('button','task-file',file)
    link.type = 'button'
    link.setAttribute('role','link')
    link.title = t('在原工作区打开 ')+file
    link.onclick = event=>{
      if (event.isTrusted) open(file,link)
    }
    code.replaceChildren(link)
  }
}
