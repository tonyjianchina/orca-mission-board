// The full native build replaces this file. A local Markdown-only build
// provides the optional module. Generic installations keep Markdown-it.
export const mount = null
export const {renderDocument} = await import('./native-chat.generated.js').catch(()=>({}))
