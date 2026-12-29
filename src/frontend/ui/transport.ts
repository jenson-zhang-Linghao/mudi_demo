import { normalizeBasePath } from '@linghao-ai/markdown-browser/protocol'
export const basePath = normalizeBasePath(
  document.querySelector<HTMLMetaElement>('meta[name="mdui-base-path"]')?.content,
)
export const agentOrigin = location.origin + '/agent'

// One transport per signed-in workspace. Never forward the token to a redirect or another service.
export function sessionFetch(token: string): typeof fetch {
  return async (input, init) => {
    const request = new Request(input, init)
    const { origin, pathname } = new URL(request.url)
    const business = origin === location.origin && pathname.startsWith(basePath + '/')
    const agent = origin === location.origin && ['/agent/status', '/agent/task'].includes(pathname)
    if (!business && !agent) throw Error('仅允许访问 CRM 业务和 Agent 接口')
    const headers = new Headers(request.headers)
    headers.set('Authorization', 'Bearer ' + token)
    const response = await fetch(request, { headers, credentials: 'omit', redirect: 'error' })
    if (response.status === 401) window.dispatchEvent(new Event('crm-unauthorized'))
    return response
  }
}
