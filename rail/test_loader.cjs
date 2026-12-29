// Local file protocol test. No windows, navigation, IPC or application startup.
const {app, net} = require('electron')
app.setActivationPolicy('prohibited')
process.on('uncaughtException',error=>{console.error(error.message);app.exit(1)})
const fs = require('node:fs')
const path = require('node:path')
const {pathToFileURL} = require('node:url')
const {createHash} = require('node:crypto')
const assert = require('node:assert/strict')

const root = path.resolve(process.env.BOARD_TEST_DIR)
assert.ok(root.startsWith(path.resolve(require('node:os').tmpdir())))
const resources = path.join(root, 'Orca.app/Contents/Resources')
const output = path.join(root, 'received')
const hash = bytes => createHash('sha256').update(bytes).digest('hex')

async function load(name) {
  assert.match(name, /^[A-Za-z0-9_.$-]+\.js$/)
  const modulePath = path.join(resources, 'app.asar/out/renderer/assets', name)
  const response = await net.fetch(pathToFileURL(modulePath).href)
  assert.equal(response.status, 200)
  const bytes = Buffer.from(await response.arrayBuffer())
  const raw = fs.readFileSync(path.join(resources, 'app.asar.unpacked/out/renderer/assets', name))
  const viaFs = fs.readFileSync(modulePath)
  if (raw.includes('appRail.navigationLabel')) {
    console.log(JSON.stringify({
      electron: process.versions.electron, name, disk: raw.length,
      asarStat: fs.statSync(modulePath).size, asarFs: viaFs.length,
      urlBytes: bytes.length, sha256: hash(bytes),
      diskPrefix: raw.subarray(0, bytes.length).equals(bytes),
      end: bytes.subarray(-26).toString()
    }))
  } else {
    assert.ok(bytes.equals(raw), 'ASAR read mismatch: '+name)
  }
  fs.writeFileSync(path.join(output, name), bytes)
}

app.whenReady().then(async () => {
  assert.equal(process.versions.electron, process.env.BOARD_EXPECTED_ELECTRON)
  fs.mkdirSync(output, {recursive: true})
  const files = JSON.parse(fs.readFileSync(path.join(root, 'graph.json'), 'utf8'))
  for (const phase of ['initial','repeat']) {
    for (let i = 0; i < files.length; i += 8) {
      await Promise.all(files.slice(i, i+8).map(load))
    }
    console.log(phase, 'Electron file protocol modules:', files.length)
  }
  app.exit(0)
}).catch(error => {
  console.error(error.message)
  app.exit(1)
})
