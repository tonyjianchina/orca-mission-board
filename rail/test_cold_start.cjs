// Release lab only. Run the cloned application's main entry in a fresh,
// matching Electron main process. No desktop interaction or focus allowed.
const electron=require('electron')
const {app,dialog,BrowserWindow,shell}=electron
const exitLab=app.exit.bind(app)
app.setActivationPolicy('prohibited')
function stop(reason) {
  console.error('Cold start unconfirmed:',String(reason).slice(0,280))
  exitLab(1)
}
process.on('uncaughtException',stop)
process.on('unhandledRejection',stop)
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const root=fs.realpathSync(process.env.BOARD_TEST_DIR)
const profile=fs.realpathSync(process.env.ORCA_E2E_USER_DATA_DIR)
const resources=path.join(root,'Orca.app/Contents/Resources')
const asar=path.join(resources,'app.asar')
const gen=JSON.parse(fs.readFileSync(path.join(root,'meta.json'))).bridgeGen
assert.equal(process.versions.electron,process.env.BOARD_EXPECTED_ELECTRON)
assert.equal(root,fs.realpathSync(process.env.HOME))
assert.equal(profile,path.join(root,'test_cold_start.cjs'))
assert.equal(fs.realpathSync(resources),resources)
assert(app.commandLine.hasSwitch('no-startup-window'))
assert.equal(app.commandLine.getSwitchValue('user-data-dir'),profile)
app.setPath('home',root)
app.setPath('appData',root)
app.setPath('userData',profile)
app.setPath('sessionData',profile)
app.setAppPath(asar)
Object.defineProperty(process,'resourcesPath',{value:resources})
assert.equal(process.env.ORCA_E2E_HEADLESS,'1')
assert.equal(process.env.ORCA_E2E_HOME_DIR,root)
assert.equal(require('node:os').homedir(),root)
const noop=()=>{}
electron.globalShortcut.register=()=>false
electron.globalShortcut.registerAll=noop
app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE localhost')
for(const method of ['focus','setActivationPolicy','setLoginItemSettings','setAsDefaultProtocolClient',
  'removeAsDefaultProtocolClient','relaunch','show']) app[method]=noop
for(const method of ['show','showInactive','focus','moveTop','maximize','setFullScreen','setAlwaysOnTop'])
  BrowserWindow.prototype[method]=noop
app.dock.show=async()=>{}
shell.openExternal=async()=>{}
shell.openPath=async()=>'disabled'
dialog.showErrorBox=(title,message)=>stop(title+' '+message)
dialog.showMessageBox=async()=>({response:1})
dialog.showMessageBoxSync=()=>1
// Force hidden construction, including any splash or detached window.

class Hidden extends BrowserWindow {
  constructor(options) {super({...options,show:false,focusable:false,skipTaskbar:true,paintWhenInitiallyHidden:true,
    webPreferences:{...options?.webPreferences,backgroundThrottling:false}})}
}
// The native export is immutable. Supply a test facade only to the cloned main.
const Module=require('node:module')
const load=Module._load
const facade=Object.create(electron,{BrowserWindow:{value:Hidden,enumerable:true}})
Module._load=function(name,...rest) {
  if(name==='electron' || name==='electron/main') return facade
  return load.call(this,name,...rest)
}
const setPath=app.setPath.bind(app)
app.setPath=(name,value)=>{
  if(path.resolve(value)!==root && !path.resolve(value).startsWith(root+path.sep)) throw Error('non-isolated path')
  return setPath(name,value)
}
app.on('browser-window-created',(_,win)=>{
  console.log('Hidden window created')
  win.setFocusable(false)
  win.on('show',()=>stop('unexpected visible window'))
  win.on('focus',()=>stop('unexpected focus'))
  const wc=win.webContents
  let loaded=false,mounted=false,painted=false,checking=false
  function check() {
    if(checking || !loaded || !mounted || !painted) return
    checking=true
    setTimeout(()=>{
      assert(!win.isVisible() && !win.isFocused())
      console.log('COLD_START_PASS '+gen)
      exitLab(0)
    },1500)
  }
  wc.on('render-process-gone',()=>stop('renderer exited'))
  wc.on('did-fail-load',(_,code)=>stop('renderer load '+code))
  wc.on('console-message',(event,details,message)=>{
    const line=event.message||details?.message||message||''
    if(/Uncaught|Unhandled (Promise|Rejection)/i.test(line)) return stop(line)
    if(line.includes('Mission Board rail mounted '+gen)) {
      mounted=true
      console.log('Bridge mounted',gen)
      check()
    }
  })
  wc.on('did-finish-load',()=>{
    loaded=wc.getURL().includes('/app.asar/out/renderer/index.html')
    console.log('Orca entry loaded',loaded)
    check()
  })
  win.once('ready-to-show',()=>{
    console.log('Ready to paint')
    wc.beginFrameSubscription(false,image=>{
      const bytes=image.toBitmap()
      const colours=new Set()
      for(let i=0;i+4<=bytes.length;i+=64) colours.add(bytes.readUInt32LE(i))
      if(colours.size<24) return
      painted=true
      wc.endFrameSubscription()
      console.log('Nonblank renderer frame')
      check()
    })
    if (typeof wc.invalidate==='function') wc.invalidate()
  })
})
setTimeout(()=>stop('no complete first frame and mounted rail within 35s'),35000)
require(path.join(asar,'out/main/index.js'))
