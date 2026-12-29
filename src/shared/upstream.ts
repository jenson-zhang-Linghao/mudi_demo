export function upstream(value: string) {
  const url = new URL(value)
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  if (url.href !== url.origin + '/' || !(url.protocol === 'https:' || (local && url.protocol === 'http:')))
    throw Error('上游需要 HTTPS 或本机 HTTP 根地址')
  return url
}
