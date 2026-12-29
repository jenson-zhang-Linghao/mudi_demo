import assert from 'node:assert/strict'
import test from 'node:test'
import { currentView } from '@linghao-ai/mdui/react'
import { clearWorkspace } from '../src/frontend/ui/workspace'

test('升级保留同一会话的旧页面，退出后新旧上下文和对话都不能恢复', (t) => {
  const items = new Map([
    ['ai-gui.view.v1', 'previous-view'],
    ['crm.chat.v1', 'previous-chat'],
    ['unrelated', 'keep'],
  ])
  const sessionStorage = {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => items.set(key, value),
    removeItem: (key: string) => items.delete(key),
  }
  Object.defineProperty(globalThis, 'window', { value: { sessionStorage }, configurable: true })
  t.after(() => {
    Reflect.deleteProperty(globalThis, 'window')
  })

  assert.equal(currentView(), 'previous-view')
  assert.equal(items.get('mdui.view.v1'), 'previous-view')
  assert.equal(items.has('ai-gui.view.v1'), false)
  items.set('ai-gui.view.v1', 'stale-view')
  clearWorkspace(sessionStorage)
  assert.equal(currentView(), undefined)
  assert.deepEqual([...items], [['unrelated', 'keep']])
})

test('自定义挂载点的页面在退出时清除，其他应用上下文保留', () => {
  const keys = new Set(['mdui.view.v1:/crm/api', 'mdui.view.v1:/other', 'crm.chat.v1'])
  clearWorkspace({ removeItem: (name) => keys.delete(name) }, '/crm/api')
  assert.deepEqual([...keys], ['mdui.view.v1:/other'])
})
