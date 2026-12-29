import type { Store } from './store'
import { day, openDeals, stages, cents, money, type Row } from '../shared/schema'

const total = (rows: Row[]) => rows.reduce((n, r) => n + cents(r.data.amount), 0) / 100
export function overview(db: Store) {
  const deals = db.rows('deals'),
    payments = db.rows('payments'),
    contracts = db.rows('contracts')
  const live = deals.filter(openDeals)
  const customers = new Map(db.rows('customers').map((r) => [String(r.id), r.data.name]))
  const tasks = db
    .rows('tasks')
    .filter((r) => r.data.status === '待完成')
    .sort((a, b) => a.data.date.localeCompare(b.data.date))
  const today = day()
  const months = Array.from({ length: 6 }, (_, i) => {
    const d = new Date()
    d.setDate(1)
    d.setMonth(d.getMonth() + i - 5)
    const prefix = dayForMonth(d)
    const sum = (list: Row[]) => total(list.filter((r) => r.data.date.startsWith(prefix)))
    return {
      label: d.getMonth() + 1 + '月',
      sales: sum(contracts.filter((r) => r.data.status !== '待签署')),
      paid: sum(payments),
    }
  })
  const funnel = stages.slice(0, 4).map((label) => {
    const group = deals.filter((r) => r.data.status === label)
    return { label, count: group.length, amount: total(group) }
  })
  const metrics = [
    {
      label: '客户总数',
      value: String(customers.size),
      note: 'A级客户 ' + db.rows('customers').filter((r) => r.data.level === 'A级').length + ' 家',
      path: '/customers',
    },
    { label: '进行中商机', value: String(live.length), note: '预计 ' + money(total(live)), path: '/deals' },
    {
      label: '本月签约额',
      value: money(months[5].sales),
      note: '已回款 ' + money(months[5].paid),
      path: '/contracts',
    },
    {
      label: '今日待办',
      value: String(tasks.filter((r) => r.data.date === today).length),
      note: '逾期 ' + tasks.filter((r) => r.data.date < today).length + ' 项',
      path: '/tasks',
    },
  ]
  return {
    metrics,
    months,
    funnel,
    recent: live.slice(0, 5),
    tasks: tasks.slice(0, 5).map((r) => ({ ...r, company: customers.get(r.data.customer) })),
  }
}
function dayForMonth(d: Date) {
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0')
}
