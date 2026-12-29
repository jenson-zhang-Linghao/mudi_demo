export const owners = ['林知远', '周明月', '陈嘉宁', '张一帆', '徐子墨']
export const stages = ['需求确认', '方案报价', '商务谈判', '赢单', '输单']
export const levels = ['A级', 'B级', 'C级']
export const industries = ['信息技术', '智能制造', '金融服务', '医疗健康', '零售消费', '新能源', '其他']
export function day(delta = 0) {
  const d = new Date()
  d.setDate(d.getDate() + delta)
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0'),
  ].join('-')
}
export type Values = Record<string, string>
export type Row = { id: number; data: Values }
export type Kind =
  | 'leads'
  | 'customers'
  | 'contacts'
  | 'deals'
  | 'notes'
  | 'tasks'
  | 'contracts'
  | 'payments'
  | 'reports'
export type Field = {
  key: string
  label: string
  options?: string[]
  type?: 'date' | 'money' | 'text'
  optional?: boolean
  initial?: string
}
export type Module = { title: string; noun: string; fields: Field[]; status: string; description: string }
const name = (label: string): Field => ({ key: 'name', label })
const owner = { key: 'owner', label: '负责人', options: owners }
const industry = { key: 'industry', label: '行业', options: industries }
const city = { key: 'city', label: '城市', optional: true }
const phone = { key: 'phone', label: '电话', optional: true }
const customer = { key: 'customer', label: '客户编号' }
const amount = { key: 'amount', label: '金额（元）', type: 'money' } as const
const date = (label: string): Field => ({ key: 'date', type: 'date', label })
const status = (label: string, options: string[]) => ({ key: 'status', label, options })
export const modules: Record<Kind, Module> = {
  leads: {
    title: '销售线索',
    noun: '线索',
    description: '分配、跟进并转为企业客户',
    status: 'status',
    fields: [
      name('企业名称'),
      { key: 'person', label: '联系人' },
      phone,
      owner,
      status('状态', ['待跟进', '跟进中', '无意向']),
      city,
    ],
  },
  customers: {
    title: '客户管理',
    noun: '客户',
    description: '查询、编辑企业，按编号查看关联业务',
    status: 'level',
    fields: [name('客户名称'), industry, city, { key: 'level', label: '等级', options: levels }, owner],
  },
  contacts: {
    title: '联系人',
    noun: '联系人',
    description: '维护客户联系人和主要联系人',
    status: 'status',
    fields: [
      name('姓名'),
      customer,
      { key: 'role', label: '职位', optional: true },
      phone,
      status('角色', ['普通', '主要']),
    ],
  },
  deals: {
    title: '销售商机',
    noun: '商机',
    description: '录入预计成交额、阶段与预计成交日期',
    status: 'status',
    fields: [name('商机名称'), customer, amount, status('阶段', stages), date('预计成交日'), owner],
  },
  notes: {
    title: '跟进记录',
    noun: '跟进',
    description: '填写下次跟进日可自动创建待办',
    status: 'status',
    fields: [
      name('跟进内容'),
      customer,
      status('方式', ['电话', '拜访', '微信', '邮件']),
      date('跟进日期'),
      { key: 'next', label: '下次跟进日', type: 'date', optional: true },
      owner,
    ],
  },
  tasks: {
    title: '待办任务',
    noun: '任务',
    description: '查看、完成或恢复客户待办',
    status: 'status',
    fields: [name('任务内容'), customer, date('截止日期'), status('状态', ['待完成', '已完成']), owner],
  },
  contracts: {
    title: '合同管理',
    noun: '合同',
    description: '从赢单商机创建合同，上传附件、登记回款',
    status: 'status',
    fields: [
      name('合同名称'),
      { key: 'deal', label: '赢单商机编号' },
      amount,
      status('状态', ['待签署', '已签署', '已结束']),
      date('合同日期'),
    ],
  },
  payments: {
    title: '回款管理',
    noun: '回款',
    description: '按合同编号登记回款，金额不能超过未收余额',
    status: 'status',
    fields: [
      name('回款摘要'),
      { key: 'contract', label: '合同编号' },
      amount,
      status('方式', ['转账', '现金', '其他']),
      date('回款日期'),
    ],
  },
  reports: {
    title: '销售报表',
    noun: '报表',
    description: '按销售负责人或阶段统计商机、导出 CSV',
    status: 'group',
    fields: [],
  },
}
export const kinds = Object.keys(modules) as Kind[]
export const money = (n: number) => '¥' + n.toLocaleString('zh-CN', { maximumFractionDigits: 2 })
export const cents = (s: string) => Math.round(Number(s) * 100)
export const openDeals = (r: Row) => stages.slice(0, 3).includes(r.data.status)
