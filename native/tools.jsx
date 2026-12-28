import {copy} from '../panel/document-tools.mjs'
export {diagramViewer} from '../panel/document-tools.mjs'
import {h} from 'orca-client'
const React = h()

export function useToggle(_key,initial) {
  const [open,setOpen] = React.useState(initial)
  return {open,setOpen}
}
export const PlainCode = ({code})=>code
const languages = new Map(Object.entries({
  js:'JavaScript',javascript:'JavaScript',ts:'TypeScript',typescript:'TypeScript',
  py:'Python',python:'Python',sh:'Shell',bash:'Bash',html:'HTML',css:'CSS',
  sql:'SQL',json:'JSON',yaml:'YAML',md:'Markdown',cpp:'C++',rs:'Rust'
}))
export const languageLabel = value=>languages.get(value.toLowerCase()) || value

export function HtmlTabs({previewing,previewAvailable,onChange}) {
  return <div className="code-tabs" role="group" aria-label="HTML 视图">
    <button type="button" aria-pressed={!previewing} onClick={()=>onChange(false)}>代码</button>
    <button type="button" aria-pressed={previewing} disabled={!previewAvailable} onClick={()=>onChange(true)}>预览</button>
  </div>
}

export function CopyCode({text,label}) {
  const [feedback,setFeedback] = React.useState('')
  React.useEffect(()=>{
    if (!feedback) return
    const timer = setTimeout(()=>setFeedback(''),2000)
    return ()=>clearTimeout(timer)
  },[feedback])
  async function click(event) {
    if (!event.isTrusted) return
    setFeedback(await copy(text)?'已复制':'请手动复制')
  }
  return <button className="code-copy" type="button" onClick={click} aria-label={feedback || label} title={feedback || label}>
    {feedback || <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <rect x="8" y="8" width="13" height="13" rx="2"/><path d="M16 5V4a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h1"/>
    </svg>}
  </button>
}
