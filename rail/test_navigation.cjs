const {verify}=require('./verify_navigation.cjs')
module.exports=verify
if(require.main===module) verify().then(({cases:count,assertions})=>{
  require('node:assert/strict')(count>0 && assertions>0)
  console.log('Navigation passed',count,'cases,',assertions,'assertions')
}).catch(error=>{console.error(error);process.exitCode=1})
