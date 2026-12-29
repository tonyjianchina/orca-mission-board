import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdir, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {DatabaseSync} from 'node:sqlite'
import {readBotSidebar} from './bot-sidebar.mjs'

const local = {host:{id:'local'},bots:[{id:'a'},{id:'b'},{id:'c'}]}
const remote = {host:{id:'other'},bots:[{id:'a'},{id:'b'}]}
const ranks = [
  {id:'a',hostId:'local',sidebarOrder:3},
  {id:'b',hostId:'local',sidebarOrder:1,createdAt:10},
  {id:'c',hostId:'local',sidebarOrder:1,createdAt:20}
]
const manual = [{id:'c'},{id:'b'},{id:'a'}]
const group = {id:'f',name:'工作',keys:['local/a','runtime:other/b','local/c'],folded:true}
const member = {folderId:'f',folderName:'工作'}

async function fixture(t, folders = [], sortBy = 'manual') {
  const directory = await mkdtemp(join(tmpdir(),'bot-sidebar-test-'))
  t.after(()=>rm(directory,{recursive:true,force:true}))
  const profile = join(directory,'profiles','test')
  const storage = join(directory,'Local Storage','leveldb')
  await mkdir(profile,{recursive:true})
  await mkdir(storage,{recursive:true})
  const index = join(directory,'orca-profile-index.json')
  await writeFile(index,JSON.stringify({activeProfileId:'test',profiles:[{id:'test'}]}))
  const path = join(profile,'profile-state.db')
  const db = new DatabaseSync(path)
  try {
    db.exec('CREATE TABLE profile_state_documents(domain TEXT PRIMARY KEY, payload TEXT)')
    const insert = db.prepare('INSERT INTO profile_state_documents VALUES (?,?)')
    insert.run('ui',JSON.stringify({botSidebarView:{sortBy},botSidebarFolders:{folders}}))
    insert.run('botsNewerAgents',JSON.stringify(ranks))
    insert.run('botOrder',JSON.stringify(['a','b','c']))
  } finally {
    db.close()
  }
  return {directory,index,path,storage,log:join(storage,'000004.log')}
}

function varint(n) {
  const bytes = []
  while (n >= 128) {
    bytes.push(128 | (n & 127))
    n >>>= 7
  }
  return Buffer.from([...bytes,n])
}

function keyFor(name) {
  return Buffer.from('_file://\0\x01orca.botSidebar'+name+'.v1')
}

// Small synthetic Chromium WriteBatches, including deletion records.
function batch(sequence, name, value) {
  const key = keyFor(name)
  const header = Buffer.alloc(12)
  header.writeBigUInt64LE(BigInt(sequence))
  header.writeUInt32LE(1,8)
  const parts = [header,Buffer.from([Number(value !== null)]),varint(key.length),key]
  if (value !== null) {
    const data = Buffer.from('\0'+JSON.stringify(value),'utf16le').subarray(1)
    parts.push(varint(data.length),data)
  }
  const payload = Buffer.concat(parts)
  const record = Buffer.alloc(7)
  record.writeUInt16LE(payload.length,4)
  record[6] = 1
  return Buffer.concat([record,payload])
}

test('manual ranks and creation times take precedence over legacy botOrder only on the matching host',async t=>{
  const {directory,path,storage} = await fixture(t)
  await rm(storage,{recursive:true})
  const before = await readFile(path)
  const input = [local,remote]
  const original = structuredClone(input)
  assert.deepEqual(await readBotSidebar(input,directory),{local:manual,other:remote.bots})
  assert.deepEqual(input,original)
  assert.deepEqual(await readFile(path),before)
})

test('only exact host-qualified IDs join a folder, never bare IDs, names, duplicates or stale keys',async t=>{
  const {directory} = await fixture(t,[{...group,keys:[...group.keys,'b','local/missing','local/a']},
    {id:'duplicate',name:'Copy',keys:['local/a']}])
  const data = await readBotSidebar([{...local,bots:[...local.bots,{id:'b',name:'missing'}]},remote],directory)
  assert.deepEqual(data.local,[{id:'a',...member},{id:'c',...member},{id:'b'}])
  assert.deepEqual(data.other,[{id:'b',...member},{id:'a'}])
})

test('folder pins and individual pins occupy independent slots, including folded and mixed-host folders',async t=>{
  const {directory,log} = await fixture(t)
  await writeFile(log,Buffer.concat([
    batch(1,'Folders',{folders:[group]}),
    batch(2,'Pins',{keys:['folder:f','local/a','local/a','missing'],folded:true})
  ]))
  const data = await readBotSidebar([local,remote],directory)
  assert.deepEqual(data.local,[{id:'c',...member,folderPinned:true},{id:'a',pinned:true},{id:'b'}])
  assert.deepEqual(data.other,[{id:'b',...member,folderPinned:true},{id:'a'}])
})

test('manual loose entries can precede folders, deletion wins over older logs and a stale profile mirror',async t=>{
  const {directory,log,storage} = await fixture(t,[group])
  await writeFile(log,Buffer.concat([
    batch(1,'Folders',{folders:[group],loose:['local/b','folder:f']}),
    batch(2,'Pins',{keys:['local/c']})
  ]))
  const read = async ()=>(await readBotSidebar([local],directory)).local
  assert.deepEqual(await read(),[{id:'c',pinned:true},{id:'b'},{id:'a',...member}])
  await writeFile(join(storage,'000002.log'),batch(3,'Pins',null))
  assert.deepEqual(await read(),[{id:'b'},{id:'a',...member},{id:'c',...member}])
  await writeFile(join(storage,'000003.log'),batch(4,'Folders',null))
  assert.deepEqual(await read(),manual)
})

test('truncated local storage falls back to the database, unreadable profile returns no override',async t=>{
  const {directory,log,path,index} = await fixture(t,[group])
  await writeFile(log,batch(1,'Pins',{keys:['local/b']}).subarray(0,-4))
  assert.deepEqual((await readBotSidebar([local],directory)).local,
    [{id:'a',...member},{id:'c',...member},{id:'b'}])
  await writeFile(path,'invalid database')
  assert.deepEqual(await readBotSidebar([local],directory),{})
  await rm(path)
  assert.deepEqual(await readBotSidebar([local],directory),{})
  await assert.rejects(readFile(path),{code:'ENOENT'})
  await rm(index)
  assert.deepEqual(await readBotSidebar([local],directory),{})
})

test('name sort ignores manual member ranks and loose placement',async t=>{
  const {directory,log} = await fixture(t,[],'name')
  await writeFile(log,batch(1,'Folders',{folders:[group],loose:['local/b','folder:f']}))
  const bots = [{id:'a',name:'Zulu'},{id:'c',name:'Alpha'},{id:'b',name:'Beta'}]
  const data = await readBotSidebar([{host:local.host,bots}],directory)
  assert.deepEqual(data.local,[{id:'c',...member},{id:'a',...member},{id:'b'}])
})

test('a compacted Snappy table supplies pins until superseded by a newer tombstone',async t=>{
  const {directory,storage,log} = await fixture(t)
  const tag = Buffer.alloc(8)
  tag.writeBigUInt64LE((7n << 8n) | 1n)
  const key = Buffer.concat([keyFor('Pins'),tag])
  function block(value) {
    const restarts = Buffer.alloc(8)
    restarts.writeUInt32LE(1,4)
    return Buffer.concat([Buffer.from([0,key.length,value.length]),key,value,restarts])
  }
  // Copy the restart offset from the zero padding in the sequence tag.
  const raw = block(Buffer.from('\x01{"keys":["local/a"]}'))
  const literal = raw.subarray(0,-8)
  const distance = literal.length - (3 + key.length - 4)
  const compressed = Buffer.concat([varint(raw.length),Buffer.from([60 << 2,literal.length-1]),
    literal,Buffer.from([1,distance,3 << 2]),raw.subarray(-4)])
  const trailer = Buffer.from([1,0,0,0,0])
  const index = block(Buffer.from([0,compressed.length]))
  const footer = Buffer.alloc(48)
  footer.set([compressed.length+trailer.length,index.length],2)
  footer.writeBigUInt64LE(0xdb4775248b80fb57n,40)
  await writeFile(join(storage,'000003.ldb'),Buffer.concat([compressed,trailer,index,Buffer.alloc(5),footer]))
  const read = async ()=>(await readBotSidebar([local],directory)).local
  assert.deepEqual(await read(),[{id:'a',pinned:true},{id:'c'},{id:'b'}])
  await writeFile(log,batch(8,'Pins',null))
  assert.deepEqual(await read(),manual)
})
