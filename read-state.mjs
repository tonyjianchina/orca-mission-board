import {randomUUID} from 'node:crypto'
import {day} from './sources.mjs'

// A timestamp is still used for old readers and for validating replies.
// Only evidence of another completion invalidates an existing read.
function completion(row, prior, change, since, seenAt, archived) {
  const {at,closedAt,resultHash} = row
  const fresh = prior && (!prior.id ||
    (closedAt && prior.closedAt && closedAt!==prior.closedAt) ||
    (resultHash && prior.hash && resultHash!==prior.hash))
  // Before 1.7 the receipt key used the completion timestamp. Adopt that
  // exact key only when a stored result matches on the first observation.
  // Subsequent rounds always get a new key, even at the same timestamp.
  const legacy = !prior && Number.isSafeInteger(at) && at>0 && (seenAt===at || archived?.at===at)
  const round = !prior || fresh
    ? {id:legacy ? at : randomUUID(),floor:prior?.start || prior?.floor || 0}
    : {...prior}
  round.at = at
  if (closedAt) round.closedAt = closedAt
  if (row.completedChat) round.chat = row.completedChat
  if (resultHash) round.hash = resultHash
  let read = !fresh && (seenAt!==undefined || (!prior && !archived && at<since))
  if (change) {
    read = change.read
    round.confirmed = read
  }
  return {round,read}
}

export function sameCompletion(row,target) {
  return row.id===target.id && row.lane==='done' && !!row.roundId && row.roundId===target.roundId
}

// Store the card summary for unread results that may disappear from the
// 24-hour query. Never archive reply destinations, chat history or actions.
export function completionState(board, previous, changes = []) {
  const seen = {...previous.seen}
  const inbox = {...previous.inbox}
  const rounds = {...previous.rounds}
  const since = previous.since ?? board.at
  const changed = new Map(changes.map(c=>[c.row.id,c]))
  const present = new Set()
  for (const row of board.rows) {
    const {id,host,lane,at,title,source,owner,note,number} = row
    present.add(id)
    if (lane!=='done') {
      // Absence (including an offline host) is not a transition. Only an
      // observed active task can end the prior round without a new result.
      if (lane!=='quiet' && (rounds[id]?.id || inbox[id] || seen[id]!==undefined)) {
        const prior = rounds[id]
        rounds[id] = {at:board.at,floor:prior?.start || prior?.floor || 0,
          ...(row.followUp && prior ? {chat:prior.chat,closedAt:prior.closedAt} : {})}
        delete seen[id]
      }
      delete inbox[id]
      continue
    }
    const {round,read} = completion(row,rounds[id],changed.get(id),since,seen[id],inbox[id])
    rounds[id] = round
    if (read) {
      seen[id] = at
      delete inbox[id]
    } else {
      delete seen[id]
      inbox[id] = {id,host,lane,at,title,source,owner:owner || '',
        ...(row.botId ? {botId:row.botId} : {}),
        ...(row.home ? {home:true} : {}),
        note:note?.slice(0,500) || '',number:number ?? null}
    }
  }
  for (const id of new Set([...Object.keys(seen),...Object.keys(rounds)])) {
    if (!present.has(id) && !inbox[id] && (rounds[id]?.at ?? seen[id]) < board.at-day) {
      delete seen[id]
      delete rounds[id]
    }
  }
  return {seen,inbox,rounds,since}
}
