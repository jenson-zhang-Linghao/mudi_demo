import { createRenderer } from '@linghao-ai/mdui-server'
import { fileURLToPath } from 'node:url'
import { basePath } from '../base-path'
const port = Number(process.env.MDUI_SERVER_PORT || 5400)
const server = await createRenderer(
  {
    maxResponseBytes: 4 * 1024 * 1024,
    applications: [
      {
        module: './crm.mjs',
        basePath,
        backend: process.env.CRM_API_URL || 'http://127.0.0.1:5410',
        sessionPath: '/auth/session',
      },
    ],
  },
  fileURLToPath(new URL('./', import.meta.url)),
)
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => server.close())
server.listen(port, '127.0.0.1', () => console.log('MDUI Server http://127.0.0.1:' + port + basePath))
