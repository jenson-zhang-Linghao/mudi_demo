import { type MarkdownBrowser, type Receipt } from '@linghao-ai/markdown-browser'
import { day } from '../shared/schema'
import { ref } from './offline'
import type { Turn } from './examples'

// A small, read-only fallback for machines without a model key.
export async function localQuery(b: MarkdownBrowser, question: string, history: Turn[]) {
  const q = question.replace(/\s/g, '')
  if (/新增|编辑|删除|修改|创建|保存/.test(q)) return '本地查询不支持写入。请连接 DeepSeek 后再试。'
  const customer = /#(\d+)|客户(?:编号|ID)?(\d+)/i.exec(q)
  const related = ['商机', '联系人', '跟进', '任务'].find((w) => q.includes(w))
  const id =
    customer?.[1] || customer?.[2] || (related ? history.at(-1)?.reply.match(/^客户 #(\d+)/)?.[1] : undefined)
  const rows = () =>
    b.markdown
      .split('\n')
      .filter((l) => /^\d+ |^\S+ \d+ ¥/.test(l))
      .map((l) => l.split(' [')[0])
      .join('\n') || '没有匹配记录。'
  const check = async (p: Promise<Receipt>) => {
    const r = await p
    if (!r.ok) throw Error(r.message)
  }
  await b.read()
  if (b.page.review || b.markdown.includes(':::form')) return '请先在业务页面完成或取消当前操作。'
  await b.open('/')
  if (id || q.includes('客户')) {
    await b.open('/customers')
    const city = q.match(/上海|杭州|北京|深圳|成都|苏州|南京|广州/)?.[0]
    await check(
      b.submit({
        query: id ? '#' + id : city || '',
        level: q.match(/[ABC]级/i)?.[0].toUpperCase() || '全部',
      }),
    )
    if (id && related && b.markdown.includes('\n' + id + ' '))
      await check(b.click(ref(b, related, Number(id))))
    return (id ? '客户 #' + id + ' ' + (related || '资料') : '客户列表') + '（当前页）\n' + rows()
  }
  if (/待办|任务/.test(q)) {
    await b.open('/tasks')
    await check(b.submit({ status: '待完成', query: q.includes('今天') ? day() : '' }))
    return '待办（当前页）\n' + rows()
  }
  if (/赢单|报表|销售/.test(q)) {
    await b.open('/reports')
    return '负责人 · 商机数 · 在谈金额 · 赢单金额 · 赢单率\n' + rows()
  }
  return '本地查询支持客户编号、商机、联系人、待办和销售报表。例如“查客户 #101”，再问“它有哪些商机？”。自由对话需要连接 DeepSeek。'
}
