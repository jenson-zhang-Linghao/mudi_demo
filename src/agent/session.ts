import { basePath } from '../base-path'
import { bearerToken } from '../bearer'
import type { BrowserOptions } from '@linghao-ai/markdown-browser'

// Install only on this task's MarkdownBrowser. Pi and login requests use their own transport.
export function sessionTransport(
  origin: string,
  authorization: string,
): Pick<BrowserOptions, 'headers' | 'fetch' | 'basePath'> {
  return {
    basePath,
    headers: { Authorization: authorization },
    async fetch(input, init) {
      const target = new URL(input instanceof Request ? input.url : input)
      if (target.origin !== origin || ![basePath + '/page', basePath + '/action'].includes(target.pathname))
        throw Error('会话凭证只能用于当前 CRM 页面和操作接口')
      return fetch(input, { ...init, credentials: 'omit', redirect: 'error' })
    },
  }
}

export async function authenticated(origin: string, authorization: string | undefined) {
  if (!authorization || !bearerToken(authorization)) return
  const r = await fetch(origin + '/auth/session', {
    headers: { authorization },
    signal: AbortSignal.timeout(4000),
    credentials: 'omit',
    redirect: 'error',
  })
  if (r.status >= 500) throw Error('登录服务不可用')
  if (r.ok && (await r.json()).user) return authorization
}
