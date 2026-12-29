import {t} from './locale.js'
// The full local package replaces this entry. GitHub installs only receive
// rendered markup and scoped styles from the worker, never executable code.
import {renderMarkdown} from './markdown.js'
import {createDOMPurify} from './libs/dompurify.mjs'
import {copy,diagramViewer} from './document-tools.mjs'
import {webAddress} from './rich-text.js'

export const mount = null
const purifier = createDOMPurify(window)
const request = text=>window.orca.plugin.request('markdown',{text},{timeoutMs:12000})
let stylesheet
async function loadStyles() {
  for (let i=0;i<115;i++) {
    const css = await request(null)
    if (typeof css==='string' && css) {
      const sheet = new CSSStyleSheet()
      sheet.replaceSync(css)
      document.adoptedStyleSheets = [...document.adoptedStyleSheets,sheet]
      return
    }
    if (!css?.loading) break
    await new Promise(resolve=>setTimeout(resolve,1000))
  }
  throw Error(t('原生组件不可用'))
}

export function nativeFragment(html) {
  const content = purifier.sanitize(html,{
    RETURN_DOM_FRAGMENT:true,USE_PROFILES:{html:true,mathMl:true,svg:true,svgFilters:true},
    FORBID_TAGS:['style','script','iframe','img','image','video','audio','source','object','embed','form','input','use','foreignObject']
  })
  for (const a of content.querySelectorAll('a')) {
    if (!webAddress(a.getAttribute('href') || '')) a.removeAttribute('href')
    a.removeAttribute('xlink:href')
  }
  if (!content.querySelector('.native-chat-markdown')) throw Error(t('原生正文不可用'))
  return content
}

function preview(block,pre,button) {
  const tabs = block.querySelectorAll('.code-tabs button')
  const show = button===tabs[1]
  let view = block.querySelector('.html-preview')
  if (!view && show) {
    view = document.createElement('div')
    view.className = 'html-preview'
    // A static body only. Exclude styles, links, forms and resource loads.
    const body = purifier.sanitize(pre.textContent,{
      RETURN_DOM_FRAGMENT:true,ALLOWED_ATTR:[],ALLOW_DATA_ATTR:false,ALLOW_ARIA_ATTR:false,
      ALLOWED_TAGS:'div p span strong b em i u s small br hr h1 h2 h3 h4 h5 h6 pre code ul ol li blockquote table thead tbody tr td th section article header footer main'.split(' ')
    })
    view.attachShadow({mode:'open'}).append(body)
    pre.after(view)
  }
  if (view) view.hidden = !show
  pre.hidden = show
  for (const tab of tabs) tab.setAttribute('aria-pressed',String(tab===button))
}

async function interact(event) {
  if (!event.isTrusted) return
  const diagram = event.target.closest('.cursor-zoom-in')?.querySelector('.mermaid-block svg')
  if (diagram) {
    diagramViewer.openModal('diagram-viewer',{svg:new XMLSerializer().serializeToString(diagram)})
    return
  }
  const button = event.target.closest('button')
  const block = button?.closest('[data-native-chat-code-block]')
  const pre = block?.querySelector('pre[data-native-chat-code-content]')
  if (!pre) return
  if (button.closest('.code-tabs')) return preview(block,pre,button)
  if (button.classList.contains('code-copy')) {
    if (button.disabled) return
    button.disabled = true
    const icon = [...button.childNodes]
    button.textContent = await copy(pre.textContent.replace(/\n$/,'')) ? t('已复制') : t('请手动复制')
    setTimeout(()=>{
      button.replaceChildren(...icon)
      button.disabled = false
    },2000)
  } else if (button.hasAttribute('aria-pressed')) {
    const wrap = pre.classList.toggle('whitespace-pre-wrap')
    button.setAttribute('aria-pressed',String(wrap))
    button.title = wrap ? t('取消自动换行') : t('自动换行')
    button.setAttribute('aria-label',button.title)
  }
}

export function renderDocument(node,text,onError,decorate) {
  let disposed = false
  // Keep the detail readable during a cold build and across client upgrades.
  renderMarkdown(text,node)
  stylesheet ??= loadStyles().catch(error=>{ stylesheet = null; throw error })
  stylesheet.then(async ()=>{
    if (disposed) return
    const html = await request(text)
    if (disposed) return
    if (typeof html!=='string') throw Error(t('原生正文不可用'))
    node.replaceChildren(nativeFragment(html))
    node.classList.remove('markdown')
    decorate?.(node)
    node.addEventListener('click',interact)
  }).catch(()=>{if (!disposed) onError()})
  return ()=>{
    disposed = true
    node.removeEventListener('click',interact)
  }
}
