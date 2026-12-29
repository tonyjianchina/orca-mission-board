// Orca's native links do not address arbitrary project and archived chats.
// Keep board links independent of card lifetime, title, path and tab IDs.
const uuid = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}'
const address = new RegExp('^orca-board://session/('+uuid+')\\?host=(local|'+uuid+')$','i')

export function sessionLink({host,jump}) {
  if (jump?.kind!=='session' && jump?.kind!=='chat') return null
  const link = 'orca-board://session/'+jump.session+'?host='+host
  return address.test(link) ? link : null
}

export function linkTarget(board,link) {
  const match = typeof link==='string' && link.length<128 && address.exec(link.trim())
  if (!match) throw new Error('原对话链接无效')
  const [,session,host] = match.map(value=>value.toLowerCase())
  if (!board?.hosts.some(h=>h.id===host)) throw new Error('请先连接原对话所在的主机')
  // Resolve workspace and Bot hints only from this host's current snapshot.
  // With no card, Orca can still reveal a closed session by its exact ID.
  const row = board.rows.find(r=>r.host===host && r.jump?.session===session && sessionLink(r))
  return {host,jump:row?.jump || {kind:'session',session}}
}
