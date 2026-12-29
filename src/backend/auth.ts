import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { DatabaseSync } from 'node:sqlite'
import { bearerToken } from '../bearer'

type Middleware = (req: IncomingMessage, res: ServerResponse, next: (err?: unknown) => void) => void

const hash = (s: string) =>
  createHash('sha256')
    .update('bearer:' + s)
    .digest('hex')
const secret = () => randomBytes(32).toString('base64url')
function derive(password: string, salt: string) {
  return new Promise<Buffer>((resolve, reject) =>
    scrypt(password, salt, 64, { N: 131072, r: 8, p: 1, maxmem: 192 * 1024 * 1024 }, (err, key) =>
      err ? reject(err) : resolve(key),
    ),
  )
}
function reply(res: ServerResponse, status: number, data: object) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
  res.end(JSON.stringify(data))
}
async function readBody(req: IncomingMessage) {
  let body = ''
  req.setEncoding('utf8')
  for await (const chunk of req) {
    body += chunk
    if (body.length > 4096) throw Error()
  }
  return JSON.parse(body)
}

export function withAuth(db: DatabaseSync, business: Middleware): Middleware {
  db.exec(`CREATE TABLE IF NOT EXISTS crm_admin(
      id INTEGER PRIMARY KEY CHECK(id=1),username TEXT NOT NULL,salt TEXT NOT NULL,verifier BLOB NOT NULL);
    CREATE TABLE IF NOT EXISTS crm_sessions(
      digest TEXT PRIMARY KEY,expires INTEGER NOT NULL);`)
  // Older databases require a non-null context_key. Only the renderer manages view keys now.
  const legacy = db.prepare("SELECT 1 FROM pragma_table_info('crm_sessions') WHERE name='context_key'").get()
  const insertSession = db.prepare(
    legacy
      ? "INSERT INTO crm_sessions(digest,expires,context_key) VALUES(?,?,'')"
      : 'INSERT INTO crm_sessions(digest,expires) VALUES(?,?)',
  )
  const account = () =>
    db.prepare('SELECT * FROM crm_admin WHERE id=1').get() as
      | { username: string; salt: string; verifier: Uint8Array }
      | undefined
  let attempts: number[] = []
  let pending = 0
  const handle: Middleware = async (req, res, next) => {
    const path = req.url?.split('?')[0] || ''
    const isBusiness = path.startsWith('/api/')
    if (!isBusiness && !path.startsWith('/auth/')) return next()
    res.setHeader('Cache-Control', 'no-store')
    const host = req.headers.host || ''
    if (
      !/^(localhost|127\.0\.0\.1):\d+$/.test(host) ||
      (req.headers.origin && req.headers.origin !== 'http://' + host)
    )
      return reply(res, 403, { error: '仅允许本机同源访问' })
    const now = Date.now()
    const token = bearerToken(req.headers.authorization)
    const digest = token && hash(token)
    const session = digest
      ? db.prepare('SELECT expires FROM crm_sessions WHERE digest=? AND expires>?').get(digest, now)
      : undefined
    if (isBusiness) {
      if (!session || !token) return reply(res, 401, { error: '请先登录' })
      return business(req, res, next)
    }
    const user = account()
    if (path === '/auth/session' && req.method === 'GET') {
      return reply(res, 200, {
        setup: !user,
        user: session ? user?.username : null,
        expires: session?.expires,
      })
    }
    if (req.method !== 'POST' || req.headers['content-type']?.split(';')[0] !== 'application/json')
      return reply(res, 400, { error: '需要 JSON 请求' })
    if (path === '/auth/logout') {
      if (digest) db.prepare('DELETE FROM crm_sessions WHERE digest=?').run(digest)
      return reply(res, 200, { user: null })
    }
    const setup = path === '/auth/setup'
    if (!setup && path !== '/auth/login') return reply(res, 404, { error: '未知接口' })
    if (setup && user) return reply(res, 409, { error: '管理员已创建，请登录' })
    if (!setup && !user) return reply(res, 409, { error: '请先创建管理员账号' })
    const data = await readBody(req).catch(() => null)
    if (typeof data?.username !== 'string' || typeof data.password !== 'string' || data.password.length > 128)
      return reply(res, 400, { error: '账号或密码格式有误' })
    const username = data.username.trim()
    if (setup && (!/^[\p{L}\p{N}_.-]{2,32}$/u.test(username) || data.password.trim().length < 8)) {
      return reply(res, 400, { error: '账号限 2 至 32 个文字、数字或 _ . -，密码至少 8 位' })
    }
    attempts = attempts.filter((time) => time > now - 60000)
    if (attempts.length >= 8 || pending >= 2)
      return reply(res, 429, { error: '登录尝试过于频繁，请稍后重试' })
    const salt = user?.salt ?? secret()
    pending++
    const key = await derive(data.password, salt).finally(() => pending--)
    if (setup) {
      const inserted = db.prepare('INSERT OR IGNORE INTO crm_admin VALUES(1,?,?,?)').run(username, salt, key)
      if (!inserted.changes) return reply(res, 409, { error: '管理员已创建，请登录' })
    } else if (!user || !timingSafeEqual(key, user.verifier) || username !== user.username) {
      attempts.push(now)
      return reply(res, 401, { error: '账号或密码不正确' })
    }
    attempts = []
    const value = secret()
    const ttl = data.remember === true ? 7 * 86400 : 8 * 3600
    const expires = now + ttl * 1000
    db.prepare('DELETE FROM crm_sessions WHERE expires<=? OR digest=?').run(now, digest || '')
    insertSession.run(hash(value), expires)
    reply(res, 200, { user: username, token: value, expires, setup: false })
  }
  return (req, res, next) => Promise.resolve(handle(req, res, next)).catch(next)
}
