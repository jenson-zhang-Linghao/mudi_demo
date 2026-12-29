import { request as http, type IncomingMessage, type ServerResponse } from 'node:http'
import { request as https } from 'node:https'
import { basePath } from '../base-path'
import { kinds } from '../shared/schema'

import { upstream } from '../shared/upstream'
export function gateway(
  apiUrl = process.env.CRM_API_URL || 'http://127.0.0.1:5410',
  rendererUrl = process.env.MDUI_SERVER_URL || 'http://127.0.0.1:5400',
  agentUrl = process.env.CRM_AGENT_URL || 'http://127.0.0.1:5297',
) {
  if (kinds.some((kind) => basePath === '/' + kind)) throw Error('MDUI_BASE_PATH 与页面路径冲突')
  const api = upstream(apiUrl),
    renderer = upstream(rendererUrl),
    agent = upstream(agentUrl)
  return (req: IncomingMessage, res: ServerResponse, next: (err?: unknown) => void) => {
    const path = req.url?.split('?')[0] ?? ''
    const target =
      path === basePath || path.startsWith(basePath + '/')
        ? renderer
        : path.startsWith('/auth/')
          ? api
          : ['/agent/status', '/agent/task'].includes(path)
            ? agent
            : undefined
    if (!target) return next()
    const host = req.headers.host ?? ''
    if (
      !/^(localhost|127\.0\.0\.1):\d+$/.test(host) ||
      (req.headers.origin && req.headers.origin !== 'http://' + host) ||
      /[\\#%]|\/\.\.?(\/|$)/.test(path)
    ) {
      res.writeHead(403).end()
      return
    }
    // Validate the browser origin before creating a new internal request. No cookies or forwarded host.
    const headers: Record<string, string> = {}
    for (const key of ['authorization', 'content-type', 'content-length', 'x-ai-view', 'accept']) {
      const value = req.headers[key]
      if (typeof value === 'string') headers[key] = value
    }
    if (req.headers.origin && target === renderer) headers.origin = target.origin
    const request = target.protocol === 'https:' ? https : http
    const proxy = request(
      target,
      { path: target === agent ? req.url!.slice(6) : req.url, method: req.method, headers },
      (response) => {
        for (const [key, value] of Object.entries(response.headers)) {
          if (
            value !== undefined &&
            !['connection', 'transfer-encoding', 'keep-alive', 'set-cookie', 'location'].includes(key)
          )
            res.setHeader(key, value)
        }
        res.writeHead(response.statusCode ?? 502)
        response.on('error', () => res.destroy())
        response.pipe(res)
      },
    )
    proxy.on('error', () => {
      if (res.headersSent) return res.destroy()
      res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
      res.end(JSON.stringify({ error: '上游服务不可用' }))
    })
    proxy.setTimeout(120000, () => proxy.destroy())
    res.on('close', () => proxy.destroy())
    req.pipe(proxy)
  }
}
