import {test} from 'node:test'
import assert from 'node:assert/strict'
import {JSDOM} from 'jsdom'
import {readFileSync} from 'node:fs'

const dom = new JSDOM('<!doctype html><body>')
globalThis.window = dom.window
globalThis.document = dom.window.document

// 用户截图里的完成结果：一张 3 列表格、加粗、行内代码、列表和链接。
const sample = `当前仓库只有 **1 个分支**：

| 分支 | 类型 | 最新提交 |
|---|---|---|
| \`main\` | 本地（当前所在） | \`2976e2e\` Orca 任务看板 v1.3.2 |
| \`origin/main\` | 远程跟踪 | \`2976e2e\` Orca 任务看板 v1.3.2 |

- 本地和远程的 \`main\` 指向同一个提交，状态一致。
- 没有其他本地分支，也没有其他远程分支。
- 工作区存在尚未提交的改动：\`README.md\`、\`attachments.mjs\`。`

const {renderMarkdown} = await import('./markdown.js')

test('任务背景里的 Markdown 表格渲染成真正的表格', () => {
  const host = renderMarkdown(sample)
  const table = host.querySelector('table')
  assert.ok(table, '应当生成 <table> 元素')
  assert.equal(table.querySelectorAll('thead th').length, 3)
  assert.equal(table.querySelectorAll('tbody tr').length, 2)
  assert.equal(table.querySelector('tbody tr td').textContent.trim(), 'main')
  assert.ok(host.querySelector('strong'), '加粗应渲染为 <strong>')
  assert.ok(host.querySelector('code'), '行内代码应渲染为 <code>')
  assert.equal(host.querySelectorAll('li').length, 3)
})

test('重复渲染不会累积旧内容', () => {
  const host = renderMarkdown(sample)
  renderMarkdown('## 只有标题', host)
  assert.equal(host.querySelectorAll('table').length, 0)
  assert.equal(host.querySelector('h2')?.textContent, '只有标题')
})

test('Markdown 里的网页链接仍可点，外链带安全属性', () => {
  const host = renderMarkdown('见 [文档](https://example.org/a?x=1&y=2) 与 https://example.com/path。')
  const links = [...host.querySelectorAll('a')]
  assert.equal(links[0].getAttribute('href'), 'https://example.org/a?x=1&y=2')
  assert.equal(links[0].getAttribute('target'), '_blank')
  assert.equal(links[0].getAttribute('rel'), 'noopener noreferrer')
  assert.ok(links.some(a => a.getAttribute('href') === 'https://example.com/path'))
})

test('危险脚本和事件属性被剔除', () => {
  const host = renderMarkdown('你好 <img src=x onerror="alert(1)"> <script>alert(1)</script> [点我](javascript:alert(1))')
  assert.equal(host.querySelector('script'), null)
  assert.ok(!host.querySelector('img')?.hasAttribute('onerror'))
  assert.ok(![...host.querySelectorAll('a')].some(a => (a.getAttribute('href') || '').startsWith('javascript:')))
})

test('空文本清空容器', () => {
  const host = renderMarkdown(sample)
  renderMarkdown('', host)
  assert.equal(host.querySelector('table'), null)
  assert.equal(host.textContent, '')
})

test('独占一段的加粗小标题与普通行内加粗分开排版', () => {
  const host = renderMarkdown('**需求重组（按领域）**\n\n- **需求** 清单\n\n**查重** 合并\n\n**甲** 和 **乙**')
  assert.equal(host.querySelectorAll('[data-bold-line]').length,1)
  assert.equal(host.querySelector('[data-bold-line]').textContent,'需求重组（按领域）')
  renderMarkdown('正文\n\n    第一行\n      第二行',host)
  assert.equal(host.querySelector('[data-bold-line]'),null)
  assert.equal(host.querySelector('pre code').textContent,'第一行\n  第二行\n')
})

test('侧栏直接渲染 Markdown 时，段落和列表之间的 HTML 换行不占行高', t => {
  const style = document.createElement('style')
  style.textContent = readFileSync(new URL('./board.css',import.meta.url),'utf8')
  const drawer = document.createElement('aside')
  drawer.id = 'drawer'
  drawer.innerHTML = '<details open><div id="description"></div><div id="criteria"></div></details><div id="context"></div><div id="note"></div>'
  document.head.append(style)
  document.body.append(drawer)
  t.after(()=>{drawer.remove();style.remove()})
  for (const host of drawer.querySelectorAll('div')) {
    renderMarkdown('开头\n\n**核对结果**\n\n- 甲\n- 乙\n\n    代码',host)
    const computed = window.getComputedStyle(host)
    assert.equal(computed.whiteSpace,'normal',host.id)
    assert.equal(window.getComputedStyle(host.querySelector('li+li')).marginTop,'3px')
  }
})

const {detailDocuments} = await import('./documents.js')

test('原生 Markdown 优先，更新进展时卸载旧实例，迟到的错误不覆盖新内容',async()=>{
  const host = renderMarkdown('旧的预览')
  const callbacks = []
  const released = []
  const docs = detailDocuments((node,text,fail)=>{
    callbacks.push(fail)
    node.textContent = text
    return ()=>released.push(text)
  })
  docs.show(host,'第一段')
  assert.ok(host.querySelector('.chat-document'))
  assert.equal(host.classList.contains('markdown'),false)
  docs.show(host,'第二段')
  callbacks[0]()
  await Promise.resolve()
  assert.equal(host.textContent,'第二段')
  assert.deepEqual(released,['第一段'])
  docs.clear()
  callbacks[1]()
  await Promise.resolve()
  assert.deepEqual(released,['第一段','第二段'])
  assert.equal(host.classList.contains('markdown'),false)
})

test('原生模块缺失、抛错或异步失败时，用 Markdown-it 渲染同一份原文',async()=>{
  for (const render of [undefined,()=>{throw Error('render failed')},(_node,_text,fail)=>{
    fail()
    return ()=>{}
  }]) {
    const docs = detailDocuments(render)
    const host = document.createElement('div')
    docs.show(host,sample)
    await Promise.resolve()
    assert.equal(host.querySelectorAll('table').length,1)
    assert.equal(host.querySelectorAll('li').length,3)
    assert.equal(host.querySelector('.chat-document'),null)
    docs.show(host,'')
    assert.equal(host.childNodes.length,0)
    docs.clear()
  }
})

test('原生模块不可用时保留公式、Mermaid 与 HTML 源码，不执行代码块',()=>{
  const host = document.createElement('div')
  const docs = detailDocuments()
  const formula = '$$\\frac{a}{b}$$'
  const flow = 'flowchart LR\n  A --> B'
  const html = '<html><body><script>alert(1)</script></body></html>'
  docs.show(host,[formula,'','```mermaid',flow,'```','','```html',html,'```'].join('\n'))
  assert.equal(host.querySelector('p').textContent,formula)
  assert.equal(host.querySelector('.language-mermaid').textContent,flow+'\n')
  assert.equal(host.querySelector('.language-html').textContent,html+'\n')
  assert.equal(host.querySelector('iframe,script'),null)
  docs.clear()
})
