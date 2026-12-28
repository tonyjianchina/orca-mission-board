// Runs once in the desktop Bot catalog module. Only the per-Bot display count
// is adjusted. Native items, question data and chat/permission counts stay in Orca.
var boardReplies = [], boardUntil = 0, boardTimer, boardSeen = false
function boardCount(bot, count) {
  if (!count || !boardReplies?.length || Date.now() >= boardUntil) return count
  const row = boardReplies.find(([host,id])=>host===bot.hostId && id===bot.id)
  if (!row) return count
  const [,,total,last,n] = row
  return +total===count && +last===Sve(bot) && +n>0 && +n<=count ? count-n : count
}
function boardUpdate(state) {
  boardSeen = true
  clearTimeout(boardTimer)
  const keys = Object.keys(state || {}).filter(key => /^[\w-]+\.mission-board$/.test(key) && state[key]?.['bot-replies'])
  const data = keys.length === 1 && state[keys[0]]['bot-replies']
  const age = Date.now()-Number(data?.text)
  const old = boardReplies
  boardReplies = []
  if (data?.visible===false && age>=0 && age<90000 && typeof data.tooltip==='string' && data.tooltip.length<=256) {
    boardUntil = Number(data.text)+90000
    boardReplies = data.tooltip.split(';').filter(row=>/^[\w:.-]+\/[\w.-]+\/\d+\/\d+\/\d+$/.test(row)).map(row=>row.split('/'))
    if (boardReplies.length) boardTimer = setTimeout(boardUpdate,90000-age)
  }
  if (String(old)===String(boardReplies)) return
  ma.notify()
  for (const [host,id] of [...old,...boardReplies]) aa.forEach(fn=>fn(g0e(host,id)))
}
try {
  const plugins = window.api.plugins
  plugins.onStatusBarChanged(boardUpdate)
  plugins.statusBarState().then(state=>{if (!boardSeen) boardUpdate(state)}).catch(()=>{})
} catch {
  // No desktop plugin bridge in this renderer.
}
