import {t} from './locale.js'
import {$} from './dom.js'

export function setupSidebars(request,message) {
  setupGrip(request,message,{
    id:'sidebar',label:t('左侧栏'),direction:1,minimum:168,defaultWidth:228,
    maximum:()=>Math.max(168,Math.min(420,Math.floor(window.innerWidth * .44)))
  })
  // Zero leaves the responsive CSS default in control, including after reset.
  return setupGrip(request,message,{
    id:'drawer',label:t('详情栏'),direction:-1,minimum:280,defaultWidth:0,
    maximum:()=>Math.max(1,window.innerWidth-32)
  })
}

function setupGrip(request,message,{id,label,direction,minimum,defaultWidth,maximum}) {
  const panel = $(id)
  const grip = $(id+'Grip')
  const property = '--'+id+'-width'
  const key = id+'Width'
  let preferred = defaultWidth
  let drag = null
  let edited = false

  // A smaller window temporarily limits the width without changing the saved value.
  function clamp(width) {
    return Math.min(maximum(),Math.max(minimum,Math.round(width)))
  }

  function apply(width) {
    const visible = width ? clamp(width) : 0
    if (visible) panel.style.setProperty(property,visible+'px')
    else panel.style.removeProperty(property)
    if (panel.hidden && !visible) return
    const current = visible || panel.offsetWidth
    grip.setAttribute('aria-valuemin',Math.min(minimum,maximum()))
    grip.setAttribute('aria-valuemax',maximum())
    grip.setAttribute('aria-valuenow',current)
    grip.setAttribute('aria-valuetext',current+t(' 像素'))
  }

  function restore(width) {
    if (!Number.isSafeInteger(width) || width<0) return
    preferred = width
    if (!drag) apply(preferred)
  }

  function save(width) {
    edited = true
    restore(width)
    request(key,width).catch(()=>message(t('未能保存')+label+t('宽度')))
  }

  function cancel() {
    if (!drag) return
    const {id} = drag
    drag = null
    if (grip.hasPointerCapture(id)) grip.releasePointerCapture(id)
    grip.classList.remove('dragging')
    apply(preferred)
  }

  grip.onpointerdown = event=>{
    if (!event.isPrimary || event.button!==0 || drag) return
    event.preventDefault()
    grip.focus({preventScroll:true})
    grip.setPointerCapture(event.pointerId)
    grip.classList.add('dragging')
    drag = {id:event.pointerId,x:event.clientX,width:panel.offsetWidth}
  }
  grip.onpointermove = event=>{
    if (event.pointerId===drag?.id) apply(clamp(drag.width+direction*(event.clientX-drag.x)))
  }
  grip.onpointerup = event=>{
    if (event.pointerId!==drag?.id) return
    const {width,x} = drag
    drag = null
    grip.classList.remove('dragging')
    const next = clamp(width+direction*(event.clientX-x))
    if (next!==width) save(next)
    else apply(preferred)
  }
  grip.onlostpointercapture = grip.onpointercancel = event=>{
    if (event.pointerId===drag?.id) cancel()
  }
  grip.ondblclick = ()=>save(defaultWidth)
  grip.onkeydown = event=>{
    if (drag && event.key==='Escape') cancel()
    else if (!drag && (event.key==='ArrowLeft' || event.key==='ArrowRight')) {
      const width = panel.offsetWidth
      const next = clamp(width+direction*(event.key==='ArrowLeft' ? -8 : 8))
      if (next!==width) save(next)
    } else if (!drag && event.key==='Enter') save(defaultWidth)
    else return
    event.preventDefault()
  }
  function refresh() {
    if (drag) cancel()
    else apply(preferred)
  }
  window.addEventListener('resize',refresh)
  refresh()
  request(key).then(width=>{
    if (!edited) restore(width)
  }).catch(()=>message(t('未能读取')+label+t('宽度')))
  return {refresh,cancel,sync(width) {
    edited = true
    restore(width)
  }}
}
