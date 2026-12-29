const VISIBLE_POLL = 4_000
const BACKGROUND_POLL = 60_000
const LEASE = 15_000
const COALESCE = 250
const STALE = 90_000
const MAX_WAIT = STALE - 15_000

export function createRefreshScheduler(run) {
  const leases = new Map()
  let timer
  let disposed = false
  let current
  let queued
  let eventAt = Infinity
  let visibleAt = Infinity
  let finishedAt
  let duration = 0
  let failures = 0
  let retryBy = Infinity

  function hasVisiblePanel(now) {
    for (const [id,expires] of leases) {
      if (expires <= now) leases.delete(id)
    }
    if (!leases.size) visibleAt = Infinity
    return leases.size > 0
  }

  function nextDeadline(visible) {
    const signalAt = Math.min(eventAt,visibleAt)
    if (finishedAt == null) return signalAt

    const poll = visible ? VISIBLE_POLL : BACKGROUND_POLL
    const gap = visible ? 1_000 : 15_000
    const slow = duration > VISIBLE_POLL / 2 ? duration * 2 : 0
    const cooldown = failures ? poll * 2 ** failures : gap
    const earliest = finishedAt + Math.max(cooldown,slow)
    const requested = Math.min(finishedAt + poll,signalAt)

    // Leave room for the next collection before the board goes stale.
    const budget = Math.max(VISIBLE_POLL,STALE - duration)
    const latest = finishedAt + Math.min(MAX_WAIT,budget)
    return Math.min(Math.max(requested,earliest),latest,retryBy)
  }

  // All deadlines are anchored to the last completion or the first signal.
  // Recheck leases on wakeup, even if no panel sent an explicit hide.
  function schedule() {
    if (disposed || current) return
    clearTimeout(timer)
    const now = Date.now()
    const due = nextDeadline(hasVisiblePanel(now))
    if (due === Infinity) return
    if (due <= now) {
      if (visibleAt !== Infinity) start('visible')
      else if (eventAt !== Infinity) start('event')
      else start('timer')
      return
    }
    timer = setTimeout(schedule,due - now)
    timer.unref?.()
  }

  function visibility(id,visible) {
    if (disposed) return
    const now = Date.now()
    const wasVisible = hasVisiblePanel(now)
    if (visible) leases.set(id,now + LEASE)
    else leases.delete(id)
    if (wasVisible === (leases.size > 0)) return
    visibleAt = visible ? now + COALESCE : Infinity
    schedule()
  }

  function signal() {
    if (disposed || eventAt !== Infinity) return
    eventAt = Date.now() + COALESCE
    schedule()
  }

  async function collect(reason,request) {
    const startedAt = Date.now()
    let ok
    try { ok = await run(reason) === true }
    catch { ok = false }
    current = undefined
    request.resolve(ok)
    if (disposed) return

    finishedAt = Date.now()
    duration = Math.max(0,finishedAt - startedAt)
    failures = ok ? 0 : Math.min(failures + 1,5)
    // Allow one recovery attempt after a failure near the stale cutoff.
    // Once spent, the deadline must not cause an immediate retry loop.
    if (ok) retryBy = finishedAt + MAX_WAIT
    else if (finishedAt >= retryBy) retryBy = Infinity
    if (queued) start('manual')
    else schedule()
  }

  function start(reason) {
    clearTimeout(timer)
    eventAt = visibleAt = Infinity
    const request = queued ?? Promise.withResolvers()
    queued = undefined
    current = request
    void collect(reason,request)
    return request.promise
  }

  function refresh() {
    if (disposed) return Promise.resolve(false)
    return current?.promise ?? start('manual')
  }

  // All submissions during one collection share a single fresh successor.
  function afterCurrent() {
    if (!current || disposed) return refresh()
    queued ??= Promise.withResolvers()
    return queued.promise
  }

  function dispose() {
    disposed = true
    clearTimeout(timer)
    leases.clear()
    queued?.resolve(false)
    queued = undefined
  }

  return {signal,visibility,refresh,afterCurrent,dispose}
}
