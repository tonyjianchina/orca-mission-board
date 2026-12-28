// Local-only build for Orca 1.4.324. Keep the renderer code out of the repository.
import {createHash} from 'node:crypto'
import {cpSync,mkdirSync,readFileSync,writeFileSync,renameSync,rmSync} from 'node:fs'
import {createRequire} from 'node:module'
import {basename,join,resolve} from 'node:path'

const markdownOnly = process.argv.includes('--markdown-only')
const root = resolve(import.meta.dirname,'..')
const load = createRequire(resolve(process.env.ORCA_BOARD_BUILD_DEPS || join(root,'.orca/native-detail'),'package.json'))
const {parse} = load('acorn')
const {analyze} = load('eslint-scope')
const {build} = load('esbuild')
const assets = '/Applications/Orca.app/Contents/Resources/app.asar.unpacked/out/renderer/assets'
const card = 'BotItemCommentCard-CiASWMO_.js'
const content = 'bot-item-status-name-BGiM3rbB.js'
const viewer = 'NativeChatMediaViewer-m8bu-Twh.js'
const markdown = 'CommentMarkdown-DFiW04di.js'
const shared = 'I18nProvider-BPrCT72Y.js'
const client = 'client-BM5Wn_0H.js'
const diagrams = 'use-mermaid-diagram-expand-DXeuvGSm.js'
const pele = 'lazy-CKZIQZUV.js'
const hashes = {
  [diagrams]:'c7fdd78ac620642cb2f7f9836235b686cf98db0f4ce1018ff90b31fc709a4a71',
  [pele]:'08a9555b91625f9ff5435aa8ca881e8ac8054f72237633af2a88e736afc514de',
  'chat-markdown-math-typeset-jHGJLUnd.js':'6dd08d1db7d0fa810eb8f4515d641a8e037887d3268b7cc2223fecffdad1daad',
  'katex-DlYvtVXh.js':'78ef36650f496c253cad2717d165a3f0e213e4ff297f06c3b156b9f7558f2b49',
  [card]:'6f62bf4e721b5511528d5b8abd1b3bc8a9c8b42ce834d803584c63e1b96ffd9f',
  [content]:'53f478b8079bb1a9db2af0b08260f5efb4f517ad7ca538b9ea498e367b48ab4b',
  [viewer]:'519c9f136dfd896642d65b9a38eac809b3f453f3cc7b18c5bb8ab9193bd3c452',
  [markdown]:'68b065542eb3df63c941e6eb2cefcb65a95721f757f3a6e64db598a81469920c'
}

// Follow lexical references, including those in closures. Importing a whole
// application chunk would initialize the desktop stores and IPC listeners.
function select(source, exports, bindings={}) {
  const tree = parse(source,{ecmaVersion:'latest',sourceType:'module',ranges:true})
  const scope = analyze(tree,{ecmaVersion:2024,sourceType:'module'}).scopes[1]
  const uses = new Map()
  for (const variable of scope.variables) {
    for (const ref of variable.references) {
      if (ref.isRead()) uses.set(ref.identifier.start,variable.name)
    }
  }
  const refs = [...uses].sort(([a],[b])=>a-b)
  const dependencies = new Map()
  const declarations = new Map()
  const aliases = new Map()
  let cursor = 0
  for (const node of tree.body) {
    if (node.type==='ExportNamedDeclaration') {
      for (const spec of node.specifiers) aliases.set(spec.exported.name,spec.local.name)
      continue
    }
    if (node.type==='ImportDeclaration') {
      for (const spec of node.specifiers) {
        declarations.set(spec.local.name,'import {'+spec.imported.name+' as '+spec.local.name+'} from "'+node.source.value+'"')
      }
      continue
    }
    for (const part of node.declarations || [node]) {
      const name = part.id?.name
      if (!name) continue
      const deps = new Set()
      while (cursor<refs.length && refs[cursor][0]<part.end) {
        const [offset,used] = refs[cursor++]
        if (offset>=part.start) deps.add(used)
      }
      dependencies.set(name,deps)
      declarations.set(name,(node.declarations ? node.kind+' ' : '')+source.slice(part.start,part.end))
    }
  }
  const needed = new Set()
  function include(name) {
    if (needed.has(name)) return
    needed.add(name)
    if (Object.hasOwn(bindings,name)) return
    if (!declarations.has(name)) throw Error('未识别的原生依赖 '+name)
    for (const dep of dependencies.get(name) || []) include(dep)
  }
  const names = Object.entries(exports).map(([key,value])=>{
    const name = value || aliases.get(key)
    include(name)
    return name+' as '+key
  })
  const code = []
  for (const [name,value] of Object.entries(bindings)) {
    if (needed.has(name)) code.push('const '+name+' = '+value)
  }
  for (const [name,statement] of declarations) {
    if (needed.has(name) && !Object.hasOwn(bindings,name)) code.push(statement)
  }
  return 'import * as panel from "board-bridge";\n'+code.join(';\n')+';\nexport {'+names.join(',')+'}'
}

const modules = {
  [card]: source=>select(source,{Card:'e_',Body:'of',Option:'up'},{
    // The CLI supplies a normalized question, receipt state and image indices.
    le:'data=>data.images',en:'data=>data.shape',oh:'panel.Questions',
    u:'panel.empty',tf:'panel.Avatar',on:'panel.Time',sn:'panel.time',
    V:'panel.useTranslation',s:'panel.Key',o:'panel.Check',ue:'panel.Star',
    dr:'bot=>bot.id',ed:'panel.Files',ut:'undefined',lf:'panel.Text',
    i:'panel.empty',l:'panel.empty',c:'panel.empty',S:'"button"',dn:'panel.Children',
    st:'panel.empty',an:'String'
  }),
  [content]: source=>select(source,{p:'n8',u:'l8',...(markdownOnly?{}:{E:'d_'})},{
    // Desktop previews and file resolution require a workspace runtime.
    rs:'panel.empty',ou:'panel.empty',sv:'panel.empty',_a:'panel.Runtime',
    s3:'panel.Children',uy:'panel.InlineImage',ub:'panel.InlineImage',
    sb:'undefined',rn:'panel.Quote',e4:'oa().blockquote',d4:'panel.extensions',ib:'panel.extensions',
    z:'String',pe:'String',ce:'panel.useTranslation',
    ha:'panel.Runtime',he:'panel.staged',ii:'String',dh:'panel.no',
    dg:'panel.Tile',gg:'panel.Viewer',
    // Native code block, with local state and no worktree or editor services.
    pl:'panel.useToggle',_o:'panel.CopyCode',s8:'panel.HtmlTabs',ab:'panel.no',
    gl:'panel.PlainCode',u8:'()=>true',a8:'panel.languageLabel'
  }),
  [viewer]: source=>select(source,{x:'fi'}),
  [shared]: source=>select(source,Object.fromEntries(
    'Klt LQ So kPt zQ RHt qtt R Oat hlt Qit Kit Uit tSt mxt XK Vst oH sH Ust ekt clt nEt slt Bst Cmt Gst Hst Nst Qft Rst Wst aAt dEt gEt mEt qst rEt CAt'.split(' ').map(key=>[key,null])
  )),
  'useLocalImageSrc-BB_sz0hD.js': source=>source.replace(/import\{[^}]+\}from"\.\/I18nProvider-[^"]+";/,
    'import {Oat as s,tSt as l} from "./'+shared+'";import {empty as a,empty as o,empty as c} from "board-bridge";'),
  // Vite's dependency preloader and the desktop modal store aren't present
  // inside the plugin. esbuild resolves the lazy imports into this local file.
  [pele]: source=>source.replace(/import\{[^}]+\}from"\.\/I18nProvider-[^"]+";/,
    'import {empty as t,loadChunk as n} from "board-bridge";'),
  [diagrams]: source=>source
    .replace(/import\{[^}]+\}from"\.\/I18nProvider-[^"]+";/,
      'import {Klt as a,LQ as o,So as s,kPt as c,zQ as f} from "./'+shared+'";'+
      'import {empty as i,translate as l,useTranslation as u,loadChunk as d} from "board-bridge";')
    .replace(/import\{ot as p\}from"\.\/use-reduce-visual-effects-[^"]+";/,
      'import {diagramViewer as p} from "board-bridge";')
    // Diagram geometry belongs to this panel only.
    .replace(/function L\(\).*?function z\(e,t\)/s,
      'function L(){return P??=new Map}function R(){}function z(e,t)'),
  [markdown]: source=>source.replace(/import\{[^}]+\}from"\.\/(I18nProvider|use-mermaid-diagram-expand|MarkdownImageCarousel|markdown-github-callout|PanZoomImageDialog)-[^"]+";/g,
    (_,name)=>({
      I18nProvider:'import {R as h,Ust as g,Vst as _,ekt as v} from "./'+shared+'";import {empty as m,empty as b,translate as y,useTranslation as x,loadChunk as S} from "board-bridge";',
      'use-mermaid-diagram-expand':'import {n as M,t as N} from "./'+diagrams+'";',
      MarkdownImageCarousel:'import {Carousel as ie} from "board-bridge";',
      'markdown-github-callout':'import {nodeText as ae,Quote as oe} from "board-bridge";',
      PanZoomImageDialog:'import {empty as se} from "board-bridge";'
    })[name])
}
const bundle = await build({
  entryPoints:[join(import.meta.dirname,markdownOnly?'document.jsx':'detail.jsx')],bundle:true,format:'esm',
  write:false,minify:true,legalComments:'inline',
  plugins:[{name:'orca-local',setup(api){
    api.onResolve({filter:/^board-bridge$/},()=>({path:join(import.meta.dirname,'bridge.jsx')}))
    api.onResolve({filter:/^orca-chat$/},()=>({path:join(assets,content)}))
    api.onResolve({filter:/^orca-(card|client)$/},({path})=>({path:join(assets,path==='orca-card'?card:client)}))
    api.onResolve({filter:/^\.\//},({path})=>{
      if (/^\.\/(local-image-src-cache|runtime-file-read-client)-/.test(path)) return {path,namespace:'unavailable'}
    })
    api.onLoad({filter:/.*/,namespace:'unavailable'},()=>({contents:'module.exports={}'}))
    api.onLoad({filter:/\/renderer\/assets\//},({path})=>{
      const file = basename(path)
      const source = readFileSync(path,'utf8')
      if (hashes[file] && createHash('sha256').update(source).digest('hex')!==hashes[file]) {
        throw Error('Orca 原生组件版本已变化 '+file)
      }
      if (modules[file]) return {contents:modules[file](source)}
      if (/^App-/.test(file)) throw Error('意外引入桌面应用入口')
    })
  }}]
})
// Keep just the native utilities used in these components and scope them to
// the card. The desktop reset and theme must never style the rest of the board.
const js = bundle.outputFiles[0].text
const css = load('postcss').parse(readFileSync(join(assets,'I18nProvider-C_Qel-IU.css'),'utf8'))
const utilities = css.nodes.find(node=>node.name==='layer' && node.params==='utilities')
const rules = utilities.nodes.filter(rule=>rule.selectors?.some(selector=>{
  // Tailwind emits :where(...) selectors for list spacing and bold-line margins.
  const token = selector.match(/^(?::where\()?\.((?:\\.|[\w-])+)/)?.[1].replace(/\\(.)/g,'$1')
  return token && js.includes(token)
}))
// A missing minified import can otherwise go unnoticed until a particular
// Markdown node (e.g. an inline image) first appears at runtime.
const globals = analyze(parse(js,{ecmaVersion:'latest',sourceType:'module',ranges:true}),
  {ecmaVersion:2024,sourceType:'module'}).globalScope.through
for (const {identifier} of globals) {
  if (/^[A-Za-z_$]{1,2}$/.test(identifier.name)) throw Error('原生组件缺少依赖 '+identifier.name)
}
// Embed KaTeX's WOFF2 assets so formulas work offline in an isolated frame.
const math = readFileSync(join(assets,'katex-DFBh95Kb.css'),'utf8')
  .replace(/url\(\.\/(KaTeX_[\w-]+\.woff2)\)/g,(_,font)=>
    'url(data:font/woff2;base64,'+readFileSync(join(assets,font)).toString('base64')+')')
const styles = math+'\n@scope (.chat-document,.bot-native){'+rules.join('\n')+'\n'+
  readFileSync(join(assets,'use-mermaid-diagram-expand-CLd4QaoP.css'),'utf8')+
  readFileSync(join(assets,'bot-item-status-name-DpFQoHZM.css'),'utf8')+'}'
const output = js+'\nconst nativeSheet = new CSSStyleSheet()\nnativeSheet.replaceSync('+JSON.stringify(styles)+
  ')\ndocument.adoptedStyleSheets = [...document.adoptedStyleSheets,nativeSheet]\n'
// Local folder installs can opt into just chat Markdown. No Bot card or
// changes to the plugin identity, permissions or stored read state.
if (markdownOnly) {
  const target = join(root,'panel/native-chat.generated.js')
  writeFileSync(target+'.tmp',output)
  renameSync(target+'.tmp',target)
  console.log('生成本机对话 Markdown',target,Buffer.byteLength(output),'bytes',rules.length,'条样式')
  process.exit(0)
}
// Only the local installation contains the generated code. The source tree
// ships a small fallback entry for Orca builds without this component set.
const version = JSON.parse(readFileSync(join(root,'orca-plugin.json'),'utf8')).version
const release = join(root,'.orca/releases',version)
mkdirSync(release,{recursive:true,mode:0o700})
for (const file of ['panel','rail','actions.mjs','attachments.mjs','card-text.mjs','model.mjs',
  'board.test.mjs','bot-badges.test.mjs','card-text.test.mjs','read-state.test.mjs',
  'detail-markdown.test.mjs','read-state.mjs','sources.mjs','worker.mjs',
  '任务看板.orcaboard','orca-plugin.json']) {
  cpSync(join(root,file),join(release,file),{recursive:true})
}
// The full package already embeds the document component.
rmSync(join(release,'panel/native-chat.generated.js'),{force:true})
const target = join(release,'panel/native-detail.js')
writeFileSync(target+'.tmp',output)
renameSync(target+'.tmp',target)
console.log('生成本机 Bot 卡片',target,Buffer.byteLength(output),'bytes',rules.length,'条样式')

