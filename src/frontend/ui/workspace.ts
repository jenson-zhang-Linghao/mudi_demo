import { defaultBasePath } from '@linghao-ai/markdown-browser/protocol'

export const chatKey = 'crm.chat.v1'

export function clearWorkspace(
  storage: Pick<Storage, 'removeItem'> = sessionStorage,
  basePath = defaultBasePath,
) {
  if (basePath !== defaultBasePath) storage.removeItem('mdui.view.v1:' + basePath)
  // MDUI migrates the old key on first read. Logout can happen before that read.
  for (const name of [chatKey, 'mdui.view.v1', 'ai-gui.view.v1']) storage.removeItem(name)
}
