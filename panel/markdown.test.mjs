import {test} from 'node:test'
import assert from 'node:assert/strict'
import {JSDOM} from 'jsdom'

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
