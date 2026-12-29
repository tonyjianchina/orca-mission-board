import {day} from './sources.mjs'

// A request to acknowledge is valid for one observed completion only. Never
// replay requests after a restart or use the workspace-wide read operation.
export function readBridge() {
  const observed = new Map()
  const requested = new Map()
  function accept(rows, turns, now = Date.now()) {
    const changes = []
    const acknowledge = []
    if (!Array.isArray(turns)) return {changes,acknowledge}
    const targets = new Map()
    for (const row of rows) {
      if (row.lane !== 'done' || !row.native) continue
      const key = row.native.key
      targets.set(key, targets.has(key) ? null : row)
    }
    for (const [key,intent] of requested) {
      if (intent.expires < now || targets.get(key)?.native.at !== intent.at) requested.delete(key)
    }
    for (const turn of turns) {
      if (!Array.isArray(turn)) continue
      const [key, at, start, unread] = turn
      const row = targets.get(key)
      if (!row || row.native.at !== at || !Number.isSafeInteger(start) || start <= 0 ||
          !Number.isSafeInteger(at) || typeof unread !== 'boolean') continue
      const intent = requested.get(key)
      if (intent && intent.start === start && intent.id===row.id && intent.resultAt===row.at && unread) {
        acknowledge.push(key)
        continue
      }
      requested.delete(key)
      // Always compare with the durable snapshot in the worker. If a write
      // failed or the host declined an acknowledgement, the next poll heals it.
      changes.push({row,read:!unread})
      observed.set(key,{id:row.id,resultAt:row.at,start,at,unread,seen:now})
    }
    for (const [key,last] of observed) {
      if (!targets.has(key) || now-last.seen > 60000) observed.delete(key)
    }
    return {changes,acknowledge}
  }

  function request(rows, now = Date.now()) {
    for (const row of rows) {
      if (!row.native) continue
      const {key,at} = row.native
      const last = observed.get(key)
      if (last?.unread && last.at === at && last.id === row.id &&
          last.resultAt === row.at && now-last.seen <= 30000) {
        requested.set(key,{id:row.id,resultAt:row.at,at,start:last.start,expires:now+30000})
      }
    }
  }
  return {accept,request}
}

// Store the card summary for unread results that may disappear from the
// 24-hour query. Never archive reply destinations, chat history or actions.
export function completionState(board, previous, changes = []) {
  const seen = {...previous.seen}
  const inbox = {...previous.inbox}
  const since = previous.since ?? board.at
  for (const {row,read} of changes) {
    if (read) seen[row.id] = row.at
    else delete seen[row.id]
  }
  const changed = new Set(changes.map(c=>c.row.id))
  const done = new Map()
  for (const row of board.rows) {
    const {id,host,lane,at,title,source,owner,note,number} = row
    if (lane!=='done') {
      delete inbox[id]
      continue
    }
    done.set(id,at)
    if (at < since && !changed.has(id) && inbox[id]?.at !== at && seen[id]===undefined) {
      seen[id] = at
    }
    if (seen[id]===at) delete inbox[id]
    else {
      delete seen[id]
      inbox[id] = {id,host,lane,at,title,source,owner:owner || '',
        ...(row.botId ? {botId:row.botId} : {}),
        note:note?.slice(0,500) || '',number:number ?? null}
    }
  }
  for (const [id,at] of Object.entries(seen)) {
    if (at < board.at-day && done.get(id)!==at) delete seen[id]
  }
  return {since,seen,inbox}
}
