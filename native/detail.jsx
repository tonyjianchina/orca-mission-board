import {t as dom,p as portals} from 'orca-client'
import {Card,Body,Option} from 'orca-card'
import {React,Runtime} from './bridge.jsx'

const {createRoot} = dom()
const {flushSync} = portals()
const local = {target:{kind:'local'}}

function Reply({reply,position,multi,pressed,disabled,onActivate}) {
  const props = {position,multi,pressed,disabled,onActivate}
  const id = React.useId()
  if (!/https?:\/\//i.test(reply.label+' '+(reply.detail || ''))) {
    return <Option {...props} reply={reply}/>
  }
  // A link is a separate target. Keep it outside the immediate-submit button.
  return <div className="bot-linked-option">
    <button type="button" aria-labelledby={id} aria-pressed={pressed}
      disabled={disabled} onClick={onActivate}><kbd>{pressed ? '✓' : position}</kbd></button>
    <div id={id}>
      <Body text={reply.label}/>
      {reply.detail && <Body text={reply.detail} className="text-xs text-muted-foreground"/>}
    </div>
    {reply.recommended && <span aria-label="推荐" title="推荐">★</span>}
  </div>
}

function Questions({decisions,onPick,onSubmit}) {
  return decisions.map(({question,replies,multi,picks,guide,disabled,hidden,submit},index)=>
    <section key={index} className="decision" onClickCapture={event=>{
      if (!event.isTrusted) event.stopPropagation()
    }}>
      <div className="question"><Body text={question}/></div>
      <p className="guide">{guide}</p>
      {!hidden && replies.length>0 && <div className="bot-options">
        {replies.map((reply,i)=>
          <Reply key={i} reply={reply} position={i+1} multi={multi}
            pressed={picks.has(i)} disabled={disabled} onActivate={()=>onPick(index,i)}/>)}
      </div>}
      {!hidden && submit && <button className="primary submit-picks" disabled={disabled || !picks.size}
        onClick={()=>onSubmit(index)}>提交所选</button>}
    </section>)
}

export function renderDocument(node,text,fallback) {
  const root = createRoot(node,{onUncaughtError:()=>{
    queueMicrotask(()=>{
      if (node.isConnected) fallback()
    })
  }})
  flushSync(()=>root.render(<Body text={text}/>))
  return ()=>root.unmount()
}

export function mount(node,{owner,eventId,actor,at,context,choices,source,waiting,preview,onError}) {
  const root = createRoot(node,{onUncaughtError:onError})
  const bot = {id:'owner'}
  const item = {uid:eventId,owner:{name:owner,botId:bot.id}}
  const images = (source?.names || []).map((name,index)=>({name,path:String(index)}))
  const data = {text:context,shape:{body:context,decisions:choices},images}
  const event = {id:eventId,at,actor:{kind:actor || 'bot',botId:bot.id},data}
  const entry = {event,waiting}
  let state = images
  let actions
  function render() {
    root.render(<Runtime.Provider value={{images:state,preview,runtimeContext:local}}>
      <Card bot={bot} item={item} entry={entry} latest quickReplies={actions}/>
    </Runtime.Provider>)
  }
  return {
    update(props) {
      actions = {children:<Questions {...props}/>}
      flushSync(render)
    },
    image(index,src) {
      state = state.map((image,i)=>i===index ? {...image,src} : image)
      render()
    },
    destroy(){root.unmount()}
  }
}
