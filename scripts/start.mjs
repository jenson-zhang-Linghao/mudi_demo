import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const dev = process.argv[2] === 'dev'
const index = process.argv.indexOf('--port')
const port = Number(index > 0 ? process.argv[index + 1] : process.env.CRM_PORT || 5290)
const api = Number(process.env.CRM_API_PORT || 5410)
const renderer = Number(process.env.MDUI_SERVER_PORT || 5400)
const agent = Number(process.env.CRM_AGENT_PORT || port + 7)
const ports = [port, api, renderer, agent]
if (new Set(ports).size !== 4 || ports.some((p) => !Number.isInteger(p) || p < 1024 || p > 65535))
  throw Error('服务端口冲突或无效')
const local = (path) => fileURLToPath(new URL((dev ? '../dist/' : './') + path, import.meta.url))
const url = (p) => 'http://127.0.0.1:' + p
const env = { ...process.env, NODE_ENV: dev ? 'development' : 'production', CRM_PORT: String(port) }
for (const key of [
  'CRM_DB_PATH',
  'CRM_PASSWORD',
  'CRM_USERNAME',
  'MDUI_VIEW_KEY',
  'AI_GUI_VIEW_KEY',
  'DEEPSEEK_API_KEY',
  'MDUI_TOKEN',
  'PPTGEN_CONFIG_DIR',
])
  delete env[key]
const children = []
let closing = false
function stop(code) {
  if (closing) return
  closing = true
  process.exitCode = code ?? 1
  for (const child of children) child.kill()
}
function launch(args, config) {
  const child = spawn(process.execPath, args, { env: { ...env, ...config }, stdio: 'inherit' })
  children.push(child)
  child.on('exit', stop)
  child.on('error', (error) => {
    console.error(error.message)
    stop(1)
  })
}
const backend = process.env.CRM_API_URL || url(api)
if (!process.env.CRM_API_URL)
  launch(dev ? ['--import', 'tsx', 'src/backend/main.ts'] : [local('backend/server.mjs')], {
    CRM_API_PORT: String(api),
    CRM_DB_PATH: process.env.CRM_DB_PATH,
  })
if (!process.env.MDUI_SERVER_URL)
  launch([local('renderer/server.mjs')], {
    CRM_API_URL: backend,
    MDUI_SERVER_PORT: String(renderer),
    MDUI_VIEW_KEY: process.env.MDUI_VIEW_KEY ?? randomBytes(32).toString('base64url'),
  })
launch(
  dev
    ? [
        fileURLToPath(new URL('./bin/vite.js', import.meta.resolve('vite/package.json'))),
        '--host',
        '127.0.0.1',
        '--port',
        String(port),
        '--strictPort',
      ]
    : [local('web/gateway.mjs')],
  {
    CRM_API_URL: backend,
    MDUI_SERVER_URL: process.env.MDUI_SERVER_URL || url(renderer),
    CRM_AGENT_URL: process.env.CRM_AGENT_URL || url(agent),
  },
)
if (!process.env.CRM_AGENT_URL) {
  if (existsSync('.env.agent')) process.loadEnvFile('.env.agent')
  launch(dev ? ['--import', 'tsx', 'src/agent/server.ts'] : [local('agent/agent.mjs')], {
    CRM_AGENT_PORT: String(agent),
    CRM_URL: url(port),
    DEEPSEEK_API_KEY: process.env.DEEPSEEK_API_KEY,
    PPTGEN_CONFIG_DIR: process.env.PPTGEN_CONFIG_DIR,
  })
}
for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => stop(0))
