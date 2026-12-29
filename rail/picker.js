// This runs inside the existing rail React tree. The picker, agent inventory,
// catalogs, search, effort and speed controls all belong to the desktop app.
// Discovery verifies the three imports against NativeChatComposer before use.
async function openModelPicker(React,{jsx},mount,job,current) {
  const [{__MB_DROPDOWN__:Dropdown},{__MB_MENU__:useMenu},{__MB_ENTRIES__:useEntries}]=await Promise.all([
    import('./__MB_DROPDOWN__.js'),import('./__MB_MENU__.js'),import('./__MB_ENTRIES__.js')
  ])
  const {worktreeId,host,agent,value,anchor,guest}=job
  const local=host==='local'
  const menu=local?worktreeId:{workspace:{kind:'floating',runtimeEnvironmentId:host}}
  const detection=local?{kind:'local',worktreeId}:{kind:'runtime',environmentId:host,worktreeId}
  if (!current() || Date.now()>=job.deadline) return {error:'offline'}
  // A plugin webview has its own viewport and zoom. Anchor to its verified
  // host element, never to the last active tab or guessed screen coordinates.
  const frames=[...document.querySelectorAll('webview')].filter(n=>n.src===guest && n.clientWidth)
  const style={padding:0,width:'26rem',margin:'auto'}
  if (anchor && frames.length===1) {
    const rect=frames[0].getBoundingClientRect()
    const scale=rect.width/anchor.width
    const top=rect.top+anchor.top*scale
    const y=top>=308?top-300:rect.top+anchor.bottom*scale+4
    Object.assign(style,{margin:0,inset:'auto',top:'clamp(8px,'+y+'px,100vh - 304px)',
      left:'clamp(8px,'+(rect.left+anchor.right*scale)+'px - 26rem,100vw - 26rem - 8px)'})
  }
  return new Promise(resolve=>{
    let pick
    const finish=error=>{
      if (!timer) return
      clearTimeout(timer)
      timer=null
      mount(null)
      resolve(error || !current()?{error:'offline'}:{pick:pick??null})
    }
    let timer=setTimeout(()=>finish(true),job.deadline-Date.now())
    const close=()=>finish(false)
    function Menu() {
      const [draft,update]=React.useState(value)
      const [pane,show]=React.useState(value.agent)
      const {model}=useMenu(menu,true,detection)
      const entries=useEntries(local?worktreeId:undefined,model,true,pane)
        .filter(e=>e.surfaces.includes('chat')).map(e=>e.defaultSurface==='chat'?e:{...e,defaultSurface:'chat'})
      function onPick(agent,next,entry) {
        if (!next?.choices.model) return
        // Native drafts may contain terminal arguments and permissions. Only
        // return chat options, never the whole draft or the provider entry.
        const {model,options}=next.choices
        let {effort,serviceTier,fastMode}=options||{}
        // Changing models can delegate existing overrides to the session.
        // Keep supported settings visible while the menu is still open.
        const prev=draft.choices.options
        if (prev && draft.agent===agent && draft.choices.model!==model) {
          const m=entry?.catalog.models?.find(m=>m.id===model)
          if ((m?.chatEfforts??m?.efforts)?.some(e=>e.value===prev.effort)) effort??=prev.effort
          if (m?.serviceTiers?.some(t=>t.value===prev.serviceTier)) serviceTier??=prev.serviceTier
          if (m?.supportsFastMode && !m.serviceTiers?.length) fastMode??=prev.fastMode
        }
        const saved=JSON.parse(JSON.stringify({effort,serviceTier,fastMode}))
        pick={agent,model,...saved}
        update({agent,surface:'chat',choices:{model,options:saved}})
      }
      return jsx('dialog',{
        ref:node=>{if(node && !node.open) node.showModal()},
        closedby:'any',onClose:close,'aria-label':draft.agent,
        className:'bg-popover text-popover-foreground border rounded-lg shadow-lg',
        style,
        children:jsx(Dropdown,{entries,agent:draft.agent,keptAgent:agent,value:draft,draftScope:job,
          selectAgentOnTab:true,browseOnTab:true,flatModelList:true,variant:'switcher',
          inPopover:true,effortDefault:false,loadingAgents:model.placeholderCount,
          onPaneChange:show,onPick,onClose:close})
      })
    }
    // An incompatible internal component must not take down the desktop.
    class Boundary extends React.Component {
      componentDidCatch(){finish(true)}
      componentWillUnmount(){finish(true)}
      render(){return jsx(Menu,{})}
    }
    mount(jsx(Boundary,{}))
  })
}
