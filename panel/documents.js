import {t} from './locale.js'
import {renderMarkdown} from './markdown.js'

export function detailDocuments() {
  const hosts = new Set()
  function show(host,text,decorate) {
    hosts.add(host)
    host.classList.remove('markdown')
    host.replaceChildren()
    if (!text) return
    renderMarkdown(text,host)
    decorate?.(host)
  }
  function clear() {
    for (const host of hosts) {
      host.classList.remove('markdown')
      host.replaceChildren()
    }
    hosts.clear()
  }
  return {show,clear}
}

// Keep file activation separate from external URLs. Never navigate to file://.
export function linkTaskFiles(node,files,open) {
  if (!files?.length) return
  for (const code of node.querySelectorAll('code')) {
    const file = code.textContent
    if (!files.includes(file) || code.closest('pre,a,button') || code.childElementCount) continue
    const link = document.createElement('button')
    link.type = 'button'
    link.className = 'task-file'
    link.textContent = file
    link.setAttribute('role','link')
    link.title = t('在原工作区打开 ')+file
    link.onclick = event=>{
      if (event.isTrusted) open(file,link)
    }
    code.replaceChildren(link)
  }
}
