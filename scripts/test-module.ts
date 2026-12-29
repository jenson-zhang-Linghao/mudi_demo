// Exercise the frontend build, real MDUI server, HTTP backend and gateway on separate listeners.
import { createRenderer } from '@linghao-ai/mdui-server'
import { createServer, type Server } from 'node:http'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import { basePath } from '../src/base-path'
import { Store } from '../src/backend/store'
import { createBackend } from '../src/backend/server'
import { gateway } from '../src/gateway/proxy'

export async function stack() {
  const db = new Store(':memory:')
  const servers: Server[] = []
  function close() {
    for (const server of servers) {
      server.close()
      server.closeAllConnections()
    }
    db.db.close()
  }
  async function listen(server: Server) {
    servers.push(server)
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const address = server.address()
    if (!address || typeof address === 'string') throw Error('无法获取测试端口')
    return 'http://127.0.0.1:' + address.port
  }
  try {
    const backend = await listen(createBackend(db))
    const module = fileURLToPath(new URL('../dist/renderer/crm.mjs', import.meta.url))
    const renderer = await listen(
      await createRenderer({
        maxResponseBytes: 4194304,
        applications: [{ module, basePath, backend, sessionPath: '/auth/session' }],
      }),
    )
    const handle = gateway(backend, renderer)
    const url = await listen(createServer((req, res) => handle(req, res, () => res.writeHead(404).end())))
    return { url, db, backend, renderer, close }
  } catch (error) {
    close()
    throw error
  }
}
