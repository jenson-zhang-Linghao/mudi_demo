import { upstream } from '../shared/upstream'
import { createServer } from 'node:http'
import { authenticated } from './session'
import { run } from './run'
import { modelKey } from './config'
import type { EventData } from './examples'

const key = modelKey()
const port = Number(process.env.CRM_PORT || 5290)
const agentPort = Number(process.env.CRM_AGENT_PORT || 5297)
const origin = upstream(process.env.CRM_URL || 'http://127.0.0.1:' + port).origin
createServer(async (req, res) => {
  if (
    !['localhost:' + agentPort, '127.0.0.1:' + agentPort].includes(req.headers.host || '') ||
    req.headers.origin
  ) {
    res.writeHead(403).end()
    return
  }
  res.setHeader('Cache-Control', 'no-store')
  let authorization
  try {
    authorization = await authenticated(origin, req.headers.authorization)
  } catch {
    res.writeHead(502).end()
    return
  }
  if (!authorization) {
    res.writeHead(401).end()
    return
  }
  if (req.url === '/status') {
    res.end(JSON.stringify({ ready: Boolean(key) }))
    return
  }
  if (req.method !== 'POST' || req.url !== '/task' || req.headers['content-type'] !== 'application/json') {
    res.writeHead(404).end()
    return
  }
  const controller = new AbortController()
  res.on('close', () => controller.abort())
  const emit = (event: EventData) => {
    if (!res.destroyed) res.write(JSON.stringify(event) + '\n')
  }
  try {
    let raw = ''
    req.setEncoding('utf8')
    for await (const chunk of req) {
      raw += chunk
      if (raw.length > 1500000) throw Error('请求过长')
    }
    const { task, mode, view, version, history = [] } = JSON.parse(raw)
    if (
      !Array.isArray(history) ||
      history.length > 10 ||
      history.some(
        (h) =>
          !h ||
          typeof h.question !== 'string' ||
          typeof h.reply !== 'string' ||
          h.question.length > 2000 ||
          h.reply.length > 4000,
      ) ||
      typeof task !== 'string' ||
      !task.trim() ||
      task.length > 2000 ||
      !['offline', 'pi', 'local'].includes(mode) ||
      !Number.isInteger(version) ||
      typeof view !== 'string'
    )
      throw Error('任务参数无效')
    res.writeHead(200, { 'Content-Type': 'application/x-ndjson' })
    emit({
      step:
        mode === 'pi' ? 'Pi Agent · DeepSeek' : mode === 'local' ? '本地查询' : 'MarkdownBrowser · 离线任务',
    })
    emit({
      answer: await run(
        { url: origin, authorization },
        task,
        mode,
        controller.signal,
        emit,
        { view, version },
        history,
        key,
      ),
    })
  } catch (e) {
    const message = (e as Error).message
    emit({ error: key && message.includes(key) ? '模型服务调用失败' : message })
  }
  res.end()
}).listen(agentPort, '127.0.0.1', () => console.log('CRM Agent http://127.0.0.1:' + agentPort))
