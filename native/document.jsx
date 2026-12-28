// Use the same document variant as assistant messages, without desktop IPC or
// automatic image loads. The panel handles web links and attachments itself.
import {t as dom,p as portals} from 'orca-client'
import {p as ChatMarkdown,u as CodeBlock} from 'orca-chat'
import {React} from './bridge.jsx'

const {createRoot} = dom()
const {flushSync} = portals()

export function renderDocument(node,text,onError) {
  const root = createRoot(node,{onUncaughtError:onError})
  try {
    flushSync(()=>root.render(
      <div data-native-chat-message-author="agent">
        <ChatMarkdown content={text} variant="document" className="text-sm text-chat-foreground"
          renderCodeBlock={CodeBlock} renderImages={false} linkifyFilePaths={false}/>
      </div>
    ))
    const body = node.querySelector('.native-chat-markdown')
    if (!body || (text.trim() && !body.textContent.trim() && !body.querySelector('.mermaid-block,hr'))) {
      onError()
    }
  } catch (error) {
    root.unmount()
    throw error
  }
  return ()=>root.unmount()
}
