import {t,locale} from './locale.js'
export const lanes = {unread:t('未读'),needs:t('待我处理'),running:t('进行中'),waiting:t('等待/计划'),done:t('最近完成'),quiet:t('静默工作区')}
export const short = {needs:t('待我'),running:t('进行'),waiting:t('等待'),done:t('完成')}
export const initial = {mode:'group',host:'all',owner:null,source:'all',lane:'',query:'',quiet:false,hideRead:false,row:false}
const types = {bot:'Bot',project:t('项目')}
const order = new Intl.Collator(locale,{numeric:true})

export function fullyReplied(choices,receipts) {
  return receipts.manual==='accepted' ||
    (choices.length>0 && choices.every((_,index)=>receipts[index]==='accepted'))
}

export function unansweredChoices(choices,receipts) {
  return choices.flatMap((choice,index)=>choice.replies.length && !receipts[index] ? [index] : [])
}

// Display names can repeat between hosts and between Bots and projects.
export function ownerKey(row) {
  return JSON.stringify([row.host,row.source,row.owner])
}

function keywords(query) {
  return query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean)
}

function matches(words,fields) {
  const text = fields.join(' ').toLocaleLowerCase()
  return words.every(word=>text.includes(word))
}

// Directory counts describe the surrounding scope, independent of the selected
// leaf and the board's text search. Quiet workspaces are reachable but not tasks.
export function directoryFor(board,state) {
  const all = state.host==='all'
  const hosts = new Map(board.hosts.map(h=>[h.id,{...h,needs:0,running:0}]))
  const owners = new Map()
  let total = 0
  for (const row of board.rows) {
    const host = hosts.get(row.host)
    if (!host) continue
    const inHost = all || state.host===row.host
    const visible = !(state.hideRead && row.read)
    if (inHost && visible && row.lane!=='quiet') total++
    if (state.source!=='all' && state.source!==row.source) continue
    const badge = row.lane==='needs' || row.lane==='running'
    if (visible && badge) host[row.lane]++
    if (row.lane==='done' && !row.read) host.unread = (host.unread || 0)+1
    if (!inHost) continue
    const id = ownerKey(row)
    if (!owners.has(id)) {
      owners.set(id,{id,host:row.host,hostName:host.name,source:row.source,type:types[row.source],
        name:row.owner || t('未命名'),needs:0,running:0,total:0,quiet:0})
    }
    const owner = owners.get(id)
    if (!visible) continue
    if (badge) owner[row.lane]++
    if (row.lane==='done' && !row.read) owner.unread = (owner.unread || 0)+1
    if (row.lane==='quiet') owner.quiet++
    else owner.total++
  }
  const parents = all ? [...hosts.values()] : Object.entries(types).map(([id,name])=>({id,name}))
  const entries = [...owners.values()].sort((a,b)=>
    Number(!a.total)-Number(!b.total) || a.source.localeCompare(b.source) || order.compare(a.name,b.name))
  const branches = parents.map(parent=>({
    ...parent,
    key:JSON.stringify([state.host,parent.id]),
    children:entries.filter(owner=>(all ? owner.host : owner.source)===parent.id)
  })).filter(branch=>branch.children.length || (all && state.source==='all'))
  return {hosts:[...hosts.values()],branches,owners,total}
}

export function searchDirectory(branches,query) {
  const words = keywords(query)
  if (!words.length) return branches
  return branches.map(branch=>({
    ...branch,
    children:branch.children.filter(owner=>matches(words,[owner.hostName,owner.type,owner.name]))
  })).filter(branch=>branch.children.length)
}

export function select(board,state,reading=[]) {
  const names = new Map(board.hosts.map(h=>[h.id,h.name]))
  const words = keywords(state.query)
  const columns = Object.keys(short).map(lane=>({lane,title:lanes[lane],rows:[]}))
  const byLane = new Map(columns.map(column=>[column.lane,column.rows]))
  const quiet = []
  byLane.set('quiet',quiet)
  for (const row of board.rows) {
    if (state.host!=='all' && row.host!==state.host) continue
    if (state.source!=='all' && row.source!==state.source) continue
    if (state.mode==='group' && state.owner && state.owner!==ownerKey(row)) continue
    if (state.hideRead && row.read) continue
    if (words.length && !matches(words,[row.title,row.context,row.note,row.owner,row.workspace,
      names.get(row.host),row.number && '#'+row.number])) continue
    byLane.get(row.lane).push(row)
  }
  const counts = Object.fromEntries(columns.map(column=>[column.lane,column.rows.length]))
  const done = byLane.get('done')
  const unread = done.filter(row=>!row.read)
  const positions = new Map(reading.map(({id,at},index)=>[id+'@'+at,index]))
  function position(row) {
    return positions.get(row.id+'@'+row.at) ?? (row.read ? Infinity : reading.length)
  }
  done.sort((a,b)=>position(a)-position(b) || b.at-a.at)
  const groups = columns.filter(column=>!state.lane || state.lane===column.lane)
  if (state.lane==='unread') {
    groups.push({lane:'done',title:t('未读'),rows:done.filter(row=>position(row)!==Infinity)})
  }
  return {counts,quiet,groups,unread}
}
