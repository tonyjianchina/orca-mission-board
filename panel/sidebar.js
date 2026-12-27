import {$} from './dom.js'

const minimum = 168
const defaultWidth = 228

export function setupSidebar(request,message) {
  const sidebar = $('sidebar')
  const grip = $('sidebarGrip')
  let preferred = defaultWidth
  let drag = null
  let edited = false

  // A smaller window temporarily limits the width without changing the saved value.
  function maximum() {
    return Math.max(minimum,Math.min(420,Math.floor(window.innerWidth * 0.44)))
  }

  function clamp(width) {
    return Math.max(minimum,Math.min(maximum(),Math.round(width)))
  }

  function apply(width) {
    const visible = clamp(width)
    sidebar.style.setProperty('--sidebar-width',visible+'px')
    grip.setAttribute('aria-valuemin',minimum)
    grip.setAttribute('aria-valuemax',maximum())
    grip.setAttribute('aria-valuenow',visible)
    grip.setAttribute('aria-valuetext',visible+' 像素')
  }

  function save(width) {
    edited = true
    preferred = clamp(width)
    apply(preferred)
    request('sidebarWidth',preferred).catch(()=>message('未能保存左侧栏宽度'))
  }

  function cancel() {
    if (!drag) return
    if (grip.hasPointerCapture(drag.id)) grip.releasePointerCapture(drag.id)
    drag = null
    grip.classList.remove('dragging')
    apply(preferred)
  }

  grip.onpointerdown = event=>{
    if (!event.isPrimary || event.button!==0 || drag) return
    event.preventDefault()
    grip.focus({preventScroll:true})
    grip.setPointerCapture(event.pointerId)
    grip.classList.add('dragging')
    drag = {id:event.pointerId,x:event.clientX,width:sidebar.offsetWidth}
  }
  grip.onpointermove = event=>{
    if (event.pointerId===drag?.id) apply(drag.width+event.clientX-drag.x)
  }
  grip.onpointerup = event=>{
    if (event.pointerId!==drag?.id) return
    const {width,x} = drag
    drag = null
    grip.classList.remove('dragging')
    const next = clamp(width+event.clientX-x)
    if (next!==width) save(next)
    else apply(preferred)
  }
  grip.onlostpointercapture = cancel
  grip.ondblclick = ()=>save(defaultWidth)
  grip.onkeydown = event=>{
    if (drag && event.key==='Escape') cancel()
    else if (!drag && event.key==='ArrowLeft') save(sidebar.offsetWidth-8)
    else if (!drag && event.key==='ArrowRight') save(sidebar.offsetWidth+8)
    else if (!drag && event.key==='Enter') save(defaultWidth)
    else return
    event.preventDefault()
  }
  window.addEventListener('resize',()=>{
    if (drag) cancel()
    else apply(preferred)
  })
  apply(preferred)
  request('sidebarWidth').then(width=>{
    if (edited || !Number.isSafeInteger(width)) return
    preferred = width
    if (!drag) apply(preferred)
  }).catch(()=>message('未能读取左侧栏宽度'))
}
