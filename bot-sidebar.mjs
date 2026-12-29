import {execFile} from 'node:child_process'
import {readFile, readdir, lstat} from 'node:fs/promises'
import {homedir} from 'node:os'
import {join} from 'node:path'
import {promisify} from 'node:util'

const run = promisify(execFile)
const root = join(homedir(),'Library/Application Support/orca')

// The renderer keeps these two preferences in Chromium, outside profile-state.
// Read the file: origin directly, without opening a second LevelDB writer/lock.
const foldersKey = Buffer.from('_file://\0\x01orca.botSidebarFolders.v1')
const pinsKey = Buffer.from('_file://\0\x01orca.botSidebarPins.v1')
const maxBlock = 1024 * 1024

function check(ok) {
  if (!ok) throw new Error('Invalid sidebar storage')
}

class Reader {
  constructor(bytes, offset = 0) {
    this.bytes = bytes
    this.offset = offset
  }

  take(length) {
    const start = this.offset
    this.offset += length
    check(this.offset <= this.bytes.length)
    return this.bytes.subarray(start,this.offset)
  }

  varint() {
    let value = 0
    for (let shift = 0; shift < 32; shift += 7) {
      const byte = this.bytes.readUInt8(this.offset++)
      value += (byte & 127) * 2 ** shift
      if (byte < 128) return value
    }
    throw new Error('Invalid sidebar length')
  }
}

// Raw Snappy blocks use literals and overlapping backwards copies.
function decompress(bytes) {
  const input = new Reader(bytes)
  const length = input.varint()
  check(length <= maxBlock)
  const output = Buffer.alloc(length)
  let at = 0
  while (input.offset < bytes.length) {
    const tag = input.take(1)[0]
    const type = tag & 3
    const size = tag >>> 2
    if (type === 0) {
      const count = 1 + (size < 60 ? size : input.take(size-59).readUIntLE(0,size-59))
      check(at + count <= length)
      input.take(count).copy(output,at)
      at += count
    } else {
      const count = type === 1 ? 4 + (size & 7) : 1 + size
      const distance = type === 1 ? ((tag & 224) << 3) + input.take(1)[0]
        : input.take(type === 2 ? 2 : 4).readUIntLE(0,type === 2 ? 2 : 4)
      check(distance > 0 && distance <= at && at + count <= length)
      for (let i = 0; i < count; i++, at++) output[at] = output[at-distance]
    }
  }
  check(at === length)
  return output
}

function* blockEntries(file, handle) {
  const offset = handle.varint()
  const size = handle.varint()
  const compression = file.readUInt8(offset+size)
  check(size <= maxBlock && compression <= 1)
  const data = file.subarray(offset,offset+size)
  const block = compression ? decompress(data) : data
  const end = block.length - 4 * (1 + block.readUInt32LE(block.length-4))
  const input = new Reader(block)
  let key = Buffer.alloc(0)
  while (input.offset < end) {
    const shared = input.varint()
    const suffix = input.varint()
    const length = input.varint()
    check(shared <= key.length && shared + suffix <= 65536)
    key = Buffer.concat([key.subarray(0,shared),input.take(suffix)])
    yield [key,input.take(length)]
  }
  check(input.offset === end)
}

// SSTable index separators identify the candidate block for each user key.
// The final eight bytes of internal keys encode sequence number and tombstone.
function readTable(file, record) {
  check(file.length >= 48 && file.readBigUInt64LE(file.length-8) === 0xdb4775248b80fb57n)
  const footer = new Reader(file,file.length-48)
  footer.varint() // skip metaindex offset and size
  footer.varint()
  const pending = new Set([foldersKey,pinsKey])
  for (const [separator,handle] of blockEntries(file,footer)) {
    const upper = separator.subarray(0,-8)
    const candidates = [...pending].filter(key=>key.compare(upper)<=0)
    if (!candidates.length) continue
    for (const [key,value] of blockEntries(file,new Reader(handle))) {
      const tag = key.readBigUInt64LE(key.length-8)
      record(key.subarray(0,-8),tag >> 8n,Number(tag & 255n),value)
    }
    for (const key of candidates) pending.delete(key)
    if (!pending.size) break
  }
}

function readBatch(batch, record) {
  const input = new Reader(batch)
  let sequence = input.take(8).readBigUInt64LE()
  const count = input.take(4).readUInt32LE()
  for (let i = 0; i < count; i++) {
    const type = input.take(1)[0]
    check(type <= 1)
    const key = input.take(input.varint())
    const value = type ? input.take(input.varint()) : null
    record(key,sequence++,type,value)
  }
  check(input.offset === batch.length)
}

function readLog(file, record) {
  let fragments = []
  for (let start = 0; start < file.length; start += 32768) {
    const block = new Reader(file.subarray(start,start+32768))
    while (block.offset + 7 <= block.bytes.length) {
      const header = block.take(7)
      const type = header[6]
      if (!type) break
      const fragment = block.take(header.readUInt16LE(4))
      if (type === 1) readBatch(fragment,record)
      else if (type === 2) fragments = [fragment]
      else {
        check(fragments.length && (type === 3 || type === 4))
        fragments.push(fragment)
        if (type === 4) {
          readBatch(Buffer.concat(fragments),record)
          fragments = []
        }
      }
    }
  }
  check(!fragments.length)
}

function preference(value) {
  if (!value || value.length > maxBlock || value[0] > 1) return null
  try { return JSON.parse(value.toString(value[0] ? 'latin1' : 'utf16le',1)) }
  catch { return null }
}

async function readPreferences(directory) {
  const latest = new Map()
  function record(key,sequence,type,value) {
    const target = key.equals(pinsKey) ? pinsKey : key.equals(foldersKey) ? foldersKey : null
    if (!target || latest.get(target)?.sequence >= sequence) return
    latest.set(target,{sequence,value:type === 1 ? value : null})
  }
  const files = (await readdir(directory)).filter(name=>/^\d+\.(log|ldb)$/.test(name))
  let budget = 8 * maxBlock
  check(files.length <= 64)
  for (const name of files) {
    const path = join(directory,name)
    const stat = await lstat(path)
    budget -= stat.size
    check(stat.isFile() && budget >= 0)
    const data = await readFile(path)
    check(data.length === stat.size)
    if (name.endsWith('.log')) readLog(data,record)
    else readTable(data,record)
  }
  const folders = latest.get(foldersKey)
  return {
    // A tombstone takes precedence over a lagging profile mirror.
    layout:folders?.value === null ? {folders:[]} : preference(folders?.value),
    pins:preference(latest.get(pinsKey)?.value)
  }
}

const sidebarQuery = `
  SELECT json_object(
    'sortBy',json_extract(ui,'$.botSidebarView.sortBy'),
    'folders',json_extract(ui,'$.botSidebarFolders.folders'),
    'bots',(
      SELECT json_group_array(json_object(
        'id',json_extract(bot.value,'$.id'),
        'hostId',json_extract(bot.value,'$.hostId'),
        'rank',json_extract(bot.value,'$.sidebarOrder'),
        'created',json_extract(bot.value,'$.createdAt')
      ))
      FROM profile_state_documents, json_each(payload) AS bot
      WHERE domain='botsNewerAgents' AND bot.type='object'
    )
  ) FROM (SELECT (SELECT payload FROM profile_state_documents WHERE domain='ui') AS ui)
`

async function readProfile(directory) {
  const index = JSON.parse(await readFile(join(directory,'orca-profile-index.json'),'utf8'))
  const id = index.activeProfileId
  check(typeof id === 'string' && /^[\w-]+$/.test(id) && index.profiles.some(p=>p.id===id))
  const profile = join(directory,'profiles',id)
  const db = join(profile,'profile-state.db')
  check((await lstat(profile)).isDirectory() && (await lstat(db)).isFile())
  const {stdout} = await run('/usr/bin/sqlite3',
    ['-init','/dev/null','-batch','-readonly',db,sidebarQuery],{timeout:1000,maxBuffer:maxBlock})
  return JSON.parse(stdout)
}

function validId(id) {
  return typeof id === 'string' && id.length > 0 && id.length <= 256
}

function layoutOf(layout, fallback) {
  const folders = new Map()
  const seen = new Set()
  const source = Array.isArray(layout?.folders) ? layout.folders : fallback
  for (const folder of Array.isArray(source) ? source : []) {
    if (!validId(folder?.id)) continue
    const key = 'folder:' + folder.id
    if (folders.has(key) || typeof folder.name !== 'string' ||
        !folder.name.trim() || !Array.isArray(folder.keys)) continue
    const members = []
    for (const member of folder.keys) {
      if (!validId(member) || seen.has(member) || member.startsWith('folder:')) continue
      seen.add(member)
      members.push(member)
    }
    folders.set(key,{id:folder.id,name:folder.name.trim(),members})
  }
  const loose = []
  for (const key of Array.isArray(layout?.loose) ? layout.loose : []) {
    if (!validId(key) || seen.has(key)) continue
    if (key.startsWith('folder:') && (!folders.has(key) || !loose.length)) continue
    seen.add(key)
    loose.push(key)
  }
  return {folders,loose}
}

function hostRows(hostId, bots, profile, layout, pins) {
  const nativeHost = hostId === 'local' ? 'local' : 'runtime:' + encodeURIComponent(hostId)
  const entries = new Map()
  const ranks = new Map(profile.bots.filter(bot=>bot.hostId===nativeHost).map(bot=>[bot.id,bot]))
  for (const bot of bots) {
    if (!validId(bot?.id) || bot.id.includes('/') || bot.server) continue
    entries.set(nativeHost+'/'+bot.id,bot)
  }
  // The legacy botOrder array is not the renderer's drag order.
  const manual = profile.sortBy === 'manual'
  const order = [...entries.keys()]
  if (manual) {
    const rank = key=>ranks.get(entries.get(key).id)
    const number = value=>Number.isFinite(value) ? value : -Infinity
    order.sort((a,b)=>number(rank(a)?.rank)-number(rank(b)?.rank) ||
      number(rank(b)?.created)-number(rank(a)?.created))
  } else if (profile.sortBy === 'name') {
    const collator = new Intl.Collator(undefined,{sensitivity:'base'})
    order.sort((a,b)=>collator.compare(entries.get(a).name,entries.get(b).name))
  }

  const {folders,loose} = layout
  const memberOf = new Map()
  for (const folder of folders.values()) {
    for (const key of folder.members) memberOf.set(key,folder)
  }
  const result = []
  const pinned = new Set(Array.isArray(pins?.keys) && pins.keys.every(validId) ? pins.keys : [])
  function emit(key) {
    const folder = folders.get(key)
    if (folder) {
      const members = manual ? folder.members : order.filter(id=>memberOf.get(id)===folder)
      for (const member of members) {
        if (pinned.has(member) || !entries.has(member)) continue
        const row = {id:entries.get(member).id,folderId:folder.id,folderName:folder.name}
        if (pinned.has(key)) row.folderPinned = true
        result.push(row)
        entries.delete(member)
      }
    } else if (entries.has(key)) {
      const row = {id:entries.get(key).id}
      if (pinned.has(key)) row.pinned = true
      result.push(row)
      entries.delete(key)
    }
  }

  // An individually pinned bot occupies its own row, even inside a pinned folder.
  for (const key of pinned) emit(key)
  const placed = new Set(manual ? loose : [])
  for (const key of folders.keys()) if (!placed.has(key)) emit(key)
  for (const key of order) if (!placed.has(key) && !memberOf.has(key)) emit(key)
  for (const key of placed) emit(key)
  return result
}

export async function readBotSidebar(hosts, directory = root) {
  if (!Array.isArray(hosts) || !hosts.length) return {}
  try {
    const profile = await readProfile(directory)
    const prefs = await readPreferences(join(directory,'Local Storage','leveldb')).catch(()=>({}))
    const layout = layoutOf(prefs.layout,profile.folders)
    const rows = new Map()
    for (const source of hosts) {
      const id = source?.host?.id
      if (!validId(id) || !Array.isArray(source.bots)) continue
      rows.set(id,hostRows(id,source.bots,profile,layout,prefs.pins))
    }
    return Object.fromEntries(rows)
  } catch {
    return {}
  }
}
