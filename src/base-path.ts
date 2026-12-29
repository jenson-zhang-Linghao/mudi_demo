import { normalizeBasePath } from '@linghao-ai/markdown-browser/protocol'

// Evaluated by the Node host, Vite and Agent at startup, never embedded in the Web bundle.
export const basePath = normalizeBasePath(process.env.MDUI_BASE_PATH)
if (/^\/(auth|assets|agent)(\/|$)/.test(basePath)) throw Error('MDUI_BASE_PATH 与登录、Agent 或静态资源路径冲突')

export function configureWeb(html: string) {
  return html.replace('<head>', '<head><meta name="mdui-base-path" content="' + basePath + '">')
}
