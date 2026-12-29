import { stack } from '../scripts/test-module'
import { basePath } from '../src/base-path'
import { fileURLToPath } from 'node:url'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { authenticated, sessionTransport } from '../src/agent/session'
import { run } from '../src/agent/run'
import { examples } from '../src/agent/examples'

async function fixture(t: TestContext) {
  const { url, db, close } = await stack()
  t.after(close)
  const user = { username: 'test-admin', password: randomUUID() }
  const post = (path: string, data: object, authorization = '') =>
    fetch(url + path, {
      method: 'POST',
      headers: { authorization, 'content-type': 'application/json' },
      body: JSON.stringify(data),
    })
  const get = (path: string, authorization = '') => fetch(url + path, { headers: { authorization } })
  const login = async (setup = false) => {
    const r = await post(setup ? '/auth/setup' : '/auth/login', { ...user, remember: !setup })
    assert.equal(r.status, 200)
    assert.equal(r.headers.get('set-cookie'), null)
    const { token, expires } = await r.json()
    assert.match(token, /^[A-Za-z0-9_-]{43}$/)
    const remaining = expires - Date.now()
    assert(Math.abs(remaining - (setup ? 8 : 168) * 3600000) < 10000)
    return 'Bearer ' + token
  }
  return { url, db, get, post, user, login }
}

test('仅首次开放管理员设置，未登录和已退出会话均不能访问 CRM 与 Agent', async (t) => {
  const { url, db, user, login, get, post } = await fixture(t)
  assert.equal((await (await get('/auth/session')).json()).setup, true)
  for (const path of [
    basePath + '/page',
    basePath + '/view',
    basePath + '/events',
    basePath + '/view-events',
  ])
    assert.equal((await get(path)).status, 401)
  assert.equal((await post(basePath + '/action', {})).status, 401)
  assert.equal(await authenticated(url, undefined), undefined)
  assert.equal((await post('/auth/setup', { ...user, password: 'x' })).status, 400)
  const first = await login(true)
  assert.equal((await get(basePath + '/page', first)).status, 200)
  const raw = first.slice(7)
  const legacy = await fetch(url + basePath + '/page', {
    headers: { Cookie: 'crm_session_' + new URL(url).port + '=' + raw },
  })
  assert.equal(legacy.status, 401)
  assert.equal((await get(basePath + '/page?token=' + raw)).status, 401)
  assert.equal((await get(basePath + '/page', raw)).status, 401)
  assert.equal((await (await get('/auth/session', first)).json()).token, undefined)
  assert.equal(await authenticated(url, raw), undefined)
  assert.equal((await post('/auth/setup', user)).status, 409)
  assert.equal((await post('/auth/login', { ...user, password: 'invalid' })).status, 401)
  assert.equal(await authenticated(url, first), first)
  const second = await login()
  const original = globalThis.fetch
  const results = await Promise.all(
    [first, second].map((authorization, i) =>
      run({ url, authorization }, examples[i], 'offline', new AbortController().signal, () => {}),
    ),
  )
  assert.equal(globalThis.fetch, original)
  assert.match(results[0], /上海 A级/)
  assert.match(results[1], /数字化平台/)
  const logout = await post('/auth/logout', {}, first)
  assert.equal(logout.status, 200)
  assert.equal(logout.headers.get('set-cookie'), null)
  assert.equal((await get(basePath + '/page', first)).status, 401)
  assert.equal(await authenticated(url, first), undefined)
  assert.equal((await get(basePath + '/page', second)).status, 200)
  db.db.exec('UPDATE crm_sessions SET expires=0')
  assert.equal((await get(basePath + '/page', second)).status, 401)
})

test('登录会话之间不能混用页面上下文，重置业务数据保留账号', async (t) => {
  const { db, get, post, login } = await fixture(t)
  const a = await login(true)
  db.reset()
  const b = await login()
  const page = await (await get(basePath + '/page', a)).text()
  const view = /view=([\w-]+)/.exec(page)?.[1]
  assert(view)
  assert.equal((await post(basePath + '/events', { view }, b)).status, 409)
  assert.equal((await post(basePath + '/events', { view }, a)).status, 200)
  assert.equal((await (await get('/auth/session', b)).json()).user, 'test-admin')
})

test('Agent 并发请求分别绑定登录会话，过期后不借用其他会话', async (t) => {
  const { url, login, post } = await fixture(t)
  const first = await login(true)
  const second = await login()
  const original = globalThis.fetch
  const tasks = [first, second].map(async (authorization, i) => {
    let view = ''
    const events: string[] = []
    await run({ url, authorization }, examples[i], 'offline', new AbortController().signal, (event) => {
      if (event.view) view = event.view
      events.push(JSON.stringify(event))
    })
    assert(view)
    assert(!events.join('').includes(authorization.split(' ')[1]))
    assert.equal((await post(basePath + '/events', { view }, authorization)).status, 200)
    assert.equal((await post(basePath + '/events', { view }, i === 0 ? second : first)).status, 409)
  })
  await Promise.all(tasks)
  await post('/auth/logout', {}, first)
  await assert.rejects(
    run({ url, authorization: first }, examples[0], 'offline', new AbortController().signal, () => {}),
    /HTTP 401/,
  )
  assert.equal((await fetch(url + basePath + '/page')).status, 401)
  assert.equal(globalThis.fetch, original)
  const transport = sessionTransport(url, second)
  for (const endpoint of ['https://example.invalid' + basePath + '/page', url + '/auth/session']) {
    await assert.rejects(transport.fetch!(endpoint, { headers: transport.headers }), /只能用于当前 CRM/)
  }
})

test('MCP stdio 子进程通过指定前缀访问已打包模块，退出后无法继续读取', { timeout: 20000 }, async (t) => {
  const { url, login, post } = await fixture(t)
  const authorization = await login(true)
  const client = new Client({ name: 'crm-test', version: '1.0.0' })
  const cli = new URL('./cli.js', import.meta.resolve('@linghao-ai/mdui-mcp'))
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [fileURLToPath(cli)],
    env: { MDUI_URL: url, MDUI_BASE_PATH: basePath, MDUI_TOKEN: authorization.slice(7) },
  })
  t.after(() => client.close())
  await client.connect(transport)
  const { tools } = await client.listTools()
  assert.deepEqual(tools.map((t) => t.name).sort(), [
    'back',
    'clear',
    'click',
    'fill',
    'open',
    'read',
    'reset',
    'select',
    'submit',
  ])
  const opened = await client.callTool({ name: 'open', arguments: { path: '/customers' } })
  assert(!opened.isError)
  const result = await client.callTool({ name: 'submit', arguments: { fields: { query: '#101' } } })
  assert(!result.isError)
  assert.match(JSON.stringify(result.content), /华远科技/)
  assert(!JSON.stringify(result).includes(authorization.slice(7)))
  await post('/auth/logout', {}, authorization)
  const revoked = await client.callTool({ name: 'read', arguments: {} })
  assert(revoked.isError)
  assert.match(JSON.stringify(revoked.content), /401/)
})
