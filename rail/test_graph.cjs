// Build the static import graph from a copy. Link the bytes received by
// Electron without evaluating Orca, starting its services or opening a window.
const vm = require('node:vm')
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const root = path.resolve(process.env.BOARD_TEST_DIR)
assert.ok(root.startsWith(path.resolve(process.env.BOARD_QA_ROOT || path.join(__dirname,'../.orca'))+path.sep))
const renderer = path.join(root, 'Orca.app/Contents/Resources/app.asar.unpacked/out/renderer')
const collect = process.argv[2] === 'collect'
const dir = collect ? path.join(renderer,'assets') : path.join(root,'received')
const modules = new Map()

function read(specifier) {
  assert.match(specifier, /^\.\/[A-Za-z0-9_.$-]+\.js$/)
  const name = specifier.slice(2)
  if (!modules.has(name)) {
    const bytes = fs.readFileSync(path.join(dir, name))
    const source = new TextDecoder('utf8', {fatal:true}).decode(bytes)
    modules.set(name, new vm.SourceTextModule(source, {identifier:name}))
  }
  return modules.get(name)
}

async function main() {
  const html = fs.readFileSync(path.join(renderer,'index.html'), 'utf8')
  const scripts = [...html.matchAll(/<script type="module" crossorigin src="\.\/assets\/([^"]+)"/g)]
  assert.equal(scripts.length, 1)
  const entry = read('./'+scripts[0][1])
  await entry.link(read)
  assert.equal(entry.status, 'linked')
  // The Bot row and its count hooks live in lazy chunks outside the app graph.
  if (fs.existsSync(path.join(root,'badge-base.js'))) {
    const is324 = modules.has('I18nProvider-BPrCT72Y.js')
    assert.ok(is324 || modules.has('I18nProvider-BXDZ2Rq6.js'))
    const extra = is324
      ? ['BotRow-D0OSJY-A.js','SidebarBotsSectionContent-BLTQPl-P.js','right-sidebar-bot-badges-l8G2womw.js']
      : ['BotRow--lxE7kEZ.js','SidebarBotsSectionContent-NxvqH8xv.js','right-sidebar-bot-badges-DEQ_c8h8.js']
    for (const name of extra) {
      const chunk = read('./'+name)
      if (chunk.status==='unlinked') await chunk.link(read)
      assert.equal(chunk.status,'linked')
    }
  }
  const names = [...modules.keys()]
  assert.ok(names.some(name => name.startsWith('App-')))
  const graph = path.join(root, 'graph.json')
  if (collect) fs.writeFileSync(graph, JSON.stringify(names))
  else assert.deepEqual(names.sort(),JSON.parse(fs.readFileSync(graph,'utf8')).sort())
  console.log(collect ? 'Collected' : 'Linked', entry.identifier, names.length)
}

main().catch(error => {
  console.error(error.name, error.message)
  process.exitCode = 1
})
