import {spawn,execFile} from 'node:child_process'
import {createHash} from 'node:crypto'
import {constants} from 'node:fs'
import {access,chmod,lstat,mkdir,mkdtemp,readFile,realpath,rename,rm} from 'node:fs/promises'
import {homedir} from 'node:os'
import {dirname,join} from 'node:path'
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
export async function executable(storage) {
  if (!pluginKey || installationKey(root)!==pluginKey || await realpath(data)!==data) fail('host')
  for (const dir of [dirname(folder),folder,join(folder,pluginKey)]) await privateDir(dir)
  const source = join(root,'rail','Resident.m')
  const layout = join(root,'rail','Placement.h')
  const hash = digest([process.arch,digest(await readFile(source)),digest(await readFile(layout))].join('-'))
  const dir = join(folder,pluginKey)
  const file = join(dir,hash)
  const receipt = await storage.get(cacheKey)
  if (receipt?.source===hash) {
    try {
      if (await fileHash(file)===receipt.binary) return file
    } catch { /* Rebuild from packaged sources, never run an unverified file. */ }
  }
  const {compiler,sdk} = await toolchain()
  const staging = await mkdtemp(join(dir,'.build-'))
  const output = join(staging,'button')
  try {
    await run(compiler,['-fobjc-arc','-O2','-isysroot',sdk,'-framework','Cocoa',
      '-framework','ApplicationServices',source,'-o',output],
    {env:{...env,TMPDIR:staging},timeout:20000,maxBuffer:64000})
    await chmod(output,0o700)
    const binary = await fileHash(output)
    await rename(output,file)
    await storage.set(cacheKey,{source:hash,binary})
    if (receipt?.source!==hash && /^[a-f0-9]{64}$/.test(receipt?.source))
      await rm(join(dir,receipt.source),{force:true}).catch(()=>{})
    return file
  } catch { fail('build') }
  finally { await rm(staging,{recursive:true,force:true}) }
}

export async function localPid(runLocal=cli) {
  const {target,app} = await runLocal('local',['status'])
  if (target?.kind!=='local') fail('host')
  if (!app?.running || !Number.isSafeInteger(app.pid) || app.pid<2) fail('failed')
  return app.pid
}

export async function openBound(pid,current,runLocal=cli,show=showBoard,key=pluginKey,installed=()=>installationKey(root)) {
  if (!key || installed()!==key || !current() || pid!==await localPid(runLocal) || !current()) fail('host')
  return show(async (host,args)=>{
    if (host!=='local' || installed()!==key || !current()) fail('host')
    return runLocal('local',args)
  },key)
}

export function nativeResident(storage) {
  return {
    storage,
    open:openBound,
    async clean() {
      if (!pluginKey || installationKey(root)!==pluginKey) return
      const dir = join(folder,pluginKey)
      const receipt = await storage.get(cacheKey)
      if (await realpath(dir).catch(()=>null)===dir && /^[a-f0-9]{64}$/.test(receipt?.source))
        await rm(join(dir,receipt.source),{force:true})
      await storage.delete(cacheKey)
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
