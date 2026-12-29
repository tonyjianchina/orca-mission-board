// This opt-in control belongs to the worker, never to Orca's installed files.
const preference = 'residentRail-v1'
const messages = new Set(['starting','waiting','visible','existing','permission','layout',
  'covered','hostWindow','hostPanel','floating','menu','modal','occupied','overlay','checking','busy','host','tools','build','failed'])
const count = n=>Number.isSafeInteger(n) && n>=0 ? Math.min(999999,n) : 0

export function createResident({storage,launch,open,clean=async()=>{},notify=()=>{}}) {
  let enabled=false,stopped=false,changing=false,opening=false,generation=0
  let child,pending,retry,restarts=0,state='off',latest=[0,0,0,0]
  const status = ()=>({enabled,state})
  function describe(next) {
    if (state===next) return
    state = next
    notify(status())
  }
  function end() {
    ++generation
    clearTimeout(retry)
    child?.stop()
    child = null
  }
  function schedule() {
    if (!enabled || stopped || restarts>=3) return
    retry = setTimeout(()=>{ void start() },[1000,4000,15000][restarts++])
    retry.unref?.()
  }
  async function start() {
    if (stopped || !enabled) return
    end()
    const id = generation
    const current = ()=>id===generation && enabled && !stopped
    describe('starting')
    const job = Promise.resolve().then(()=>launch({
      async event(line) {
        if (!current()) return
        if (messages.has(line)) { describe(line); return }
        if (line!=='open' || opening || !child || state!=='visible') return
        opening = true
        try {
          await open(child.pid,current,()=>state==='visible')
          if (current()) child.send('done')
        } catch {
          if (current()) child.send('failed')
        } finally { opening = false }
      },
      exit() {
        if (!current()) return
        ++generation
        child = null
        if (['permission','busy','host'].includes(state)) return
        describe('failed')
        schedule()
      }
    }))
    pending = job
    try {
      const active = await job
      if (!current()) return active.stop()
      child = active
      child.send('stats '+latest.join(' '))
    } catch (error) {
      if (!current()) return
      describe(messages.has(error?.message)?error.message:'failed')
      if (state==='failed') schedule()
    } finally {
      if (pending===job) pending = null
    }
  }
  const ready = (async()=>{
    try {
      enabled = (await storage.get(preference))===true
      if (enabled) await start()
    } catch { if (!stopped) describe('failed') }
  })()
  return {
    ready,status,
    update({needs,running,unread},english) {
      latest = [count(needs),count(running),count(unread),english?1:0]
      child?.send('stats '+latest.join(' '))
    },
    async change(input) {
      await ready
      if (stopped || changing || input?.confirm!==true || typeof input.enabled!=='boolean')
        throw Error('请确认左侧图标设置')
      changing = true
      try {
        if (input.enabled!==enabled) {
          await storage.set(preference,input.enabled)
          enabled = input.enabled
        }
        if (stopped) return status()
        if (!enabled) {
          end()
          describe('off')
          await pending?.catch(()=>{})
          await clean()
        } else if (!child) {
          restarts = 0
          await start()
        }
        return status()
      } finally { changing=false }
    },
    async stop() {
      stopped = true
      end()
    }
  }
}
