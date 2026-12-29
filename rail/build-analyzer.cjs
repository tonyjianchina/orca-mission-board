// NODE_PATH=/path/to/pinned/node_modules node rail/build-analyzer.cjs
const fs=require('node:fs'), path=require('node:path')
const versions={'acorn':'8.15.0','eslint-scope':'8.4.0',esrecurse:'4.3.0',estraverse:'5.3.0',esbuild:'0.27.7'}
const dir=path.join(__dirname,'vendor')
let notices=''
for(const [name,version] of Object.entries(versions)) {
  let d=path.dirname(require.resolve(name))
  while(!fs.existsSync(path.join(d,'package.json')) || JSON.parse(fs.readFileSync(path.join(d,'package.json'))).name!==name) d=path.dirname(d)
  require('node:assert/strict').equal(JSON.parse(fs.readFileSync(path.join(d,'package.json'))).version,version)
  const file=fs.readdirSync(d).find(n=>n.startsWith('LICENSE'))
  const text=file?fs.readFileSync(path.join(d,file),'utf8'):fs.readFileSync(path.join(d,'esrecurse.js'),'utf8').split('*/')[0].slice(2)
  notices+=name+'@'+version+' '+(['acorn','esbuild'].includes(name)?'MIT':'BSD-2-Clause')+'\n'+text.trim()+'\n\n'
}
fs.writeFileSync(path.join(dir,'THIRD_PARTY_NOTICES.txt'),notices.trim()+'\n')
const outfile=path.join(dir,'analyzer.cjs')
require('esbuild').buildSync({entryPoints:[path.join(__dirname,'analyzer-source.cjs')],bundle:true,platform:'node',minify:true,
  nodePaths:require('node:module').globalPaths,format:'cjs',outfile})
const digest=require('node:crypto').createHash('sha256').update(fs.readFileSync(outfile)).digest('hex')
fs.writeFileSync(outfile+'.sha256',digest+'\n')
console.log(digest)
