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
  function show(host,text) {
    dispose(host)
    host.classList.remove('markdown')
    host.replaceChildren()
    if (!text) return
    if (!renderDocument) return renderMarkdown(text,host)
    const content = el('div','chat-document')
    host.append(content)
    function fallback() {
      // Late errors must never replace the next selection or a newer note.
      if (content.parentNode!==host || !roots.has(host)) return
      dispose(host)
      renderMarkdown(text,host)
    }
    try {
      const unmount = renderDocument(content,text,()=>queueMicrotask(fallback))
      roots.set(host,unmount)
    } catch {
      renderMarkdown(text,host)
    }
  }
  function clear() {
    for (const host of roots.keys()) dispose(host)
  }
  return {show,clear}
}
