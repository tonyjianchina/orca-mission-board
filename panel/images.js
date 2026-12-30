import {t} from './locale.js'
import {$,button,el} from './dom.js'
import {linkedText} from './rich-text.js'

const media = $('media')
const viewer = $('viewer')
const stage = $('imageStage')
const full = $('fullImage')
let current
let controller

function zoom(original) {
  stage.classList.toggle('original',original)
  $('imageZoom').textContent = original ? t('适应窗口') : t('原图')
  stage.scrollTo(0,0)
}

function show(image) {
  current = image
  const images = [...media.querySelectorAll('img')]
  const index = images.indexOf(image)
  full.src = image.src
  full.alt = image.alt
  $('imageName').textContent = image.alt
  $('imageCount').textContent = (index+1)+' / '+images.length
  $('previousImage').disabled = !images.slice(0,index).some(img=>img.naturalWidth)
  $('nextImage').disabled = !images.slice(index+1).some(img=>img.naturalWidth)
  zoom(false)
  if (!viewer.open) viewer.showModal()
}

function step(offset) {
  const loaded = [...media.querySelectorAll('img')].filter(img=>img.naturalWidth)
  const next = loaded[loaded.indexOf(current)+offset]
  if (next) show(next)
}

$('previousImage').onclick = ()=>step(-1)
$('nextImage').onclick = ()=>step(1)
$('imageClose').onclick = ()=>viewer.close()
$('imageZoom').onclick = full.onclick = ()=>zoom(!stage.classList.contains('original'))
viewer.onkeydown = event=>{
  event.stopPropagation()
  if (event.key==='ArrowLeft' || event.key==='ArrowRight') {
    event.preventDefault()
    step(event.key==='ArrowLeft' ? -1 : 1)
  }
}
viewer.onclick = event=>{
  event.stopPropagation()
  if (event.target===stage || event.target===viewer) viewer.close()
}
viewer.onclose = ()=>{
  if (viewer.open) return
  current = null
  full.removeAttribute('src')
}

export function clearImages() {
  controller?.abort()
  if (viewer.open) viewer.close()
  media.replaceChildren()
}

async function loadImage(request,source,index) {
  const chunks = []
  let offset = 0
  do {
    const chunk = await request('image',{event:source.event,index,offset})
    chunks.push(chunk.data)
    offset = chunk.next
  } while (offset!==null)
  const ext = source.names[index].split('.').pop().toLowerCase()
  const type = /^(gif|webp|png|avif|bmp)$/.test(ext) ? ext : 'jpeg'
  return 'data:image/'+type+';base64,'+chunks.join('')
}

async function fillTile(tile,src) {
  const image = tile.querySelector('img')
  image.src = src
  await image.decode()
  tile.disabled = false
  if (viewer.open && current) {
    const before = image.compareDocumentPosition(current) & Node.DOCUMENT_POSITION_FOLLOWING
    $(before ? 'previousImage' : 'nextImage').disabled = false
  }
}

export async function displayImages(row,detail,api) {
  if (!detail.images && !detail.hasHistory) return
  if (row.host!=='local') {
    media.append(el('p','guide',t('配对主机上的图片请在原会话查看')))
    return
  }
  controller = new AbortController()
  const {signal} = controller
  const request = (method,params={})=>api.plugin.request(method,
    {id:row.id,revision:detail.revision,...params},{signal})
  try {
    const source = detail.images || await request('illustration')
    if (!source || signal.aborted) return
    if (detail.hasHistory) {
      const time = new Date(source.at).toLocaleString('zh-CN',{dateStyle:'short',timeStyle:'short'})
      media.append(el('h3','guide',t('最近图文 · ')+time))
      if (source.caption) media.append(linkedText(el('div','caption'),source.caption))
    }
    const grid = el('div','gallery')
    media.append(grid)
    const tiles = source.names.map((name,index)=>{
      const image = el('img','')
      image.alt = name
      const tile = button('thumbnail','',()=>show(image))
      tile.setAttribute('aria-label',t('放大图片 ')+(index+1)+' · '+name)
      tile.disabled = true
      tile.append(image)
      grid.append(tile)
      return tile
    })
    // Limit simultaneous transfers for tasks with many attachments.
    let next = 0
    async function loadNext() {
      while (!signal.aborted && next<source.names.length) {
        const index = next++
        const tile = tiles[index]
        try {
          const src = await loadImage(request,source,index)
          if (signal.aborted) return
          await fillTile(tile,src)
        } catch {
          if (signal.aborted) return
          tile.replaceWith(el('span','missing',t('图片不可用')))
        }
      }
    }
    await Promise.all([loadNext(),loadNext(),loadNext()])
  } catch {
    if (!signal.aborted) media.append(el('p','guide',t('图片读取失败，请在原会话查看')))
  }
}
