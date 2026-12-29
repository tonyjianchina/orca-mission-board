"""Small, fully local renderer graph. Never invoke the fixture as an executable."""
from pathlib import Path
import json
import plistlib
import struct
import subprocess
import tempfile
import unittest

from discover import Build, DEPS, DEPS_END, sha
from control import Control, Token
from preflight import HERE, GENERATOR, analyzer, generate

# Prefixes and public contracts survive. All minified bindings and exports
# differ from the release, including the JS entry's relative subdirectory.
PROVIDER="""const cosmos={getState(){}},owner=(s,t)=>t.executionHostId,stream=new Map
const registry={latestSessionTabsSnapshotByWorktree:()=>stream}
export{cosmos as surface,owner as ownerOf,stream as frames}"""
TAB="""import{surface as stateObject,ownerOf as getOwner}from"./I18nProvider-HASH.js";
function choose(input){
 let screen=stateObject.getState(),target=screen.unifiedTabsByWorktree[input.worktreeId].find(row=>getOwner(screen,row))
 screen.focusGroup(input.worktreeId,target.groupId);screen.activateTab(target.id)
 screen.setActiveTabType("agent-session",input.worktreeId);remote(input.worktreeId,target.entityId,input.target)
}
function remote(work,id,host){return request(host,"session.tabs.activate",{work,id})}
export{choose as foreground}"""
WORK="""function way(...args){return extract(dispatch(...args))}
function extract(result){return "opened" in result&&result.opened}
function dispatch(key,options){let parsed=lookup(key);return parsed.type==="folder"?folder(parsed.id,options):tree(key,options)}
function folder(){} function tree(){}
const mappings={activateAndRevealWorkspace:()=>way,activateAndRevealWorkspaceWithOutcome:()=>dispatch,
activateAndRevealFolderWorkspaceWithOutcome:()=>folder,activateAndRevealWorktreeWithOutcome:()=>tree}
export{way as jump,dispatch as outcome}"""
OPEN="""import{foreground as select}from"./structured-agent-session-tab-activation-HASH.js";
function refusalMapper(error){return {reason:"workspace-missing"}}
async function resume(input){const answer=await rpc(input.target,"agentSession.reveal",input)
return answer.ok?answer:refusalMapper(answer.refusal)}
const remoteList={activate:select,tabs:()=>[],refresh:async()=>import("./paired-chat-tab-reply-HASH.js"),reveal:resume}
export{remoteList as inventory,resume as restore}"""
BODY='''import{surface as planet,ownerOf as ownerKey,frames as revisions}from"./I18nProvider-HASH.js";
import{jump as travel}from"./worktree-activation-HASH.js";
import{foreground as selectChat}from"./structured-agent-session-tab-activation-HASH.js";
const page=planet.getState().activeWorktreeId;
travel(page,{navigationIntent:"user-open"});ownerKey(view,tab);selectChat({worktreeId:page,tabId:tab.id});
import("./StatusBar-HASH.js");window.api.plugins.invokeCommand({pluginKey:key});
console.error(translate(`auto.App.pluginCommandFailed`));const flags={preferProjectGrouping:!0};
[Object,Number,String,Set,Map,Array,Promise,document,Date,Math,encodeURIComponent,setInterval,clearInterval,setTimeout,Error];
function tools(){return render.jsx(button,{ref:null,itemId:`more`})}function customize(){return render.jsx(button,{ref:null,itemId:`customize`})}function component(){
let pair=react.useState(null),unused;react.useLayoutEffect(fn);
let nav={role:`toolbar`,"aria-orientation":`vertical`,"data-app-rail-item":true,label:"appRail.navigationLabel",tools:"appRail.toolsLabel",more:"appRail.more"},
amount=capacity(dest.length,Math.max(0,total-height)),tiles=dest.slice(0,amount.shownDestinations),
home=render.jsx(tip,{tooltip:label,itemId:`workspaces`}),activity=home,
icons=tiles.map(item=>render.jsx(tip,{tooltip:item,children:render.jsx(button,{itemId:item})})),
last=nav.more?render.jsx(tools,{tabStop:slot===`more`,customizeRows:tiles}):render.jsx(customize,{rows:tiles,tabStop:slot===`customize`});
return prev!==icons||mem!==last?render.jsxs(`div`,{className:`flex flex-col items-center gap-3.5`,children:[home,activity,icons,last]}):null
}function after(){}
export{component as mount}'''
BINDINGS=dict(readProvider=dict(file='./I18nProvider-N327.js',storeExport='surface'),
              store='planet',workspace='travel',host='ownerKey',tab='selectChat',frames='revisions',
              open='./open-existing-structured-session-N327.js',reveal='restore',inventory='inventory')


# Keep the synthetic table smaller than the 1648 and 1651 real paths.
# test_exact_budget separately covers zero space and a one-byte overflow.
DEFAULT_LAZY=1400


def fixture(app,version='1.4.327',transform=lambda text:text,lazy=DEFAULT_LAZY,css=0):
    contents=app/'Contents'
    resources=contents/'Resources'
    root=resources/'app.asar.unpacked/out/renderer'
    assets=root/'chunks'
    assets.mkdir(parents=True,exist_ok=True)
    framework=contents/'Frameworks/Electron Framework.framework/Resources'
    framework.mkdir(parents=True,exist_ok=True)
    (framework/'Info.plist').write_bytes(plistlib.dumps(dict(CFBundleVersion='99.8.7')))
    (contents/'Info.plist').write_bytes(plistlib.dumps(dict(CFBundleShortVersionString=version,
                                                         CFBundleIdentifier='com.stablyai.orca')))
    chunks={'I18nProvider':PROVIDER,'worktree-activation':WORK,'structured-agent-session-tab-activation':TAB,
            'worktree-activation-visit':'export const visit=1','open-existing-structured-session':OPEN,
            'paired-chat-tab-reply':'export const paired=1',
            'StatusBar':'const marker={"data-plugin-status-bar-group":"left",onStatusBarChanged:true}'}
    suffix='N'+version.split('.')[-1]
    chunks.update({'lazy'+str(n):'export{}' for n in range(lazy)})
    names=['./'+prefix+'-'+suffix+'.js' for prefix in chunks]
    names.extend('./style'+str(i)+'-'+suffix+'.css' for i in range(css))
    header=DEPS+json.dumps(names,separators=(',',':'))+DEPS_END
    chunks['App']=header+'\n'+BODY.replace('\n','')
    chunks['index']='import{mount as show}from"./App-HASH.js";export{show}'
    tree={'files':{}}
    def add(parent,name,text):
        data=transform(text.replace('HASH',suffix)).encode()
        path=parent/name
        if not path.exists() or path.read_bytes()!=data:
            path.write_bytes(data)
        entry=tree
        for part in path.relative_to(root).parts:
            entry=entry.setdefault('files',{}).setdefault(part,{})
        entry.update(size=len(data),unpacked=True,integrity=dict(algorithm='SHA256',hash=sha(data)))
    add(root,'index.html','<script type="module" crossorigin src="./chunks/index-HASH.js"></script>')
    for name,text in chunks.items():
        add(assets,name+'-'+suffix+'.js',text)
    if version=='1.4.324':
        add(assets,'WorktreeList-C1WVeL5N.js','const defaults={preferProjectGrouping:!0}')
    for i in range(css):
        add(assets,'style'+str(i)+'-'+suffix+'.css','body{}')
    header=json.dumps({'files':{'out':{'files':{'renderer':tree}}}}).encode()
    padded=header+b'\0'*(-len(header)%4)
    (resources/'app.asar').write_bytes(struct.pack('<4I',4,len(padded)+8,len(padded)+4,len(header))+padded)
    return Build(app)


class Fixture(unittest.TestCase):
    def setUp(self):
        temp=tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root=Path(temp.name).resolve()
        self.app=self.root/'Orca.app'
        self.b=fixture(self.app)
        self.plugin=dict(machineId='mac',pluginKey='publisher.mission-board',publisher='publisher',
                         sourceKind='git',sourceOrigin='repo',capabilityHash='same',policyVersion=1,
                         pluginVersion='1.5.1',pluginContentHash='old',installedAt=10)
        self.ctrl=Control(self.app,self.root/'state',probe=lambda:dict(self.plugin))
        self.data,self.gen=generate(self.b,BINDINGS)

    def install(self,hook=lambda _:None):
        b=self.b
        c=self.ctrl
        data=self.data
        with c.lock():
            self.token=Token(b,'install',data,c.consent()['generation'],GENERATOR)
            return c.commit(b,'install',data,self.token,GENERATOR,dict(bridgeGen=self.gen,
                capabilities=dict(navigationBridge=True,readSync=True),pluginInstance=self.plugin),hook)

    def analyze(self,b,bindings=None):
        config=self.root/'config.json'
        base=self.root/'baseline.js'
        base.write_bytes(b.base)
        config.write_text(json.dumps(dict(root=str(b.root),file=b.file,version=b.version,paths=b.paths,
            baseline=str(base),bindings=bindings,status=str(b.status().relative_to(b.root)),
            entry=str(b.entry.relative_to(b.root)))))
        result=subprocess.run(['node','--experimental-vm-modules',analyzer(),config],capture_output=True,text=True)
        if result.returncode:
            raise ValueError(result.stderr[:500])
        return json.loads(result.stdout)
