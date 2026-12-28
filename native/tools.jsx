import {h} from 'orca-client'
const React = h()

export function useToggle(_key,initial) {
  const [open,setOpen] = React.useState(initial)
  return {open,setOpen}
}
export const PlainCode = ({code})=>code
const languages = new Map(Object.entries({
  js:'JavaScript',javascript:'JavaScript',ts:'TypeScript',typescript:'TypeScript',
  py:'Python',python:'Python',sh:'Shell',bash:'Bash',html:'HTML',css:'CSS',
  sql:'SQL',json:'JSON',yaml:'YAML',md:'Markdown',cpp:'C++',rs:'Rust'
}))
export const languageLabel = value=>languages.get(value.toLowerCase()) || value

export function HtmlTabs({previewing,previewAvailable,onChange}) {
  return <div className="code-tabs" role="group" aria-label="HTML 视图">
    <button type="button" aria-pressed={!previewing} onClick={()=>onChange(false)}>代码</button>
    <button type="button" aria-pressed={previewing} disabled={!previewAvailable} onClick={()=>onChange(true)}>预览</button>
  </div>
}

async function copy(text) {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    // Some isolated panels allow gesture-driven copy but not async clipboard access.
    const active = document.activeElement
    const field = document.createElement('textarea')
    field.readOnly = true
    field.value = text
    field.style.cssText = 'position:fixed;top:0;left:-9999px'
    document.body.append(field)
    try {
      field.select()
      return document.execCommand('copy')
    } catch { return false }
    finally {
      field.remove()
      active?.focus({preventScroll:true})
    }
  }
}

export function CopyCode({text,label}) {
  const [feedback,setFeedback] = React.useState('')
  React.useEffect(()=>{
    if (!feedback) return
    const timer = setTimeout(()=>setFeedback(''),2000)
    return ()=>clearTimeout(timer)
  },[feedback])
  async function click(event) {
    if (!event.isTrusted) return
    setFeedback(await copy(text)?'已复制':'请手动复制')
  }
  return <button className="code-copy" type="button" onClick={click} aria-label={feedback || label} title={feedback || label}>
    {feedback || <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <rect x="8" y="8" width="13" height="13" rx="2"/><path d="M16 5V4a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h1"/>
    </svg>}
  </button>
}

// Orca's Mermaid component forwards its sanitized SVG to the desktop modal
// store. Keep this viewer in the panel so keyboard events stay in the dialog.
export const diagramViewer = {
  openModal(kind,{svg}) {
    if (kind!=='diagram-viewer') return
    const diagram = new DOMParser().parseFromString(svg,'image/svg+xml').documentElement
    if (diagram.localName!=='svg') return
    const modal = document.createElement('dialog')
    modal.className = 'diagram-viewer chat-document'
    modal.setAttribute('aria-label','图表预览')
    const bar = document.createElement('div')
    const viewport = document.createElement('div')
    viewport.className = 'diagram-scroll'
    viewport.append(document.importNode(diagram,true))
    const image = viewport.firstElementChild
    // The inline SVG from the transcript is capped to the sidebar width.
    image.style.maxWidth = 'none'
    let zoom = 1
    function changeZoom(scale) {
      zoom = Math.min(5,Math.max(.5,scale))
      image.style.width = Math.round(zoom*100)+'%'
      reset.textContent = Math.round(zoom*100)+'%'
    }
    function button(name,label,action) {
      const b = document.createElement('button')
      b.type = 'button'
      b.setAttribute('aria-label',name)
      b.title = name
      b.textContent = label
      b.onclick = action
      bar.append(b)
      return b
    }
    button('缩小','−',()=>changeZoom(zoom/1.25))
    const reset = button('适应宽度','100%',()=>changeZoom(1))
    button('放大','＋',()=>changeZoom(zoom*1.25))
    button('关闭图表','×',()=>modal.close()).autofocus = true
    modal.append(bar,viewport)
    modal.onkeydown = e=>e.stopPropagation()
    modal.onclose = ()=>modal.remove()
    document.body.append(modal)
    changeZoom(1)
    modal.showModal()
  }
}
