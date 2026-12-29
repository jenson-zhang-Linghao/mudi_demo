import { cents, modules, stages, owners, openDeals, type Row, type Kind } from '../shared/schema'
import { pageSize, type ListResult, type Report, type Related } from '../shared/api'
import type { Store } from './store'

export function list(db: Store, kind: Kind, params: URLSearchParams): ListResult {
  const customer = params.get('customer')
  const filter = params.get('filter')
  const q = (params.get('query') ?? '').trim().toLowerCase()
  const companies = new Map(db.rows('customers').map((r) => [String(r.id), r.data.name]))
  const records = db
    .rows(kind)
    .filter(
      ({ data: d, id }) =>
        (!customer || customer === d.customer) &&
        (!filter || filter === '全部' || d[modules[kind].status] === filter) &&
        (q.startsWith('#')
          ? q === '#' + id
          : [...Object.values(d), companies.get(d.customer) ?? '', String(id)]
              .join(' ')
              .toLowerCase()
              .includes(q)),
    )
  const size = params.get('export') === '1' ? 200 : pageSize
  const page = Math.min(
    Math.max(1, Math.ceil(records.length / size)),
    Math.max(1, Number.parseInt(params.get('page') ?? '1', 10) || 1),
  )
  const notes = new Map<string, string>()
  if (kind === 'customers')
    for (const { data } of db.rows('notes'))
      if (data.date > (notes.get(data.customer) ?? '')) notes.set(data.customer, data.date)
  const rows = records.slice((page - 1) * size, page * size).map((row) => ({
    ...row,
    company: companies.get(row.data.customer),
    lastNote: notes.get(String(row.id)),
    paid: kind === 'contracts' ? db.paid(String(row.id)) : undefined,
  }))
  return { rev: db.rev, page, total: records.length, rows, company: companies.get(customer ?? '') }
}

export function related(db: Store, customer: string): Related {
  return (['contacts', 'deals', 'notes', 'tasks', 'contracts'] as const).map((kind) => {
    const rows = db.rows(kind).filter((r) => r.data.customer === customer)
    return { kind: modules[kind].noun, count: rows.length, latest: rows[0]?.data.name }
  })
}

export function report(db: Store, byStage: boolean): Report {
  const deals = db.rows('deals')
  const sum = (rows: Row[]) => rows.reduce((n, r) => n + cents(r.data.amount), 0) / 100
  function group(rows: Row[], label: string, id: number) {
    const won = rows.filter((r) => r.data.status === '赢单')
    return {
      label,
      id,
      count: rows.length,
      open: sum(rows.filter(openDeals)),
      won: sum(won),
      wins: won.length,
    }
  }
  const groups = (byStage ? stages : owners).map((label, i) =>
    group(
      deals.filter((r) => r.data[byStage ? 'status' : 'owner'] === label),
      label,
      i + 1,
    ),
  )
  return { rev: db.rev, groups, total: group(deals, '合计', 0) }
}
