import {t} from './locale.js'
export async function copy(text) {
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

// Orca's Mermaid component forwards its sanitized SVG to the desktop modal
// store. Keep this viewer in the panel so keyboard events stay in the dialog.
export const diagramViewer = {
  openModal(kind,{svg}) {
    if (kind!=='diagram-viewer') return
    const diagram = new DOMParser().parseFromString(svg,'image/svg+xml').documentElement
    if (diagram.localName!=='svg') return
    const modal = document.createElement('dialog')
    modal.className = 'diagram-viewer chat-document'
    modal.setAttribute('aria-label',t('图表预览'))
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
    button(t('缩小'),'−',()=>changeZoom(zoom/1.25))
    const reset = button(t('适应宽度'),'100%',()=>changeZoom(1))
    button(t('放大'),'＋',()=>changeZoom(zoom*1.25))
    button(t('关闭图表'),'×',()=>modal.close()).autofocus = true
    modal.append(bar,viewport)
    modal.onkeydown = e=>e.stopPropagation()
    modal.onclose = ()=>modal.remove()
    document.body.append(modal)
    changeZoom(1)
    modal.showModal()
  }
}
