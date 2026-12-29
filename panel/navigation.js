import {t} from './locale.js'
import {$,active,button,el} from './dom.js'
import {lanes,searchDirectory} from './filter.js'

const small = matchMedia('(max-width:555px)')
const hostIcon = id => id==='local' ? 'mac' : 'air'
const quietOnly = owner => owner.quiet>0 && !owner.total

function icon(name) {
  const node = el('i','icon '+name)
  node.setAttribute('aria-hidden','true')
  return node
}

function badges(node,counts) {
  if (counts.unread) {
    const dot = el('i','unread-dot')
    dot.title = counts.unread+t(' 个未读结果')
    dot.setAttribute('aria-label',dot.title)
    node.append(dot)
  }
  for (const lane of ['needs','running']) {
    if (!counts[lane]) continue
    const badge = el('span','badge '+lane,counts[lane])
    badge.title = lanes[lane]+' '+counts[lane]+t(' 项')
    badge.setAttribute('aria-label',badge.title)
    node.append(badge)
  }
}

export function navigation({changeScope,showGroups}) {
  const directory = $('directory')
  const search = $('findGroup')
  const folded = new Set()
  const searchFolded = new Set()
  const openQuiet = new Set()
  const folds = () => search.value.trim() ? searchFolded : folded
  let treeOpen = true
  let state,scope,options

  function clearSearch() {
    search.value = ''
    searchFolded.clear()
  }

  function chooseHost(host) {
    if (state.mode==='group') {
      treeOpen = true
      clearSearch()
      directory.scrollTop = 0
    }
    changeScope({host})
  }

  function renderHosts() {
    const focused = document.activeElement.dataset.host
    options = [{id:'all',name:t('全部主机')},...scope.hosts]
    $('machine').replaceChildren(...options.map(h=>new Option(h.name,h.id,false,state.host===h.id)))
    const tabs = $('hosts')
    tabs.replaceChildren(...options.map(host=>{
      const node = button('','',()=>chooseHost(host.id))
      node.dataset.host = host.id
      node.title = host.name
      active(node,host.id===state.host)
      node.append(icon(host.id==='all' ? 'all-hosts' : hostIcon(host.id)),el('span','label',host.name))
      if (state.mode==='status' || state.host!=='all') badges(node,host)
      return node
    }))
    if (focused) [...tabs.children].find(b=>b.dataset.host===focused)?.focus({preventScroll:true})
    const current = tabs.querySelector('.active')
    if (current.offsetLeft<tabs.scrollLeft || current.offsetLeft+current.offsetWidth>tabs.scrollLeft+tabs.clientWidth) {
      tabs.scrollLeft = current.offsetLeft - (tabs.clientWidth-current.offsetWidth)/2
    }
  }

  function updateFoldAction() {
    const action = $('foldAll')
    action.hidden = !directory.querySelector('.parent')
    action.textContent = directory.querySelector('.parent[aria-expanded=true]') ? t('全部收起') : t('全部展开')
  }

  // Mutate just the branch. Folding never resets a task, a draft or the board scroll.
  function setOpen(parent,open) {
    if (parent.classList.contains('quiet-toggle')) {
      if (open) openQuiet.add(parent.dataset.key)
      else openQuiet.delete(parent.dataset.key)
    } else if (open) folds().delete(parent.dataset.key)
    else folds().add(parent.dataset.key)
    parent.setAttribute('aria-expanded',String(open))
    parent.nextElementSibling.hidden = !open
  }

  function ownerNode(owner) {
    const entry = button('entry','',()=>chooseOwner(owner))
    entry.dataset.owner = owner.id
    entry.setAttribute('aria-current',String(owner.id===state.owner))
    entry.title = [owner.hostName,owner.type,owner.name].join(' · ')
    if (quietOnly(owner)) {
      entry.classList.add('idle')
      entry.title += t(' · 静默工作区')
    }
    entry.setAttribute('aria-label',entry.title)
    entry.append(icon(owner.source),el('span','label',owner.name))
    badges(entry,owner)
    return entry
  }

  function quietProjects(branch,owners,children) {
    const list = el('div','quiet-projects')
    list.id = children.id+'-quiet'
    list.hidden = !openQuiet.has(branch.key)
    const toggle = button('quiet-toggle','',()=>setOpen(toggle,list.hidden))
    toggle.dataset.key = branch.key
    toggle.setAttribute('aria-controls',list.id)
    toggle.setAttribute('aria-expanded',String(!list.hidden))
    toggle.classList.toggle('has-selection',owners.some(owner=>owner.id===state.owner))
    toggle.append(el('i','chev'),t('静默项目'),el('small','',owners.length))
    list.append(...owners.map(ownerNode))
    children.append(toggle,list)
  }

  function branchNode(branch,index) {
    const section = el('section','branch')
    const parent = button('parent','',()=>{
      setOpen(parent,parent.getAttribute('aria-expanded')!=='true')
      updateFoldAction()
    })
    const children = el('div','children')
    children.id = 'branch-'+index
    children.hidden = folds().has(branch.key)
    parent.dataset.key = branch.key
    parent.setAttribute('aria-controls',children.id)
    parent.setAttribute('aria-expanded',String(!children.hidden))
    parent.classList.toggle('has-selection',branch.children.some(owner=>owner.id===state.owner))
    parent.append(el('i','chev'))
    if (state.host==='all') parent.append(icon(hostIcon(branch.id)))
    parent.title = branch.name
    parent.append(el('span','label',branch.name))
    if (state.host==='all') {
      const counts = {needs:0,running:0,unread:0}
      for (const owner of branch.children) {
        counts.needs += owner.needs
        counts.running += owner.running
        counts.unread += owner.unread || 0
      }
      badges(parent,counts)
    } else parent.append(el('small','',branch.children.length))
    const idle = []
    for (const owner of branch.children) {
      if (quietOnly(owner) && !search.value.trim()) idle.push(owner)
      else children.append(ownerNode(owner))
    }
    if (idle.length) quietProjects(branch,idle,children)
    if (!branch.children.length) children.append(el('span','no-match',t('暂无 Bot 或项目')))
    section.append(parent,children)
    return section
  }

  function updatePlaceholder() {
    if (!state) return
    const full = state.host==='all' ? t('查找主机、Bot 或项目') : t('查找 Bot 或项目')
    search.placeholder = search.clientWidth < 180 ? t('查找分组') : full
  }
  new ResizeObserver(updatePlaceholder).observe(search)

  function renderTree() {
    if (!state) return
    const grouped = state.mode==='group'
    $('sidebar').hidden = !grouped || (small.matches && !treeOpen)
    $('treeButton').hidden = !grouped
    $('treeButton').setAttribute('aria-expanded',String(!$('sidebar').hidden))
    if ($('sidebar').hidden) return
    $('allTasks').setAttribute('aria-current',String(!state.owner && state.source==='all'))
    $('allCount').textContent = scope.total
    updatePlaceholder()
    const branches = searchDirectory(scope.branches,search.value)
    const focused = document.activeElement
    const key = directory.contains(focused) && (focused.dataset.owner || focused.dataset.key)
    directory.replaceChildren(...branches.map(branchNode))
    if (!branches.length) directory.append(el('div','no-match',t('没有匹配的分组')))
    if (key) {
      const old = [...directory.querySelectorAll('button')].find(b=>b.dataset.owner===key ||
        (b.dataset.key===key && b.className===focused.className))
      old?.focus({preventScroll:true})
    }
    updateFoldAction()
  }

  function unfold(owner) {
    const branch = scope.branches.find(b=>b.children.includes(owner))
    if (branch) {
      folded.delete(branch.key)
      if (quietOnly(owner)) openQuiet.add(branch.key)
    }
    clearSearch()
    treeOpen = true
  }

  function locate() {
    directory.querySelector('.entry[aria-current=true]')?.scrollIntoView({block:'nearest',inline:'nearest'})
  }

  function chooseOwner(owner) {
    unfold(owner)
    changeScope({owner:owner.id,quiet:quietOnly(owner)})
    locate()
  }

  function step(direction) {
    if (!state) return
    const choices = state.owner ? scope.branches.flatMap(branch=>
      branch.children.filter(owner=>!quietOnly(owner) || openQuiet.has(branch.key) || owner.id===state.owner)) : options
    const index = choices.findIndex(item=>item.id===(state.owner || state.host))
    if (index<0) return
    const next = choices[(index+direction+choices.length)%choices.length]
    if (state.owner) chooseOwner(next)
    else chooseHost(next.id)
  }

  function render(view,data) {
    state = view
    scope = data
    const owner = scope.owners.get(state.owner)
    $('source').hidden = !!owner
    $('focus').hidden = !owner
    $('stepLabel').textContent = owner ? t('切换分组') : t('切换主机')
    $('reveal').replaceChildren()
    if (owner) {
      const prefix = owner.host==='local' ? t('本机') : owner.hostName
      const label = state.host==='all' ? prefix+' / '+owner.name : owner.name
      $('reveal').append(icon(owner.source),el('span','label',label))
      $('reveal').title = t('定位到 ')+[owner.hostName,owner.type,owner.name].join(' · ')
    }
    renderHosts()
    renderTree()
  }

  $('machine').onchange = event=>chooseHost(event.target.value)
  $('treeButton').onclick = ()=>{
    treeOpen = !treeOpen
    renderTree()
  }
  $('allTasks').onclick = $('clearOwner').onclick = ()=>chooseHost(state.host)
  $('foldAll').onclick = ()=>{
    const expand = !directory.querySelector('.parent[aria-expanded=true]')
    for (const parent of directory.querySelectorAll('.parent')) setOpen(parent,expand)
    updateFoldAction()
  }
  $('reveal').onclick = ()=>{
    showGroups()
    unfold(scope.owners.get(state.owner))
    renderTree()
    locate()
  }
  $('previous').onclick = ()=>step(-1)
  $('next').onclick = ()=>step(1)
  for (const b of $('source').children) b.onclick = ()=>{
    if (state?.mode==='group') clearSearch()
    changeScope({source:b.dataset.source})
  }
  directory.onkeydown = event=>{
    const node = event.target.closest('button')
    if (!node || event.isComposing) return
    if (node.dataset.key && ['ArrowLeft','ArrowRight'].includes(event.key)) {
      event.preventDefault()
      setOpen(node,event.key==='ArrowRight')
      updateFoldAction()
    }
    if (event.key==='ArrowDown' || event.key==='ArrowUp') {
      event.preventDefault()
      const visible = [...directory.querySelectorAll('button')].filter(b=>!b.closest('[hidden]'))
      const index = visible.indexOf(node)+(event.key==='ArrowDown' ? 1 : -1)
      if (index<0) search.focus()
      else visible[index]?.focus()
    }
  }
  search.oninput = ()=>{
    searchFolded.clear()
    renderTree()
    directory.scrollTop = 0
  }
  search.onkeydown = event=>{
    if (event.isComposing) return
    const first = [...directory.querySelectorAll('.entry')].find(b=>!b.closest('[hidden]'))
    if (first && event.key==='Enter') {
      event.preventDefault()
      first.click()
      directory.querySelector('[aria-current=true]')?.focus({preventScroll:true})
    } else if (first && event.key==='ArrowDown') {
      event.preventDefault()
      first.focus()
    } else if (event.key==='Escape') {
      event.preventDefault()
      clearSearch()
      renderTree()
      search.blur()
    }
  }
  document.addEventListener('keydown',event=>{
    if (event.isComposing || event.defaultPrevented || event.target.matches('textarea,select,[contenteditable]')) return
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase()==='k') {
      event.preventDefault()
      showGroups()
      treeOpen = true
      renderTree()
      search.focus()
      search.select()
      return
    }
    if (event.metaKey || event.ctrlKey || event.altKey || event.target.matches('input')) return
    if (event.key==='[' || event.key===']') {
      event.preventDefault()
      step(event.key==='[' ? -1 : 1)
    }
  })
  small.addEventListener('change',renderTree)
  return {render}
}
