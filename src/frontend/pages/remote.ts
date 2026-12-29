import type { BusinessApi } from '@linghao-ai/mdui-server/module'
import type { Kind, Values } from '../../shared/schema'
import type {
  Attachment,
  Dashboard,
  ListResult,
  Mutation,
  Receipt,
  Related,
  Report,
  RecordRow,
} from '../../shared/api'

export type Dialog = {
  mode: 'edit' | 'delete' | 'convert' | 'detail'
  id: number
  data: Values
  related?: Related
}
export type State = {
  rev: number
  query: string
  filter: string
  page: number
  customer: string
  dialog?: Dialog
  list?: ListResult
  report?: Report
}

export class Remote {
  constructor(
    private api: BusinessApi,
    public dashboard: Dashboard,
  ) {}
  private written = false
  get rev() {
    return this.dashboard.rev
  }
  private list(kind: Kind, s: State, page = s.page, exporting = false) {
    const params = new URLSearchParams({
      query: s.query,
      filter: s.filter,
      customer: s.customer,
      page: String(page),
    })
    if (exporting) params.set('export', '1')
    return this.api.get<ListResult>('/api/records/' + kind + '?' + params)
  }
  // Only a single page travels in the view. History stores filters alone.
  async load(path: string, s: State): Promise<State> {
    if (path === '/') {
      if (this.written) this.dashboard = await this.api.get<Dashboard>('/api/overview')
      return s
    }
    if (s.dialog) {
      if (s.dialog.mode === 'detail' && !s.dialog.related) {
        const { items, rev } = await this.api.get<{ items: Related; rev: number }>(
          '/api/related/' + s.dialog.id,
        )
        if (s.rev !== rev) throw Error('数据已变化，请重新打开列表')
        return { ...s, dialog: { ...s.dialog, related: items } }
      }
      return s
    }
    if (path === '/reports') {
      const report = await this.api.get<Report>(
        '/api/reports?group=' + (s.filter === '按阶段' ? 'stage' : 'owner'),
      )
      return { ...s, report, rev: report.rev }
    }
    const list = await this.list(path.slice(1) as Kind, s)
    return { ...s, list, page: list.page, rev: list.rev }
  }
  async write(kind: Kind, input: Mutation) {
    const result = await this.api.post<Receipt>('/api/records/' + kind, input)
    if ('error' in result) throw Error(result.error)
    this.written = true
    this.dashboard.rev = result.rev
    return result
  }
  async download(id: number, rev: number) {
    const file = await this.api.get<Attachment & { rev: number }>('/api/attachments/' + id)
    if (rev !== file.rev) throw Error('附件已变化，请重新打开列表')
    return new File([Buffer.from(file.base64, 'base64')], file.name, { type: 'application/octet-stream' })
  }
  async exportRows(kind: Kind, s: State) {
    const rows: RecordRow[] = []
    for (let page = 1; ; page++) {
      const part = await this.list(kind, s, page, true)
      if (part.rev !== s.rev) throw Error('数据已变化，请重新查询后导出')
      rows.push(...part.rows)
      if (rows.length >= part.total) return rows
      if (!part.rows.length || part.page !== page || rows.length >= 10000) throw Error('请缩小导出范围')
    }
  }
}
