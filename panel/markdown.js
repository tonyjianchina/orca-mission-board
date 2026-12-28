import {el} from './dom.js'
import {MarkdownIt} from './libs/markdown-it.mjs'
import {createDOMPurify} from './libs/dompurify.mjs'

// The sidebar has to show the same Markdown the hosts write: tables, lists,
// inline code and links. Markdown-it parses GFM tables; DOMPurify keeps only
// the tags we allow and drops scripts and event attributes.
const parser = new MarkdownIt({html:false,linkify:true,breaks:false,typographer:false})
parser.renderer.rules.image = () => ''

let purifier
function sanitize(html) {
  if (!purifier) {
    // DOMPurify needs a window; in the panel this is the real document.
    if (typeof window === 'undefined') return ''
    purifier = createDOMPurify(window)
  }
  return purifier.sanitize(html,{ADD_ATTR:['target']})
}

function link(anchor) {
  const href = anchor.getAttribute('href') || ''
  if (!/^https?:\/\//i.test(href)) {
    anchor.replaceWith(...anchor.childNodes)
    return
  }
  anchor.href = href
  anchor.target = '_blank'
  anchor.rel = 'noopener noreferrer'
}

function tables(host) {
  for (const table of host.querySelectorAll('table')) {
    if (table.parentNode?.classList?.contains('markdown-table')) continue
    const wrap = el('div','markdown-table')
    table.replaceWith(wrap)
    wrap.append(table)
  }
}

// Render Markdown into `host` (which defaults to a fresh div). Returns the
// host so callers can append it or assert on it directly.
export function renderMarkdown(text,host=el('div','markdown')) {
  host.classList.add('markdown')
  host.replaceChildren()
  if (!text) return host
  const html = sanitize(parser.render(String(text)))
  // DOMPurify returns a string. Parse it in a detached container so the
  // browser does not run anything while we post-process the result.
  const template = document.createElement('template')
  template.innerHTML = html
  for (const anchor of template.content.querySelectorAll('a')) link(anchor)
  // Orca treats a paragraph consisting solely of bold text as a section label.
  for (const p of template.content.querySelectorAll('p')) {
    const strong = p.firstElementChild
    if (strong?.tagName==='STRONG' && p.childElementCount===1 &&
        p.textContent.trim()===strong.textContent.trim()) p.dataset.boldLine = ''
  }
  tables(template.content)
  host.append(template.content)
  return host
}
