import { MarkdownBrowser, parseLine, type Receipt, type Fields } from '@linghao-ai/markdown-browser'
import { examples } from './examples'
import { day } from '../shared/schema'

export function ref(b: MarkdownBrowser, label: string, id?: number) {
  const hits = b.markdown
    .split('\n')
    .filter((l) => id === undefined || l.startsWith(id + ' '))
    .flatMap(parseLine)
    .filter((t) => t.kind !== 'field' && !t.blocked && t.label === label)
  if (hits.length !== 1 || hits[0].kind === 'field')
    throw Error('请确认唯一操作 ' + label + (id ? ' #' + id : ''))
  return hits[0].ref
}
export async function offline(b: MarkdownBrowser, task: string, note: (text: string) => void = () => {}) {
  const index = examples.indexOf(task)
  if (index < 0) throw Error('离线模式仅支持列出的任务。自由指令请切换到 Pi Agent。')
  const run = async (p: Promise<Receipt>) => {
    const r = await p
    if (!r.ok) throw Error(r.message)
    note(r.message)
    return r.message
  }
  const click = (label: string, id?: number) => run(b.click(ref(b, label, id)))
  const create = async (label: string, fields: Fields) => {
    await click('新增' + label)
    const message = await run(b.submit(ref(b, '保存'), fields))
    const id = /#(\d+)/.exec(message)?.[1]
    if (!id) throw Error('保存回执未返回编号')
    return id
  }
  async function results() {
    const rows: string[] = []
    for (let page = 1; page <= 100; page++) {
      rows.push(
        ...b.markdown
          .split('\n')
          .filter((l) => /^\d+ |^\S+ \d+ ¥/.test(l))
          .map((l) => l.split(' [')[0]),
      )
      if (!b.markdown.includes('[下一页](click:')) return rows.join('\n') || '无匹配记录'
      if (page === 100) throw Error('查询超过 100 页，请缩小范围')
      await click('下一页')
    }
    return rows.join('\n')
  }
  await b.open('/')
  if (index === 4) {
    await b.open('/reports')
    return results()
  }
  await b.open('/customers')
  if (index === 0) {
    b.fill('query', '上海')
    b.select('level', 'A级')
    await run(b.submit())
    return results()
  }
  if (index === 3) {
    const customer = await create('客户', { name: '远航科技', city: '上海', level: 'A级' })
    await b.open('/contacts')
    await create('联系人', { name: '王经理', customer, status: '主要' })
    await b.open('/deals')
    const deal = await create('商机', { name: '远航科技软件采购', customer, amount: '500000', date: day(30) })
    return '已创建远航科技 #' + customer + '、主要联系人王经理和商机 #' + deal + '（¥500,000）'
  }
  await run(b.submit({ query: '#101' }))
  if (!b.markdown.includes('101 华远科技 ')) throw Error('客户名称已改变，请先核对 #101')
  if (index === 1) {
    await click('商机', 101)
    return results()
  }
  await click('跟进', 101)
  const next = day(3)
  await create('跟进', { name: '已确认采购意向', status: '电话', next })
  await b.open('/tasks')
  await run(b.submit({ query: '再次跟进 · 已确认采购意向' }))
  if (!b.markdown.includes(next)) throw Error('请核对新任务日期')
  return '已记录电话跟进，并创建 ' + next + ' 的回访任务。'
}
