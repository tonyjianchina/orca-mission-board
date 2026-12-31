import {english,t} from './locale.js'
import {$} from './dom.js'

// Community distribution only. Enable in source after both landing pages are verified.
const site = {
  live:true,
  zh:'https://mission-board.c6silab.com/#download',
  en:'https://mission-board.c6silab.com/en/#download'
}

export function setupFullEdition(api,report) {
  if (!site.live || (!api.shell?.openExternal && !api.host?.call)) return
  const url = english ? site.en : site.zh
  const link = $('fullEdition')
  const hint = $('editionHint')
  const edition = $('edition')
  edition.hidden = false
  edition.closest('.heading').classList.add('with-edition')
  link.onfocus = link.onpointerenter = ()=>{ hint.hidden = false }
  link.onkeydown = event=>{
    if (event.key==='Escape' && !hint.hidden) {
      hint.hidden = true
      event.preventDefault()
    }
    if (event.repeat && (event.key==='Enter' || event.key===' ')) event.preventDefault()
  }
  let pending = false
  link.onclick = async event=>{
    if (!event.isTrusted || pending || event.detail>1) return
    hint.hidden = true
    pending = true
    try {
      const result = api.shell?.openExternal ? await api.shell.openExternal(url) :
        await api.host.call('shell.openExternal',{url})
      if (result.reason==='consent-unavailable') report(t('请在 Orca 窗口中确认打开链接'))
    } catch {
      report(t('无法打开官网，请稍后重试'))
    } finally {
      pending = false
    }
  }
}
