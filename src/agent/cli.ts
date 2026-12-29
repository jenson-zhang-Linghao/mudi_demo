import { upstream } from '../shared/upstream'
import { existsSync } from 'node:fs'
import { run } from './run'
import { examples } from './examples'
if (existsSync('.env.agent')) process.loadEnvFile('.env.agent')
const [choice = '1', ...args] = process.argv.slice(2)
const pi = choice === '--pi'
const task = pi ? args.join(' ') : examples[Number(choice) - 1]
if (!task) throw Error('用法：npm run agent -- 1 至 5，或 npm run agent -- --pi "任务"')
const port = Number(process.env.CRM_PORT || 5290)
if (!Number.isInteger(port) || port < 1024 || port > 65528) throw Error('端口无效')
const origin = upstream(process.env.CRM_URL || 'http://127.0.0.1:' + port).origin
const username = process.env.CRM_USERNAME,
  password = process.env.CRM_PASSWORD
if (!username || !password) throw Error('请先在网页创建管理员，并设置 CRM_USERNAME 和 CRM_PASSWORD')
const login = await fetch(origin + '/auth/login', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  credentials: 'omit',
  redirect: 'error',
  body: JSON.stringify({ username, password }),
})
const { token, error } = await login.json()
if (!login.ok || !token) throw Error(error || '登录失败')
const authorization = 'Bearer ' + token
try {
  const result = await run(
    { url: origin, authorization },
    task,
    pi ? 'pi' : 'offline',
    new AbortController().signal,
    (e) => {
      if (e.step) console.log(e.step)
    },
  )
  console.log(result)
} finally {
  await fetch(origin + '/auth/logout', {
    method: 'POST',
    headers: { authorization, 'content-type': 'application/json' },
    body: '{}',
    credentials: 'omit',
    redirect: 'error',
  })
}
