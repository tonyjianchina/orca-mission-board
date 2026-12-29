const fs=require('node:fs')
const path=require('node:path')
const read=f=>fs.readFileSync(path.join(__dirname,f+'.js'),'utf8')
for(const sync of [false,true]) {
  const source=[read('entry'),read('bridge'),read('picker'),sync?read('native'):''].join('\n')
    .replace('if (__mbFocusInput &&',sync?'if (__mbFocusInput &&':'if (false &&')
  const code=require('esbuild').transformSync(source,{minify:true,target:'es2022',charset:'utf8'}).code
  fs.writeFileSync(path.join(__dirname,'vendor',sync?'read.js':'bridge.js'),code)
}
