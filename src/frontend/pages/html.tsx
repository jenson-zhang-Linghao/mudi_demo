import React from 'react'
import {
  createHuman,
  createHtmlRenderer,
  type MenuTemplateProps,
  type ListTemplateProps,
  type DialogTemplateProps,
} from '@linghao-ai/mdui/ssr'
import {
  ArrowUpRight,
  ChevronRight,
  ChevronLeft,
  Search,
  Download,
  Plus,
  UsersRound,
  BriefcaseBusiness,
  Wallet,
  CalendarCheck2,
  CalendarDays,
  PhoneCall,
  Presentation,
  Send,
  ClipboardCheck,
  FileSignature,
  Trash2,
  X,
} from 'lucide-react'
import { day, kinds, money } from '../../shared/schema'
import type { Overview } from '../../shared/api'

const colors = ['#4268f7', '#50b8fc', '#8c76f8', '#21c2a0']
function Trend({ months }: { months: Overview['months'] }) {
  const limit = Math.max(4, Math.ceil(Math.max(...months.flatMap((m) => [m.paid, m.sales])) / 400000) * 40)
  const x = (i: number) => 44 + i * 97
  const y = (n: number) => 174 - (n / 10000 / limit) * 156
  return (
    <div className="trend">
      <svg viewBox="0 0 554 210" role="img" aria-label="近六个月签约及回款金额，单位万元">
        <defs>
          <linearGradient id="area" x1="0" y1="0" x2="0" y2="1">
            <stop stopColor={colors[0]} stopOpacity=".19" />
            <stop offset="1" stopColor={colors[0]} stopOpacity=".01" />
          </linearGradient>
        </defs>
        {[0, 1, 2, 3, 4].map((i) => (
          <g key={i}>
            <text x="30" textAnchor="end" y={178 - i * 39}>
              {(i * limit) / 4}
            </text>
            <path d={'M44 ' + (174 - i * 39) + ' h485'} stroke="#e6ebf3" strokeDasharray="4 4" />
          </g>
        ))}
        {months.map((m, i) => (
          <text key={i} x={x(i)} textAnchor="middle" y={201}>
            {m.label}
          </text>
        ))}
        {(['sales', 'paid'] as const).map((k, j) => {
          const color = j ? colors[3] : colors[0]
          const d = months
            .map((m, i) =>
              i
                ? 'C' +
                  (x(i) - 48) +
                  ' ' +
                  y(months[i - 1][k]) +
                  ' ' +
                  (x(i) - 48) +
                  ' ' +
                  y(m[k]) +
                  ' ' +
                  x(i) +
                  ' ' +
                  y(m[k])
                : 'M44 ' + y(m[k]),
            )
            .join(' ')
          return (
            <g key={k}>
              {!j && <path d={d + ' V174 H44 Z'} fill="url(#area)" />}
              <path d={d} fill="none" stroke={color} strokeWidth="2.8" />
              {months.map((m, i) => (
                <circle key={i} cx={x(i)} cy={y(m[k])} r="4" fill="white" strokeWidth="2.4" stroke={color}>
                  <title>{m.label + ' ' + (j ? '回款' : '签约') + money(m[k])}</title>
                </circle>
              ))}
            </g>
          )
        })}
      </svg>
    </div>
  )
}
function Distribution({ funnel }: { funnel: Overview['funnel'] }) {
  const sum = funnel.reduce((a, g) => a + g.count, 0)
  let offset = 0
  return (
    <div className="distribution">
      <div className="ring">
        <svg viewBox="0 0 120 120">
          {funnel.map(({ count, label }, i) => {
            const n = (count / (sum || 1)) * 100
            const start = offset
            offset += n
            return (
              <circle
                key={label}
                cx="60"
                cy="60"
                r="48"
                fill="none"
                stroke={colors[i]}
                strokeWidth="17"
                pathLength="100"
                strokeDasharray={Math.max(0, n - 0.65) + ' 100'}
                strokeDashoffset={-start}
                transform="rotate(-90 60 60)"
              />
            )
          })}
        </svg>
        <div>
          <strong>{sum}</strong>
          <small>商机总数</small>
        </div>
      </div>
      <div className="legend">
        {funnel.map((g, i) => (
          <div key={g.label} title={money(g.amount)}>
            <i style={{ background: colors[i] }} />
            {g.label}
            <b>{g.count}</b>
            <span>{Math.round((g.count / (sum || 1)) * 100)}%</span>
          </div>
        ))}
      </div>
    </div>
  )
}
function Dashboard({ page, button }: MenuTemplateProps) {
  const data = (page as typeof page & { dash: Overview }).dash
  const link = (path: string) => button(page.navigation.find((c) => c.path === path)!)
  const more = (path: string) => (
    <button className="plain more" {...link(path)}>
      查看全部
      <ChevronRight size={14} />
    </button>
  )
  return (
    <div className="dashboard">
      <div className="kpis">
        {data.metrics.map((m, i) => {
          const Icon = [UsersRound, BriefcaseBusiness, Wallet, CalendarCheck2][i]
          return (
            <button className={'card kpi tone' + i} key={m.path} {...link(m.path)}>
              <span className="kpi-title">
                <i>
                  <Icon size={19} />
                </i>
                {m.label}
                <ArrowUpRight size={16} />
              </span>
              <strong>{m.value}</strong>
              <small>{m.note}</small>
            </button>
          )
        })}
      </div>
      <div className="panes">
        <section className="card">
          <div className="cap">
            <h3>销售趋势</h3>
            <span>近 6 个月 · 万元</span>
            <div className="keys">
              <i />
              签约额
              <i />
              回款额
            </div>
          </div>
          <Trend months={data.months} />
        </section>
        <section className="card">
          <div className="cap">
            <h3>商机阶段分布</h3>
            <span>不含输单</span>
          </div>
          <Distribution funnel={data.funnel} />
        </section>
        <section className="card">
          <div className="cap">
            <h3>近期商机</h3>
            {more('/deals')}
          </div>
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  <th>商机名称</th>
                  <th>预计金额</th>
                  <th>阶段</th>
                  <th>负责人</th>
                </tr>
              </thead>
              <tbody>
                {data.recent.map(({ id, data: d }) => (
                  <tr key={id}>
                    <td>{d.name}</td>
                    <td>{money(+d.amount)}</td>
                    <td>
                      <span className="tag" data-value={d.status}>
                        {d.status}
                      </span>
                    </td>
                    <td>{d.owner}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!data.recent.length && <p className="empty">暂无在谈商机</p>}
        </section>
        <section className="card">
          <div className="cap">
            <h3>待办日程</h3>
            {more('/tasks')}
          </div>
          {data.tasks.map(({ id, data: d, company }, i) => {
            const Icon = [ClipboardCheck, Send, Presentation, FileSignature, PhoneCall][i]
            return (
              <button key={id} className={'plain todo tone' + (i % 4)} {...link('/tasks')}>
                <i>
                  <Icon size={17} />
                </i>
                <span>
                  {d.name}
                  <small>{company}</small>
                </span>
                <time className={d.date <= day() ? 'today' : ''}>
                  <CalendarDays size={13} />
                  {d.date === day() ? '今天' : d.date.slice(5)}
                </time>
              </button>
            )
          })}
          {!data.tasks.length && <p className="empty">待办已全部完成</p>}
        </section>
      </div>
    </div>
  )
}

function List({ page, field, button }: ListTemplateProps) {
  return (
    <section className="card records" data-path={page.path}>
      {page.summary && (
        <div className="totals">
          {page.summary.map((s) => (
            <div key={s.label}>
              {s.label}
              <strong>{s.value}</strong>
            </div>
          ))}
        </div>
      )}
      <div className="filters">
        {page.toolbar.map((c) => {
          const props = button(c)
          if (c.name === 'query')
            return (
              <div className="search" key={c.ref}>
                <Search size={16} />
                {field(c)}
              </div>
            )
          if (c.type === 'select') return <div key={c.ref}>{field(c)}</div>
          const create = c.label.startsWith('新增')
          return (
            <button key={c.ref} {...props} className={create ? 'primary' : ''}>
              {create ? (
                <Plus size={16} />
              ) : c.label.startsWith('导出') ? (
                <Download size={15} />
              ) : (
                <X size={15} />
              )}
              {c.label}
            </button>
          )
        })}
      </div>
      <div className="scroll">
        <table>
          <thead>
            <tr>
              {page.columns.map((c) => (
                <th key={c.label}>{c.label}</th>
              ))}
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            {page.rows.map((row) => (
              <tr key={row.id}>
                {row.cells.map((cell, i) => (
                  <td key={i} data-label={page.columns[i].label}>
                    {typeof cell !== 'string' ? (
                      cell.kind === 'profile' && (
                        <div className="record-name">
                          <b>{cell.name}</b>
                          <small>#{cell.id}</small>
                        </div>
                      )
                    ) : ['状态', '阶段', '等级', '角色'].includes(page.columns[i].label) ? (
                      <span className="tag" data-value={cell}>
                        {cell}
                      </span>
                    ) : (
                      cell
                    )}
                  </td>
                ))}
                <td>
                  <div className="row-actions">
                    {row.actions.map((c) => (
                      <button
                        className="plain"
                        key={c.ref}
                        {...button(c)}
                        aria-label={c.label + ' #' + row.id}
                      >
                        {c.label === '删除' ? <Trash2 size={15} /> : c.label}
                      </button>
                    ))}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!page.total && <p className="empty">没有匹配的记录</p>}
      <div className="pagination">
        <span>
          {page.title} · 共 {page.total} 条
        </span>
        <button aria-label="上一页" {...(page.prev ? button(page.prev) : { disabled: true })}>
          <ChevronLeft size={15} />
        </button>
        <b>{page.current}</b> / {page.pages}
        <button aria-label="下一页" {...(page.next ? button(page.next) : { disabled: true })}>
          <ChevronRight size={15} />
        </button>
      </div>
    </section>
  )
}
function Editor({ page, field, button, hint }: DialogTemplateProps) {
  return (
    <section
      className="card editbox"
      role="dialog"
      data-submit={page.submit.ref}
      data-cancel={page.cancel.ref}
    >
      <h2>{page.title}</h2>
      {page.kind === 'detail' ? (
        <div className="detail">
          {page.description.split(' ｜ ').map((v, i) => (
            <p key={i}>{v}</p>
          ))}
        </div>
      ) : (
        <p>{page.description}</p>
      )}
      <div className="editfields">
        {page.fields.map((c) => (
          <label key={c.ref}>
            {c.label}
            {(c.required || c.field?.required) && <em> *</em>}
            {field(c)}
            {hint(c)}
          </label>
        ))}
      </div>
      <div className="actions">
        <button {...button(page.cancel)}>{page.cancel.label}</button>
        <button className={page.submit.danger ? 'danger' : 'primary'} {...button(page.submit)}>
          {page.submit.label}
        </button>
      </div>
    </section>
  )
}
const all = <T,>(component: T) => Object.fromEntries(kinds.map((k) => ['/' + k, component]))
export const html = createHtmlRenderer(
  createHuman({ menus: { '/': Dashboard }, lists: all(List), editors: all(Editor) }),
)
