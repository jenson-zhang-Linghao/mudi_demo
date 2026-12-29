import { stack } from '../scripts/test-module'
import { basePath } from '../src/base-path'
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { createAssistantMessageEventStream, type AssistantMessage } from '@earendil-works/pi-ai'
import { MarkdownBrowser, type Receipt } from '@linghao-ai/markdown-browser'
import { offline, ref } from '../src/agent/offline'
import { examples } from '../src/agent/examples'
import { pi } from '../src/agent/pi'
import { kinds, day } from '../src/shared/schema'

async function setup(t: TestContext) {
  const { url, db, backend, renderer, close } = await stack()
  t.after(close)
  const login = await fetch(url + '/auth/setup', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username: 'crm-test', password: crypto.randomUUID() }),
  })
  const headers = { authorization: 'Bearer ' + (await login.json()).token }
  let view = ''
  const b = new MarkdownBrowser({ basePath, url, headers, onView: (v) => (view = v) })
  const click = (label: string, id?: number) => success(b.click(ref(b, label, id)))
  const save = (fields: Record<string, string | File>) => success(b.submit(ref(b, '保存'), fields))
  const html = async () =>
    (
      await fetch(url + basePath + '/view-events', {
        method: 'POST',
        headers: { ...headers, 'content-type': 'application/json' },
        body: JSON.stringify({ view }),
      })
    ).json() as Promise<{ html: string; version: number }>
  return { db, url, backend, renderer, headers, b, click, save, html, view: () => view }
}
async function success(p: Promise<Receipt>) {
  const r = await p
  assert(r.ok, r.message + '\n' + r.page.markdown.slice(0, 200))
  return r
}

test('所有路由都能通过 HTTP 读取 HTML 和 MDL，版本一致', async (t) => {
  const { b, html } = await setup(t)
  for (const k of kinds) {
    await b.open('/' + k)
    const h = await html()
    assert.equal(h.version, b.page.version)
    assert.match(h.html, /<table/)
    assert.match(b.markdown, /导出 CSV/)
  }
})
test('五条离线任务从页面获取编号，写入后新会话可见', async (t) => {
  const { db, b, url, headers } = await setup(t)
  for (const [i, task] of examples.entries()) {
    const result = await offline(b, task)
    assert.match(result, [/华远科技/, /数字化平台/, /回访任务/, /500,000/, /林知远/][i])
  }
  assert.equal(db.rows('customers').length, 101)
  assert.equal(db.rows('contacts').length, 201)
  assert.equal(db.rows('tasks')[0].data.date, day(3))
  const other = new MarkdownBrowser({ basePath, url, headers })
  assert.match(await other.open('/deals'), /远航科技软件采购/)
})
test('草稿取消、无效字段、分页、跨页返回', async (t) => {
  const { b, click, db } = await setup(t)
  await b.open('/customers')
  await click('下一页')
  const id = Number(/^(\d+) /m.exec(b.markdown)![1])
  await click('编辑', id)
  b.fill('name', '草稿修改')
  b.reset()
  assert.doesNotMatch(b.markdown, /草稿修改/)
  const failed = await b.submit(ref(b, '保存'), { name: '   ' })
  assert(!failed.ok)
  await click('取消')
  await click('商机', id)
  await success(b.back())
  assert.match(b.markdown, /第 2\//)
  assert.equal(db.rev, 1)
})
test('线索转化创建主要联系人，确认页取消不会写入', async (t) => {
  const { b, click, db } = await setup(t)
  await b.open('/leads')
  const id = db.rows('leads')[0].id
  await click('转为客户', id)
  assert(b.page.review)
  await click('取消')
  assert.equal(db.rev, 1)
  await click('转为客户', id)
  await click('确认转为客户')
  assert.equal(b.page.path, '/customers')
  assert.equal(db.rows('contacts')[0].data.customer, String(db.rows('customers')[0].id))
  assert.equal(db.rows('contacts')[0].data.status, '主要')
})
test('赢单、上传合同、附件下载、回款限额和 CSV', async (t) => {
  const { db, b, click, save } = await setup(t)
  await b.open('/deals')
  await click('新增商机')
  await save({ name: '联调项目', amount: '2300.99', customer: '101', status: '赢单' })
  const deal = db.rows('deals')[0]
  await click('签约', deal.id)
  await save({ status: '已签署', attachment: new File(['CRM demo'], 'contract.txt', { type: 'text/plain' }) })
  const contract = db.rows('contracts')[0]
  const file = await click('附件', contract.id)
  assert.equal(await b.getFile(file.download!.ref)?.text(), 'CRM demo')
  await click('登记回款', contract.id)
  const failed = await b.submit(ref(b, '保存'), { amount: '2301' })
  assert(!failed.ok)
  assert.match(failed.message, /超过/)
  await save({ amount: '2300.99' })
  assert.equal(db.paid(String(contract.id)), 230099)
  const result = await click('导出 CSV')
  assert.match(await b.getFile(result.download!.ref)!.text(), /联调项目/)
})
test('旧会话拒绝覆盖其他用户写入的客户，禁止过期版本', async (t) => {
  const { b, db, url, headers, view, click } = await setup(t)
  await b.open('/customers')
  await click('编辑', 200)
  const r = await fetch(url + basePath + '/action', {
    method: 'POST',
    headers: { ...headers, 'content-type': 'application/json' },
    body: JSON.stringify({ view: view(), version: 0, command: 'back()' }),
  })
  assert.equal(r.status, 409)
  const other = new MarkdownBrowser({ basePath, url, headers })
  await other.open('/customers')
  await success(other.click(ref(other, '编辑', 200)))
  await success(other.submit(ref(other, '保存'), { name: '更新名称' }))
  assert(!(await b.submit(ref(b, '保存'), { name: '覆盖名称' })).ok)
  assert.equal(db.get('customers', 200).name, '更新名称')
})
test('Pi Agent 使用模拟模型流执行实际工具和 HTTP 请求', async (t) => {
  const { b } = await setup(t)
  let i = 0
  const result = await pi(
    b,
    '查看华远科技',
    () => {},
    new AbortController().signal,
    'test-only',
    async (model) => {
      const step = i++
      const msg: AssistantMessage = {
        role: 'assistant',
        provider: model.provider,
        model: model.id,
        api: model.api,
        timestamp: Date.now(),
        stopReason: step < 2 ? 'toolUse' : 'stop',
        content:
          step < 2
            ? [
                {
                  type: 'toolCall',
                  id: 'id' + step,
                  name: 'submit',
                  arguments: step === 0 ? { action: ref(b, '客户管理') } : { fields: { query: '#101' } },
                },
              ]
            : [{ type: 'text', text: '已查到华远科技' }],
        usage: {
          input: 1,
          output: 1,
          totalTokens: 2,
          cacheRead: 0,
          cacheWrite: 0,
          cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
        },
      }
      const stream = createAssistantMessageEventStream()
      stream.push({ type: 'start', partial: msg })
      stream.push({ type: 'done', reason: step < 2 ? 'toolUse' : 'stop', message: msg })
      return stream
    },
  )
  assert.equal(i, 3)
  assert.match(result, /华远科技/)
  assert.match(b.markdown, /101 华远科技/)
})

test('同名客户用行 ID 精确定位，关联数据阻止删除，待办可恢复', async (t) => {
  const { b, db, click, save } = await setup(t)
  await b.open('/customers')
  await click('新增客户')
  await save({ name: '华远科技', city: '杭州' })
  const newId = db.rows('customers')[0].id
  await success(b.submit({ query: '华远科技' }))
  await click('编辑', newId)
  await save({ city: '广州' })
  assert.equal(db.get('customers', newId).city, '广州')
  assert.equal(db.get('customers', 101).city, '上海')
  await success(b.submit({ query: '#101' }))
  await click('删除', 101)
  const failed = await b.click(ref(b, '确认删除'))
  assert(!failed.ok)
  assert.match(failed.message, /关联记录/)
  await click('取消')
  await b.open('/tasks')
  const task = db.rows('tasks').find((r) => r.data.status === '待完成')!
  await click('完成', task.id)
  assert.equal(db.get('tasks', task.id).status, '已完成')
  await click('恢复', task.id)
  assert.equal(db.get('tasks', task.id).status, '待完成')
})

test('从新线索开始直至全额回款，按编号验证业务关系', async (t) => {
  const { b, db, click, save } = await setup(t)
  await b.open('/leads')
  await click('新增线索')
  await save({ name: '云端联调', person: '王经理' })
  await click('转为客户', db.rows('leads')[0].id)
  await click('确认转为客户')
  const customer = db.rows('customers')[0].id
  await click('商机', customer)
  await click('新增商机')
  await save({ name: '新签采购', amount: '15000' })
  const deal = db.rows('deals')[0].id
  assert.equal(db.get('deals', deal).customer, String(customer))
  await click('编辑', deal)
  await save({ status: '赢单' })
  await click('签约', deal)
  await save({ status: '已签署' })
  const contract = db.rows('contracts')[0].id
  await click('登记回款', contract)
  await save({ amount: '15000' })
  assert.equal(db.rows('payments')[0].data.customer, String(customer))
  assert.equal(db.paid(String(contract)), 1500000)
})

test('本地只读查询按上一轮客户编号追问关联商机', async (t) => {
  const { b, db } = await setup(t)
  const { localQuery } = await import('../src/agent/local')
  const question = '请查客户 #101'
  const reply = await localQuery(b, question, [])
  assert.match(reply, /华远科技/)
  assert.match(await localQuery(b, '它有哪些商机？', [{ question, reply }]), /数字化平台/)
  assert.equal(db.rev, 1)
})

test('业务 API 只返回一页，直接访问要鉴权，网关隔离内部路径并拒绝跨站', async (t) => {
  const { url, backend, renderer, headers } = await setup(t)
  const path = '/api/records/customers?page=2'
  assert.equal((await fetch(backend + path)).status, 401)
  const list = await (await fetch(backend + path, { headers })).json()
  assert.equal(list.total, 100)
  assert.equal(list.rows.length, 8)
  assert.equal(list.rows[0].id, 192)
  assert.equal((await fetch(url + path, { headers })).status, 404)
  assert.equal((await fetch(renderer + path, { headers })).status, 404)
  assert.equal(
    (await fetch(url + basePath + '/page', { headers: { ...headers, origin: 'https://example.invalid' } }))
      .status,
    403,
  )
  const stale = await fetch(backend + '/api/records/customers', {
    method: 'POST',
    headers: { ...headers, 'content-type': 'application/json' },
    body: JSON.stringify({ operation: 'delete', id: 101, rev: 0 }),
  })
  assert.equal(stale.status, 409)
})

test('前端自定义 TSX 模板和统计随 MDX 模块加载，跨页导出不漏数据', async (t) => {
  const { url, headers, b, click, html, view } = await setup(t)
  await b.open('/customers')
  await b.open('/')
  assert.match((await html()).html, /class="dashboard"/)
  const snapshot = await (
    await fetch(url + basePath + '/events', {
      method: 'POST',
      headers: { ...headers, 'content-type': 'application/json' },
      body: JSON.stringify({ view: view() }),
    })
  ).json()
  assert(snapshot.tokens.html > 0 && snapshot.tokens.markdown > 0)
  await b.open('/notes')
  await click('下一页')
  const file = await click('导出 CSV')
  const text = await b.getFile(file.download!.ref)!.text()
  assert.equal(text.split('\r\n').length, 301)
  await b.open('/customers')
  await success(b.submit({ query: '#101' }))
  await click('详情', 101)
  assert.match(b.markdown, /商机 8 条/)
})

test('2 MiB 合同附件经渲染服务完整往返，不写进页面上下文', async (t) => {
  const { b, click, save, db, view } = await setup(t)
  const id = db.rows('contracts')[0].id
  await b.open('/contracts')
  await click('编辑', id)
  const bytes = new Uint8Array(2 * 1024 * 1024).fill(37)
  await save({ attachment: new File([bytes], 'limit.txt', { type: 'text/plain' }) })
  assert(view().length < 16000)
  const result = await click('附件', id)
  assert.deepEqual(new Uint8Array(await b.getFile(result.download!.ref)!.arrayBuffer()), bytes)
})
