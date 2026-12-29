import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { configureWeb, basePath } from '../base-path'
import { kinds } from '../shared/schema'
import { gateway } from './proxy'
const web = new URL('./', import.meta.url)
const index = configureWeb(readFileSync(new URL('index.html', web), 'utf8'))
const handle = gateway()
const routes = new Set(['/', '/index.html', ...kinds.map((k) => '/' + k)])
const port = Number(process.argv[2] ?? process.env.CRM_PORT ?? 5290)
if (!Number.isInteger(port) || port < 1024 || port > 65528) throw Error('端口无效')

// Only expose the client entry and assets referenced by the compiled page.
const assets = new Map<string, Buffer>()
for (const [, path] of index.matchAll(/(?:src|href)="(\/assets\/[\w.-]+\.(?:js|css))"/g)) {
  assets.set(path, readFileSync(new URL(path.slice(1), web)))
}
const server = createServer((req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  if (!['localhost:' + port, '127.0.0.1:' + port].includes(req.headers.host ?? '')) {
    res.writeHead(403).end()
    return
  }
  handle(req, res, (error) => {
    if (error) {
      console.error('CRM 请求处理失败', (error as Error).name)
      res.writeHead(500).end()
      return
    }
    const path = req.url?.split('?')[0] ?? ''
    if (req.method === 'GET' || req.method === 'HEAD') {
      if (routes.has(path)) {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' })
        res.end(index)
        return
      }
      const asset = assets.get(path)
      if (asset) {
        res.writeHead(200, {
          'Content-Type': path.endsWith('.js') ? 'text/javascript; charset=utf-8' : 'text/css; charset=utf-8',
          'Cache-Control': 'public, max-age=31536000, immutable',
        })
        res.end(asset)
        return
      }
    }
    res.writeHead(404).end()
  })
})
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => server.close())
server.listen(port, '127.0.0.1', () => console.log('云帆 CRM http://127.0.0.1:' + port + ' · ' + basePath))
