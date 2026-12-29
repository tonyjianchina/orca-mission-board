import {spawn,execFile} from 'node:child_process'
import {createHash} from 'node:crypto'
import {constants} from 'node:fs'
import {access,chmod,lstat,mkdir,mkdtemp,readFile,realpath,rm,rmdir,writeFile} from 'node:fs/promises'
import {homedir} from 'node:os'
import {basename,dirname,join} from 'node:path'
import {createInterface} from 'node:readline'
import {fileURLToPath} from 'node:url'
import {promisify} from 'node:util'
import {cli} from '../sources.mjs'
import {showBoard} from '../actions.mjs'
import {pluginKey,installationKey} from './lifecycle.mjs'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const home = homedir()
const data = join(home,'Library/Application Support/orca')
const folder = join(data,'mission-board','resident')
const env = {HOME:home,PATH:'/usr/bin:/bin:/usr/sbin:/sbin',LC_ALL:'C'}
const run = promisify(execFile)
const digest = bytes=>createHash('sha256').update(bytes).digest('hex')
const fail = reason=>{ throw Error(reason) }

async function privateDir(dir) {
  await mkdir(dir,{mode:0o700}).catch(e=>{ if (e.code!=='EEXIST') throw e })
  const stat = await lstat(dir)
  if (!stat.isDirectory() || stat.uid!==process.getuid() || (stat.mode&0o022) ||
      await realpath(dir)!==dir) fail('build')
}

async function toolchain() {
  // Never call Apple's compiler shim to discover a missing toolchain.
  try {
    const {stdout} = await run('/usr/bin/xcode-select',['-p'],{env,timeout:2000})
    const dev = await realpath(stdout.trim())
    const choices = [join(dev,'usr/bin/clang'),join(dev,'Toolchains/XcodeDefault.xctoolchain/usr/bin/clang')]
    let compiler
    for (const path of choices) {
      try {
        await access(path,constants.X_OK)
        const resolved = await realpath(path)
        if (resolved.startsWith(dev+'/')) { compiler=resolved; break }
      } catch { /* Check the other toolchain layout. */ }
    }
    if (!compiler) fail('tools')
    const sdk = (await run('/usr/bin/xcrun',['--sdk','macosx','--show-sdk-path'],{env,timeout:5000})).stdout.trim()
    if (!sdk.startsWith(dev+'/')) fail('tools')
    return {compiler,sdk}
  } catch { fail('tools') }
}

async function fileHash(file) {
  const stat = await lstat(file)
  if (!stat.isFile() || stat.uid!==process.getuid() || stat.nlink!==1 ||
      (stat.mode&0o077) || stat.size>2*1024*1024 || await realpath(file)!==file) fail('build')
  return digest(await readFile(file))
}

const cacheKey = 'residentExecutable-v1'
const appName = 'Mission Board Button.app'
const appFolder = name=>typeof name==='string' && /^app-[A-Za-z0-9]{6}$/.test(name)
const program = app=>join(app,'Contents','MacOS','MissionBoardButton')

async function discard(dir,receipt) {
  if (await realpath(dir).catch(()=>null)!==dir || typeof receipt?.source!=='string' ||
      !/^[a-f0-9]{64}$/.test(receipt.source)) return
  if (receipt.app===undefined) {
    // Pre-bundle versions cached a single executable named after the source.
    await rm(join(dir,receipt.source),{force:true})
  } else if (appFolder(receipt.app)) {
    const parent = join(dir,receipt.app)
    if (await realpath(parent).catch(()=>null)!==parent) return
    await rm(join(parent,appName),{recursive:true,force:true})
    await rmdir(parent).catch(e=>{ if (e.code!=='ENOTEMPTY') throw e })
  }
}

export async function cleanButton(storage,dir) {
  await discard(dir,await storage.get(cacheKey))
  await storage.delete(cacheKey)
}

async function verify(app,plistHash) {
  if (await fileHash(join(app,'Contents','Info.plist'))!==plistHash) fail('build')
  const file = program(app)
  await access(file,constants.X_OK)
  const binary = await fileHash(file)
  await run('/usr/bin/codesign',['--verify','--strict',app],{env,timeout:5000})
  return binary
}

export async function executable(storage) {
  if (!pluginKey || installationKey(root)!==pluginKey || await realpath(data)!==data) fail('host')
  for (const dir of [dirname(folder),folder]) await privateDir(dir)
  return buildButton(storage,join(folder,pluginKey))
}

// Launch the binary inside a real accessory bundle. Direct spawn retains the
// Orca parent chain, host lock and private pipes used for counts and clicks.
export async function buildButton(storage,dir) {
  await privateDir(dir)
  const source = join(root,'rail','Resident.m')
  const layout = join(root,'rail','Placement.h')
  const plist = await readFile(join(root,'rail','Resident.plist'))
  const hash = digest([process.arch,digest(await readFile(source)),digest(await readFile(layout)),digest(plist)].join('-'))
  const receipt = await storage.get(cacheKey)
  if (receipt?.source===hash && appFolder(receipt.app)) {
    const app = join(dir,receipt.app,appName)
    try {
      if (await verify(app,digest(plist))===receipt.binary) return program(app)
    } catch { /* Rebuild from packaged sources, never run an unverified file. */ }
  }
  const {compiler,sdk} = await toolchain()
  const parent = await mkdtemp(join(dir,'app-'))
  const app = join(parent,appName)
  const output = program(app)
  try {
    await mkdir(dirname(output),{recursive:true,mode:0o700})
    await writeFile(join(app,'Contents','Info.plist'),plist,{mode:0o600,flag:'wx'})
    await run(compiler,['-fobjc-arc','-O2','-isysroot',sdk,'-framework','Cocoa',
      '-framework','ApplicationServices',source,'-o',output],
    {env:{...env,TMPDIR:parent},timeout:20000,maxBuffer:64000})
    await run('/usr/bin/codesign',['--force','--sign','-','--timestamp=none',app],{env,timeout:5000})
    await chmod(output,0o700)
    const binary = await verify(app,digest(plist))
    await storage.set(cacheKey,{source:hash,binary,app:basename(parent)})
  } catch {
    await rm(parent,{recursive:true,force:true})
    fail('build')
  }
  await discard(dir,receipt).catch(()=>{})
  return output
}

export async function localPid(runLocal=cli) {
  const {target,app} = await runLocal('local',['status'])
  if (target?.kind!=='local') fail('host')
  if (!app?.running || !Number.isSafeInteger(app.pid) || app.pid<2) fail('failed')
  return app.pid
}

export async function openBound(pid,current,visible,{
  runLocal=cli,show=showBoard,key=pluginKey,installed=()=>installationKey(root)
}={}) {
  if (!key || installed()!==key || !current() || !visible() || pid!==await localPid(runLocal) ||
      !current() || !visible()) fail('host')
  let opened=false
  return show(async (host,args)=>{
    // Opening the editor changes the focused view and can hide the button.
    // Only the existing board-folder cleanup may continue through that change.
    const cleanup=opened && args[0]==='repo' && ['show','hide'].includes(args[1])
    if (host!=='local' || installed()!==key || !current() || (!cleanup && !visible())) fail('host')
    const result=await runLocal('local',args)
    if (args[0]==='plugin' && args[1]==='open' && args[2]===key) opened=true
    return result
  },key)
}

export function nativeResident(storage) {
  return {
    storage,
    open:openBound,
    async clean() {
      if (!pluginKey || installationKey(root)!==pluginKey) return
      await cleanButton(storage,join(folder,pluginKey))
    },
    async launch({event,exit}) {
      if (process.platform!=='darwin' || !pluginKey || installationKey(root)!==pluginKey) fail('host')
      const file = await executable(storage)
      const pid = await localPid()
      if (installationKey(root)!==pluginKey) fail('host')
      const proc = spawn(file,[String(pid),join(folder,'host-'+pid+'.lock')],{env,stdio:['pipe','pipe','ignore']})
      const lines = createInterface({input:proc.stdout})
      lines.on('line',line=>{ void event(line) })
      proc.stdin.on('error',()=>{})
      proc.on('error',()=>{})
      proc.once('close',exit)
      let closed = false
      return {pid,send(line) {
        if (!closed && proc.stdin.writable) proc.stdin.write(line+'\n')
      },stop() {
        if (closed) return
        closed = true
        proc.stdin.end()
        if (proc.pid && proc.exitCode==null && !proc.signalCode) proc.kill('SIGTERM')
      }}
    }
  }
}
