// Explicit opt-in only. Uses synthetic records and makes billable DeepSeek calls.
import { stack } from './test-module'
import { randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { run } from '../src/agent/run'
import type { Turn } from '../src/agent/examples'

if (existsSync('.env.agent')) process.loadEnvFile('.env.agent')
const { db, url, close } = await stack()
try {
  const setup = await fetch(url + '/auth/setup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'omit',
    redirect: 'error',
    body: JSON.stringify({ username: 'model-test', password: randomUUID() }),
  })
  assert.equal(setup.status, 200)
  const authorization = 'Bearer ' + (await setup.json()).token
  const turns: Turn[] = []
  let view = ''
  for (const question of [
    '请记住我的演示代号是蓝鲸。只需要简短回应。',
    '刚才我的演示代号是什么？请再查询客户 #101 的名称，回复时包含代号和客户名称。',
  ]) {
    let streamed = false
    const reply = await run(
      { url, authorization },
      question,
      'pi',
      AbortSignal.timeout(85000),
      (event) => {
        if (event.delta) streamed = true
        if (event.step) console.log(event.step)
        if (event.view) view = event.view
      },
      view ? { version: 1, view } : undefined,
      turns,
    )
    console.log(reply)
    assert(streamed)
    turns.push({ question, reply })
  }
  assert.match(turns[1].reply, /蓝鲸/)
  assert.match(turns[1].reply, /华远科技/)
  assert.equal(db.rev, 1)
} finally {
  close()
}
