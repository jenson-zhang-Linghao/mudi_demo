import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { withAuth } from './auth'
import { BusinessError, type Store } from './store'
import { overview } from './overview'
import { list, report, related } from './queries'
import { day, kinds, type Kind } from '../shared/schema'
import { attachmentLimit, type Attachment, type Mutation, type Dashboard } from '../shared/api'

function reply(res: ServerResponse, status: number, body: object) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify(body))
}

async function body(req: IncomingMessage): Promise<Mutation> {
  if (req.headers['content-type']?.split(';')[0] !== 'application/json')
    throw new BusinessError('需要 JSON 请求')
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > 3 * 1024 * 1024) throw new BusinessError('请求过大')
    chunks.push(chunk)
  }
  const data = JSON.parse(Buffer.concat(chunks).toString())
  if (
    !Number.isSafeInteger(data?.rev) ||
    !Number.isSafeInteger(data.id) ||
    data.id < 0 ||
    !['save', 'convert', 'delete', 'toggle'].includes(data.operation)
  )
    throw new BusinessError('操作无效')
  return data
}

function decode(file: Attachment) {
  if (
    typeof file?.name !== 'string' ||
    file.name.length > 120 ||
    /[\\/\x00-\x1f]/.test(file.name) ||
    !/\.(pdf|txt|png|jpg)$/i.test(file.name) ||
    typeof file.base64 !== 'string'
  )
    throw new BusinessError('附件格式无效')
  const bytes = Buffer.from(file.base64, 'base64')
  if (bytes.length > attachmentLimit || bytes.toString('base64') !== file.base64)
    throw new BusinessError('附件大小或编码无效')
  return { name: file.name, bytes }
}

function mutate(db: Store, kind: Kind, m: Mutation) {
  let id = m.id
  const rev = db.write(m.rev, () => {
    if (id) db.get(kind, id)
    if (m.operation === 'save') {
      if (
        !m.values ||
        typeof m.values !== 'object' ||
        Array.isArray(m.values) ||
        Object.values(m.values).some((v) => typeof v !== 'string') ||
        (m.file && kind !== 'contracts')
      )
        throw new BusinessError('表单参数无效')
      id = db.save(kind, id, m.values, m.file ? decode(m.file) : undefined)
    } else if (!id) throw new BusinessError('缺少记录编号')
    else if (m.operation === 'delete') db.remove(kind, id)
    else if (m.operation === 'convert' && kind === 'leads') id = db.convert(id)
    else if (m.operation === 'toggle' && kind === 'tasks') {
      const task = db.get(kind, id)
      db.save(kind, id, { ...task, status: task.status === '已完成' ? '待完成' : '已完成' })
    } else throw new BusinessError('操作无效')
  })
  return { id, rev }
}

export function createBackend(db: Store) {
  let dashboard: Dashboard | undefined
  let date = ''
  async function api(req: IncomingMessage, res: ServerResponse) {
    const { pathname, searchParams } = new URL(req.url!, 'http://localhost')
    const get = req.method === 'GET'
    if (get && pathname === '/api/overview') {
      if (dashboard?.rev !== db.rev || date !== day()) {
        date = day()
        dashboard = { rev: db.rev, overview: overview(db) }
      }
      return reply(res, 200, dashboard)
    }
    if (get && pathname === '/api/reports')
      return reply(res, 200, report(db, searchParams.get('group') === 'stage'))
    const match = /^\/api\/(related|attachments)\/([1-9]\d*)$/.exec(pathname)
    if (get && match) {
      if (match[1] === 'related') return reply(res, 200, { rev: db.rev, items: related(db, match[2]) })
      const file = db.download(Number(match[2]))
      return reply(res, 200, {
        rev: db.rev,
        name: file.name,
        base64: Buffer.from(await file.arrayBuffer()).toString('base64'),
      })
    }
    const kind = /^\/api\/records\/(\w+)$/.exec(pathname)?.[1] as Kind
    if (kind && kinds.includes(kind) && kind !== 'reports') {
      if (get) return reply(res, 200, list(db, kind, searchParams))
      if (req.method === 'POST') {
        const input = await body(req)
        if (input.rev !== db.rev) return reply(res, 409, { error: '数据已变化' })
        // Domain validation failures are safe to show in the form. Never expose SQLite errors.
        try {
          return reply(res, 200, mutate(db, kind, input))
        } catch (e) {
          if (e instanceof BusinessError) return reply(res, 200, { error: e.message })
          throw e
        }
      }
    }
    reply(res, 404, { error: '未知业务接口' })
  }
  const handle = withAuth(db.db, (req, res, next) => void api(req, res).catch(next))
  return createServer((req, res) => {
    if (req.method === 'GET' && req.url === '/healthz') return reply(res, 200, { ok: true })
    handle(req, res, (err) => {
      const status = !err ? 404 : err instanceof BusinessError || err instanceof SyntaxError ? 400 : 500
      reply(res, status, { error: '业务请求失败' })
    })
  })
}
