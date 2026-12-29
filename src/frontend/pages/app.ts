import { defineApp, definePage, defineRoutes, type Route, type Control, type Change } from '@linghao-ai/mdui'
import { modules, kinds, day, money, type Values, type Kind } from '../../shared/schema'
import type { BusinessApi } from '@linghao-ai/mdui-server/module'
import { pageSize, attachmentLimit, type Dashboard, type RecordRow, type Group } from '../../shared/api'
import { Remote, type State, type Dialog } from './remote'
import template from './records.mdl.mdx'

const initialState = (): State => ({ rev: 0, query: '', filter: '全部', page: 1, customer: '' })
const routes = { '/': { title: '工作台' } } as Record<'/' | `/${Kind}`, Route>
for (const k of kinds)
  routes[`/${k}`] = { title: modules[k].title, description: modules[k].description, template }
const manifest = defineRoutes(routes)
function csv(rows: string[][], title: string) {
  const escape = (v: string) => '"' + (/^[=+@\-\t\r]/.test(v) ? "'" : '') + v.replaceAll('"', '""') + '"'
  return new File(['\uFEFF' + rows.map((row) => row.map(escape).join(',')).join('\r\n')], title + '.csv', {
    type: 'text/csv',
  })
}
function pageFor(remote: Remote, kind: Kind) {
  const mod = modules[kind]
  const home = () => ({ ...initialState(), rev: remote.rev })
  const close = (s: State) => ({
    state: { ...s, dialog: undefined, rev: remote.rev },
    message: '已返回' + mod.title,
  })
  return definePage<State>({
    path: '/' + kind,
    title: mod.title,
    initialState,
    onOpen: close,
    onBack: close,
    render(s, { Input, Field, Select, Button, Table, Dialog, Action }) {
      const change = (patch: Partial<State>, message = '已更新筛选'): Change<State> => ({
        state: { ...s, ...patch },
        message,
      })
      const go = (target: Kind, params: Values = {}) => ({
        state: s,
        navigate: { path: '/' + target, params },
        message: '已打开' + modules[target].title,
      })
      // Keep numbered row actions bound to the database revision originally rendered.
      const check = () => {
        if (s.rev !== remote.rev) throw Error('数据已变化，请重新打开列表')
      }
      function show(mode: Dialog['mode'], id: number, data: Values) {
        check()
        return change({ dialog: { mode, id, data } }, '已打开' + mod.noun + '操作')
      }
      const dialog = s.dialog
      if (dialog) {
        const { mode, id, data } = dialog
        const cancel = () => close(s)
        if (mode === 'detail') {
          const text = mod.fields.map((f) => f.label + ' · ' + (data[f.key] || '—'))
          for (const item of dialog.related ?? [])
            text.push(item.kind + ' ' + item.count + ' 条' + (item.latest ? ' · ' + item.latest : ''))
          return Dialog({
            kind: 'detail',
            target: id,
            title: data.name,
            description: text.join(' ｜ '),
            fields: [],
            submit: Button('编辑', () => show('edit', id, data)),
            cancel: Button('返回', cancel),
          })
        }
        if (mode !== 'edit') {
          const convert = mode === 'convert'
          const label = convert ? '转为客户' : '删除'
          return Dialog({
            kind: 'confirm',
            target: id,
            title: convert ? '线索转为客户' : label + mod.noun,
            fields: [],
            description:
              '#' +
              id +
              ' ' +
              data.name +
              (convert ? '，将同步创建客户和主要联系人。' : '，删除后不可恢复。'),
            submit: Button(
              '确认' + label,
              async () => {
                const { id: target, rev } = await remote.write(kind, {
                  rev: s.rev,
                  id,
                  operation: convert ? 'convert' : 'delete',
                })
                if (convert) return go('customers', { query: '#' + target })
                return change({ rev, dialog: undefined }, '已删除 #' + id)
              },
              { id: kind + '.' + mode, danger: !convert },
            ),
            cancel: Button('取消', cancel),
          })
        }
        const fields = mod.fields.map((f) => {
          const key = f.key,
            value = data[key] ?? ''
          const edit = (v: string) =>
            change({ dialog: { ...dialog, data: { ...data, [key]: v } } }, '已填写' + f.label)
          if (f.options) return Select(f.label, value, f.options, edit, { name: key })
          if (f.type === 'date')
            return Field({
              name: key,
              label: f.label,
              type: 'date',
              required: !f.optional,
              value,
              onChange: edit,
            })
          return Input(f.label, value, edit, { name: key, required: !f.optional })
        })
        if (kind === 'contracts')
          fields.push(
            Field({
              type: 'file',
              label: '合同附件',
              name: 'attachment',
              maxBytes: attachmentLimit,
              accept: '.pdf,.txt,.png,.jpg',
            }),
          )
        return Dialog({
          kind: 'form',
          target: id,
          title: (id ? '编辑' : '新增') + mod.noun,
          description:
            (id ? '编号 #' + id + ' · ' : '') + (data.file ? '现有附件 ' + data.file : mod.description),
          fields,
          submit: Action({
            name: kind + '.save',
            label: '保存',
            submit: true,
            async onExecute(files) {
              const f = files.get('attachment')
              const file = f
                ? { name: f.name, base64: Buffer.from(await f.arrayBuffer()).toString('base64') }
                : undefined
              const { id: saved, rev } = await remote.write(kind, {
                operation: 'save',
                id,
                rev: s.rev,
                values: data,
                file,
              })
              return {
                state: { ...home(), rev, customer: s.customer === data.customer ? s.customer : '' },
                message: '已保存' + mod.noun + ' #' + saved + ' ' + data.name,
              }
            },
          }),
          cancel: Button('取消', cancel),
        })
      }
      const exportData = (rows: string[][]) => ({
        state: s,
        message: '已导出',
        download: csv(rows, mod.title),
      })
      if (kind === 'reports') {
        const { groups, total } = s.report!
        const byStage = s.filter === '按阶段'
        const cols = ['分组', '商机数', '在谈金额', '赢单金额', '赢单率']
        const cells = (g: Group) => [
          g.label,
          String(g.count),
          money(g.open),
          money(g.won),
          ((g.wins / Math.max(1, g.count)) * 100).toFixed(1) + '%',
        ]
        return Table({
          title: '商机分析',
          data: groups,
          page: 1,
          pageSize: 10,
          onPage: () => close(s),
          summary: [
            { label: '商机总数', value: String(total.count) },
            { label: '在谈金额', value: money(total.open) },
            { label: '赢单金额', value: money(total.won) },
          ],
          toolbar: [
            Select(
              '分组',
              byStage ? '按阶段' : '按负责人',
              ['按负责人', '按阶段'],
              (filter) => change({ filter }),
              { name: 'group' },
            ),
            Button('导出 CSV', () => exportData([cols, ...groups.map(cells)])),
          ],
          columns: cols.map((label, i) => ({ label, cell: (g: (typeof groups)[number]) => cells(g)[i] })),
          actions: (g) => [
            Button('查看商机', () => go('deals', byStage ? { filter: g.label } : { query: g.label })),
          ],
        })
      }
      const list = s.list!
      // MDUI Table slices a local array. Give it the total length and populate just the current slice.
      const rows = new Array<RecordRow>(list.total)
      list.rows.forEach((row, i) => (rows[(list.page - 1) * pageSize + i] = row))
      const cols = mod.fields.map((f) => ({
        label: f.label,
        cell: ({ data: d, company }: RecordRow) => {
          const v = d[f.key]
          if (f.key === 'customer') return (company ?? '') + ' #' + v
          if (f.key === 'amount') return money(Number(v))
          if (f.key === 'date' && kind === 'tasks' && v < day() && d.status === '待完成') return v + ' · 逾期'
          return v || '—'
        },
      }))
      if (kind === 'contracts')
        cols.push({ label: '未收余额', cell: (r) => money(+r.data.amount - (r.paid ?? 0) / 100) })
      if (kind === 'customers') cols.push({ label: '最近跟进', cell: (r) => r.lastNote ?? '未跟进' })
      const status = mod.fields.find((f) => f.key === mod.status)!
      const toolbar: Control[] = [
        Input('搜索名称、编号或关键词', s.query, (query) => change({ query, page: 1, rev: remote.rev }), {
          name: 'query',
        }),
        Select(
          status.label,
          s.filter,
          ['全部', ...(status.options ?? []), ...(kind === 'leads' ? ['已转化'] : [])],
          (filter) => change({ filter, page: 1, rev: remote.rev }),
          { name: mod.status },
        ),
        Button(
          '新增' + mod.noun,
          () => {
            const d: Values = {}
            for (const f of mod.fields)
              d[f.key] = f.options?.[0] ?? (f.key === 'date' ? day() : f.key === 'customer' ? s.customer : '')
            return show('edit', 0, d)
          },
          { id: kind + '.create' },
        ),
        Button(
          '导出 CSV',
          async () =>
            exportData([
              ['ID', ...cols.map((c) => c.label)],
              ...(await remote.exportRows(kind, s)).map((r) => [String(r.id), ...cols.map((c) => c.cell(r))]),
            ]),
          { id: kind + '.export' },
        ),
      ]
      if (s.customer) toolbar.push(Button('清除客户筛选', () => change({ customer: '', page: 1 })))
      return Table({
        title: mod.title + (s.customer ? ' · ' + list.company : ''),
        toolbar,
        data: rows,
        page: s.page,
        pageSize,
        batchHint: '用 #编号 精确检索。跨页请先核对客户编号。' + mod.description,
        columns: cols.map((c, i) =>
          i
            ? c
            : {
                label: c.label,
                heading: 'ID  ' + c.label,
                cell: (r: RecordRow) => ({ kind: 'profile', id: r.id, name: r.data.name }),
              },
        ),
        onPage: (page) => change({ page, rev: remote.rev }, '已翻页'),
        actions: ({ id, data }) => {
          const actions: Control[] = []
          const add = (label: string, key: string, fn: () => Change<State> | Promise<Change<State>>) =>
            actions.push(
              Button(
                label,
                () => {
                  check()
                  return fn()
                },
                { id: kind + '.' + key },
              ),
            )
          if (kind === 'customers') {
            add('详情', 'detail', () => show('detail', id, data))
            for (const k of ['contacts', 'deals', 'notes', 'tasks'] as Kind[])
              add(modules[k].noun, k, () => go(k, { customer: String(id) }))
          }
          if (kind === 'leads') {
            if (data.status === '已转化') {
              add('查看客户', 'view', () => go('customers', { query: '#' + data.customer }))
              return actions
            }
            add('转为客户', 'convert', () => show('convert', id, data))
          }
          if (kind === 'tasks') {
            const done = data.status === '已完成'
            add(done ? '恢复' : '完成', 'toggle', async () => {
              const { rev } = await remote.write(kind, { operation: 'toggle', id, rev: s.rev })
              return change({ rev }, done ? '已恢复任务' : '已完成任务')
            })
          }
          if (kind === 'deals' && data.status === '赢单')
            add('签约', 'contract', () =>
              go('contracts', {
                deal: String(id),
                name: data.name.slice(0, 38) + '合同',
                amount: data.amount,
              }),
            )
          if (kind === 'contracts') {
            if (data.status !== '待签署')
              add('登记回款', 'pay', () =>
                go('payments', { contract: String(id), name: data.name.slice(0, 38) + '回款' }),
              )
            if (data.file)
              add('附件', 'download', async () => ({
                state: s,
                message: '下载附件',
                download: await remote.download(id, s.rev),
              }))
          }
          add('编辑', 'edit', () => show('edit', id, data))
          add('删除', 'delete', () => show('delete', id, data))
          return actions
        },
      })
    },
  }).describe
}

export function createCRM(api: BusinessApi, dashboard: Dashboard) {
  const remote = new Remote(api, dashboard)
  const pages = Object.fromEntries(kinds.map((k) => ['/' + k, pageFor(remote, k)])) as Record<
    `/${Kind}`,
    ReturnType<typeof pageFor>
  >
  const app = defineApp({
    manifest,
    pages,
    initialState,
    capture: ({ query, filter, page, customer }) => ({ query, filter, page, customer }),
    enter: (_, to, restore) => {
      const p = to.params as Values | undefined
      const state: State = { ...initialState(), ...restore, rev: remote.rev }
      if (p) {
        state.query = p.query ?? ''
        state.filter = p.filter ?? '全部'
        state.customer = p.customer ?? ''
        if (p.deal || p.contract)
          state.dialog = {
            id: 0,
            mode: 'edit',
            data: { ...p, date: day(), status: p.deal ? '待签署' : '转账' },
          }
      }
      return state
    },
    decorate(page) {
      if (page.kind === 'menu') {
        const dash = remote.dashboard.overview
        Object.assign(page, { dash })
        page.batchHint = [
          ...dash.metrics.map((m) => m.label + ' ' + m.value + ' ' + m.note),
          ...dash.funnel.map((g) => g.label + ' ' + g.count + ' 笔 ' + money(g.amount)),
        ].join(' ｜ ')
      }
    },
  })

  // MDUI describes pages synchronously. Await remote data between an action and its next render.
  return {
    ...app,
    describe(state: ReturnType<typeof app.initial>) {
      const view = app.describe(state)
      return {
        ...view,
        async apply(command: Parameters<typeof view.apply>[0]) {
          const before = remote.rev
          const result = await view.apply(command)
          if (result.state === state || 'download' in result) return result
          const { path, data } = result.state
          try {
            const loaded = await remote.load(path, data)
            return { ...result, state: { ...result.state, data: loaded } }
          } catch (error) {
            if (before !== remote.rev) throw Error('业务已提交，刷新失败，请重新打开列表核对结果')
            throw error
          }
        },
      }
    },
  }
}
