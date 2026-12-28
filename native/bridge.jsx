import {h} from 'orca-client'

export const React = h()
export const Runtime = React.createContext({runtimeContext:{target:{kind:'local'}}})
export const empty = ()=>null
export const no = ()=>false
export const skipTypeset = async()=>undefined
export const extensions = ()=>({remarkPlugins:[],sanitizeAttributes:{span:[]},components:{}})
export const staged = ()=>new Set()
export const Children = ({children})=>children
export const Questions = ({actions})=>actions?.children
export const Key = ({keys})=><kbd>{keys}</kbd>
export const Check = ()=><span aria-hidden="true">✓</span>
export const Star = props=><span {...props}>★</span>
export const Avatar = ({name})=><span className="bot-avatar" aria-hidden="true">{name.match(/[\p{L}\p{N}\p{Extended_Pictographic}]/u)?.[0] || 'B'}</span>
export const Text = ({text})=>text
export const Files = ({paths})=>paths.map(path=><span key={path}>{path.split('/').pop()}</span>)
export const Code = ({content})=><pre>{content}</pre>
export const Quote = ({title,children})=><blockquote>{title}{children}</blockquote>
export const nodeText = node=>node.value ?? node.children?.map(nodeText).join('') ?? ''
export const Carousel = ({images,renderImage})=>images.map((image,i)=><React.Fragment key={i}>{renderImage(image)}</React.Fragment>)
export const time = at=>new Date(at).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'})
export const Time = ({timestamp,className})=><time className={className} title={new Date(timestamp).toLocaleString('zh-CN')}>{time(timestamp)}</time>

const labels = {
  'bots.items.ask.suggested':'推荐',
  'bots.items.status.needsYou':'待你确认',
  'bots.items.comment.showLess':'收起图片',
  'bots.items.activity.you':'你'
}
export function translate(key,fallback,params) {
  return (labels[key] ?? fallback ?? key).replace(/{{(\w+)}}/g,(_,name)=>params?.[name] ?? '')
}
export const useTranslation = ()=>translate

export function InlineImage({src,alt}) {
  return /^https?:\/\//i.test(src) ? <a href={src}>{alt || src}</a> : <span>{alt || src}</span>
}

export function Tile({block,preview,onOpen,className,imageClassName}) {
  const {images} = React.useContext(Runtime)
  const image = images[block.path]
  const [failed,setFailed] = React.useState(false)
  const src = failed ? null : image.src
  const {register,key} = preview
  React.useLayoutEffect(()=>{
    if (src!==undefined) return register(key,src)
  },[src,key,register])
  return <button type="button" className={'bot-tile '+className} disabled={!src}
    aria-label={'放大图片 '+image.name} onClick={onOpen}>
    {src ? <img src={src} alt={image.name} className={imageClassName} onError={()=>setFailed(true)}/> :
      <span>{src===null ? '图片不可用' : '读取中…'}</span>}
  </button>
}

export function Viewer({blocks,index,onIndexChange}) {
  const {images,preview} = React.useContext(Runtime)
  React.useLayoutEffect(()=>{
    if (index==null) return
    preview(blocks.map(block=>images[block.path]),index,onIndexChange)
  },[blocks,index,onIndexChange,images,preview])
  return null
}
