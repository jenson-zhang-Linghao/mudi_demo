import { defineRemoteModule } from '@linghao-ai/mdui-server/module'
import { countTokens } from 'gpt-tokenizer/encoding/o200k_base'
import { createCRM } from './pages/app'
import { html } from './pages/html'
import type { Dashboard } from '../shared/api'

export default defineRemoteModule({
  code: 'crm',
  name: '云帆 CRM',
  version: '2.0.0',
  html,
  metrics: (_, md, markup) => ({ html: countTokens(markup), markdown: countTokens(md) }),
  load: ({ api }) => api.get<Dashboard>('/api/overview'),
  createApp: ({ api, data }) => createCRM(api, data),
})
