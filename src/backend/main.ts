import { createBackend } from './server'
import { Store } from './store'
const db = new Store(process.env.CRM_DB_PATH)
const server = createBackend(db)
const port = Number(process.env.CRM_API_PORT || 5410)
server.on('close', () => db.db.close())
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => server.close())
server.listen(port, '127.0.0.1', () => console.log('CRM API http://127.0.0.1:' + port))
