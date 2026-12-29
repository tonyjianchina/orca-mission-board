import {t} from './locale.js'
import {el} from './dom.js'

// Keep the original text around links, including punctuation in Chinese prose.
const pattern = /\[([^\]\n]+)\]\((https?:\/\/(?:[^\s()<>]|\([^\s()]*\))+)\)|https?:\/\/[^\s<>"\x60，。！？、；：（）【】《》“”‘’]+/gi

export function webAddress(value) {
  if (!/^https?:\/\//i.test(value)) return null
  try {
    const url = new URL(value)
    return url.username || url.password ? null : url.href
  } catch {
    return null
  }
}

export function linkedText(node,text='') {
  node.replaceChildren()
  if (!text) return node
  let start = 0
  for (const match of text.matchAll(pattern)) {
    let bare = match[0].replace(/[.,;:!?'…\]}]+$/u,'')
    if (bare.endsWith(')')) {
      const extra = bare.split(')').length-bare.split('(').length
      if (extra>0) bare = bare.slice(0,-Math.min(extra,bare.match(/\)+$/)[0].length))
    }
    const href = webAddress(match[2] || bare)
    if (!href) continue
    const anchor = el('a','',match[1] || bare)
    anchor.href = href
    anchor.title = href
    anchor.rel = 'noopener noreferrer'
    anchor.target = '_blank'
    node.append(text.slice(start,match.index),anchor)
    start = match.index+(match[2] ? match[0] : bare).length
  }
  node.append(text.slice(start))
  return node
}

export function handleLinks(drawer,api,report) {
  // Native Markdown stops propagation in React's link handler. Intercept it
  // before the event reaches the card, especially inside a reply option.
  async function open(event) {
    const link = event.target.closest('a')
    if (!link) return
    event.preventDefault()
    event.stopPropagation()
    const href = webAddress(link.getAttribute('href') || '')
    if (!event.isTrusted || !href) return
    try {
      const result = api.shell ? await api.shell.openExternal(href) :
        await api.host.call('shell.openExternal',{url:href})
      if (result.reason==='consent-unavailable') report(t('请在 Orca 窗口中确认打开链接'))
    } catch {
      report(t('无法打开链接，可复制链接地址'))
    }
  }
  drawer.addEventListener('click',open,true)
  drawer.addEventListener('auxclick',event=>{if (event.button===1) void open(event)},true)
}
