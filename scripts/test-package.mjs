// Run only the four unpacked artifacts with independent process environments.
import { MarkdownBrowser } from '@linghao-ai/markdown-browser'
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { createHash, randomUUID, randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'

const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
const cwd = mkdtempSync(join(tmpdir(), 'crm-release-'))
const account = { username: 'smoke', password: randomUUID() }
const prefix = '/crm/api'
const children = new Map()
const url = (port) => 'http://127.0.0.1:' + port
async function freePort() {
  const probe = createServer()
  probe.listen(0, '127.0.0.1')
  await once(probe, 'listening')
  const port = probe.address().port
  await new Promise((resolve) => probe.close(resolve))
  return String(port)
}
const [port, api, renderer, agent] = await Promise.all(Array.from({ length: 4 }, freePort))
const host = url(port)
const units = {
  backend: [
    'server.mjs',
    { CRM_API_PORT: api, CRM_DB_PATH: join(cwd, 'test.sqlite') },
    url(api) + '/healthz',
  ],
  renderer: [
    'server.mjs',
    {
      MDUI_SERVER_PORT: renderer,
      CRM_API_URL: url(api),
      MDUI_VIEW_KEY: randomBytes(32).toString('base64url'),
    },
    url(renderer) + '/healthz',
  ],
  web: [
    'gateway.mjs',
    { CRM_PORT: port, CRM_API_URL: url(api), MDUI_SERVER_URL: url(renderer), CRM_AGENT_URL: url(agent) },
    host + '/',
  ],
  agent: [
    'agent.mjs',
    { CRM_AGENT_PORT: agent, CRM_URL: host, PPTGEN_CONFIG_DIR: cwd },
    url(agent) + '/status',
  ],
}
function unpack(name) {
  const archive = 'release/crm-' + name + '-' + version + '.tar.gz'
  const checksum = createHash('sha256').update(readFileSync(archive)).digest('hex')
  assert.equal(checksum, readFileSync(archive + '.sha256', 'utf8').split(' ')[0])
  const files = execFileSync('tar', ['-tzf', archive], { encoding: 'utf8' })
  assert.doesNotMatch(files, /(^|\/)(\.env|node_modules|src\/|data\/)|\.sqlite|\.(ts|tsx|mdx)$/m)
  assert.equal(files.includes('crm.mjs'), name === 'renderer')
  assert(
    files
      .trim()
      .split('\n')
      .every((f) => f.startsWith(name + '/')),
  )
  execFileSync('tar', ['-xzf', archive, '-C', cwd])
  const dir = join(cwd, name)
  if (name === 'renderer' || name === 'agent') {
    execFileSync('npm', ['ci', '--omit=dev', '--no-fund', '--no-audit', '--prefer-offline'], {
      cwd: dir,
      stdio: 'inherit',
    })
    for (const dep of ['vite', 'tsx', 'typescript', '@mdx-js/mdx'])
      assert(!existsSync(join(dir, 'node_modules', dep)))
  }
}
async function start(name) {
  const [entry, settings, probe] = units[name]
  const child = spawn(process.execPath, [entry], {
    cwd: join(cwd, name),
    env: { PATH: process.env.PATH, MDUI_BASE_PATH: prefix, ...settings },
    stdio: 'inherit',
  })
  children.set(name, child)
  for (let i = 0; i < 150 && child.exitCode === null; i++) {
    const response = await fetch(probe).catch(() => null)
    if (response?.status === (name === 'agent' ? 401 : 200)) return
    await wait(100)
  }
  throw Error('启动失败 ' + name)
}
async function stop(name) {
  const child = children.get(name)
  if (child.exitCode === null && !child.signalCode) {
    const exited = once(child, 'exit')
    child.kill()
    await exited
  }
  children.delete(name)
}
const auth = (path, body, authorization = '') =>
  fetch(host + '/auth/' + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', authorization },
    body: JSON.stringify(body),
    redirect: 'error',
    credentials: 'omit',
  })
try {
  for (const name of Object.keys(units)) {
    unpack(name)
    await start(name)
  }
  const page = await (await fetch(host + '/customers?lab=1')).text()
  assert(page.includes('content="' + prefix + '"'))
  const assets = [...page.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)]
  assert(assets.length >= 2)
  for (const [, path] of assets) assert.equal((await fetch(host + path)).status, 200)
  for (const path of [
    '/renderer/crm.mjs',
    '/backend/server.mjs',
    '/test.sqlite',
    '/package.json',
    '/.env.agent',
    '/mdui/page',
    '/api/overview',
  ])
    assert.equal((await fetch(host + path)).status, 404, path)
  assert.equal((await fetch(host + prefix + '/page')).status, 401)
  const login = await auth('setup', account)
  assert.equal(login.status, 200)
  assert.equal(login.headers.get('set-cookie'), null)
  const authorization = 'Bearer ' + (await login.json()).token
  const headers = { authorization }
  assert.equal((await fetch(host + '/agent/status', { headers })).status, 200)
  assert.equal((await fetch(url(api) + prefix + '/page', { headers })).status, 404)
  assert.equal((await fetch(url(renderer) + '/api/overview', { headers })).status, 404)
  const result = execFileSync(process.execPath, ['cli.mjs', '4'], {
    cwd: join(cwd, 'agent'),
    env: {
      PATH: process.env.PATH,
      MDUI_BASE_PATH: prefix,
      CRM_URL: host,
      CRM_USERNAME: account.username,
      CRM_PASSWORD: account.password,
    },
    encoding: 'utf8',
    timeout: 20000,
  })
  assert.match(result, /已创建远航科技/)
  const browser = new MarkdownBrowser({ url: host, headers, basePath: prefix })
  await browser.open('/customers')
  await stop('renderer')
  assert.equal((await fetch(host + prefix + '/page', { headers })).status, 502)
  assert.equal((await fetch(url(api) + '/api/overview', { headers })).status, 200)
  await start('renderer')
  const search = await browser.submit({ query: '远航科技' })
  assert(search.ok)
  assert.match(search.page.markdown, /^\d+ 远航科技 /m)
  await stop('backend')
  assert.equal((await fetch(url(renderer) + '/healthz')).status, 200)
  assert.equal((await fetch(host + prefix + '/page', { headers })).status, 502)
  await start('backend')
  const fresh = new MarkdownBrowser({ url: host, headers, basePath: prefix })
  assert.match(await fresh.open('/customers'), /远航科技/)
  assert.equal((await auth('login', account)).status, 200)
  await auth('logout', {}, authorization)
  assert.equal((await fetch(host + '/agent/status', { headers })).status, 401)
  assert.equal((await fetch(host + prefix + '/page', { headers })).status, 401)
  console.log('✓ 四包独立部署、CLI 写入、渲染和业务分别重启、会话撤销验证通过')
} finally {
  await Promise.all([...children.keys()].map(stop))
  rmSync(cwd, { recursive: true, force: true })
}
