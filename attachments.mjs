import {constants} from 'node:fs'
import {open,realpath} from 'node:fs/promises'
import {homedir} from 'node:os'
import {join,relative} from 'node:path'
import {cli} from './sources.mjs'

const store = join(homedir(),'Library/Application Support/orca/agent-session-attachments')
const committed = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}\/[^/]+$/i
// Multiples of three can be joined as base64 below the 1 MiB panel reply limit.
const chunkSize = 720 * 1024

// Standalone comment image and caption reader (no internal Orca bundle loads).
export function readComment(data) {
  const images = Array.isArray(data?.images)
    ? data.images.flatMap(image =>
        typeof image === 'object' && image !== null &&
        typeof image.path === 'string' &&
        typeof image.name === 'string' &&
        Number.isSafeInteger(image.bytes) && image.bytes > 0
          ? [{path:image.path,name:image.name,bytes:image.bytes}]
          : [])
    : []
  const caption = data?.ask && typeof data.ask === 'object'
    ? (typeof data.ask.context === 'string' ? data.ask.context : '')
    : (typeof data?.text === 'string' ? data.text : '')
  return {images,caption}
}

export async function latestIllustration(row,run=cli) {
  if (row.host!=='local' || !row.uid || row.question?.event) return null
  const {item,events} = await run(row.host,['bot','item','show',String(row.number)])
  if (item.uid!==row.uid || item.version!==row.version || item.question) return null
  if (!Array.isArray(events)) return null
  for (let i = events.length - 1; i >= 0; i--) {
    const update = events[i]
    if (update?.kind!=='commented') continue
    const parsed = readComment(update.data)
    if (parsed.images.length) return {event:update.id,at:update.at,actor:update.actor,...parsed}
  }
  return null
}

// Only resolve an attachment from the selected item's own event. The frame
// supplies an index, never a filesystem path.
export async function imageChunk(row,input,root=store) {
  const {revision,event,index,offset} = input
  if (row.host!=='local' || !row.question || row.question.revision!==revision ||
      !Number.isSafeInteger(index) || !Number.isSafeInteger(offset) || offset<0 || offset%chunkSize) {
    throw new Error('图片请求无效')
  }
  const source = row.question.event ? row.question : await illustrationFor(row)
  const image = source?.images[index]
  if (!image || source.event!==event || !committed.test(relative(root,image.path)) ||
      await realpath(image.path)!==image.path) throw new Error('图片已失效')
  const file = await open(image.path,constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const stat = await file.stat()
    if (!stat.isFile() || stat.size!==image.bytes || stat.size>50*1024*1024 || offset>=stat.size) {
      throw new Error('图片已变化')
    }
    const data = Buffer.alloc(Math.min(stat.size-offset,chunkSize))
    const {bytesRead} = await file.read(data,0,data.length,offset)
    if (bytesRead!==data.length) throw new Error('图片读取不完整')
    return {data:data.toString('base64'),next:offset+bytesRead<stat.size ? offset+bytesRead : null}
  } finally {
    await file.close()
  }
}

export function imageInfo(source) {
  if (!source?.images?.length) return null
  return {event:source.event,at:source.at || null,caption:source.caption || '',
    actor:source.actor?.kind || null,
    names:source.images.map(image=>image.name)}
}

// A refresh replaces the row. Coalesce parallel reads of the same event.
export function illustrationFor(row) {
  row.illustration ??= latestIllustration(row).catch(error=>{
    delete row.illustration
    throw error
  })
  return row.illustration
}
