const fs=require('node:fs')
const path=require('node:path')
const assert=require('node:assert/strict')
const {createHash}=require('node:crypto')
const {reducers,replay}=require('./verify_reads.cjs')
const root=process.env.BOARD_TEST_DIR
const assets=root ? path.join(root,'received') :
  path.join(process.env.BOARD_TEST_APP||'/Applications/Orca.app','Contents/Resources/app.asar.unpacked/out/renderer/assets')
const config=root && JSON.parse(fs.readFileSync(path.join(root,'config.json')))
const name=fs.readdirSync(assets).filter(n=>/^I18nProvider-[\w-]+\.js$/.test(n))
assert.equal(name.length,1)
const source=fs.readFileSync(path.join(assets,name[0]),'utf8')
if(name[0]==='I18nProvider-BPrCT72Y.js') assert([
  '48e1ebd20a7026451947f8c68302f2514a061ef0409e4fdd475276cceda5ec95',
  '6b9c6585f7677de41425ebe3b14cb6494d06360f0b648cbeb91a90efded87631',
  '00ab9dce1c7d681327104baf89a051aaa13481783bea4e7d4388b9e0d14f3984'
].includes(createHash('sha256').update(source).digest('hex')))
const store=config?.bindings?.readProvider?.storeExport
const candidate=root && fs.readFileSync(path.join(assets,path.basename(config.file)),'utf8')
assert.throws(()=>reducers(source.replace('acknowledgeAgents:','missingAck:'),store))
assert.throws(()=>reducers(source.replace('delete s[c]','delete s[0]'),store),/read reducer contract/)
replay(reducers(source,store),candidate)
  .then(()=>console.log('Native read replay passed for both plugin keys: both directions, siblings, waiting, manual, repeat, stale, remote'))
  .catch(error=>{console.error(error);process.exitCode=1})
