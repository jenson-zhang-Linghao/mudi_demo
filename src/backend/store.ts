import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import {
  day,
  owners,
  levels,
  industries,
  stages,
  modules,
  cents,
  type Values,
  type Kind,
  type Row,
} from '../shared/schema'

export class BusinessError extends Error {}

export class Store {
  db: DatabaseSync
  constructor(file = 'data/crm.sqlite') {
    if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true })
    this.db = new DatabaseSync(file)
    this.db.exec(`PRAGMA busy_timeout=4000;
      CREATE TABLE IF NOT EXISTS records(id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT, body TEXT);
      CREATE INDEX IF NOT EXISTS by_kind ON records(kind,id);
      CREATE TABLE IF NOT EXISTS attachments(id INTEGER PRIMARY KEY, filename TEXT, bytes BLOB);
      CREATE TABLE IF NOT EXISTS meta(rev INTEGER);
    `)
    if (!this.db.prepare('SELECT rev FROM meta').get()) this.reset()
  }
  get rev() {
    return Number(this.db.prepare('SELECT rev FROM meta').get()?.rev ?? 0)
  }
  write(rev: number, fn: () => void) {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      if (this.rev !== rev) throw new BusinessError('业务数据已更新，请取消后重新打开页面')
      fn()
      this.db.exec('UPDATE meta SET rev=rev+1; COMMIT')
      return rev + 1
    } catch (e) {
      this.db.exec('ROLLBACK')
      throw e
    }
  }
  rows(kind: Kind): Row[] {
    return this.db
      .prepare('SELECT id,body FROM records WHERE kind=? ORDER BY id DESC')
      .all(kind)
      .map((r) => ({ id: Number(r.id), data: JSON.parse(String(r.body)) }))
  }
  get(kind: Kind, id: string | number) {
    const row = this.db.prepare('SELECT body FROM records WHERE kind=? AND id=?').get(kind, Number(id))
    if (!row || !/^[1-9]\d*$/.test(String(id)))
      throw new BusinessError('找不到' + modules[kind].noun + ' #' + id)
    return JSON.parse(String(row.body)) as Values
  }
  private insert(kind: Kind, data: Values) {
    return Number(
      this.db.prepare('INSERT INTO records(kind,body) VALUES (?,?)').run(kind, JSON.stringify(data))
        .lastInsertRowid,
    )
  }
  private update(kind: Kind, id: number, data: Values) {
    if (
      !this.db.prepare('UPDATE records SET body=? WHERE kind=? AND id=?').run(JSON.stringify(data), kind, id)
        .changes
    )
      throw new BusinessError('记录不存在')
  }
  paid(contract: string, except = 0) {
    return this.rows('payments').reduce(
      (n, r) => (r.id !== except && r.data.contract === contract ? n + cents(r.data.amount) : n),
      0,
    )
  }
  save(kind: Kind, id: number, values: Values, file?: { name: string; bytes: Uint8Array }) {
    const d: Values = {}
    const old = id ? this.get(kind, id) : undefined
    for (const f of modules[kind].fields) {
      const v = (values[f.key] ?? '').trim()
      if (!v && !f.optional) throw new BusinessError('请填写' + f.label)
      if (f.options && !f.options.includes(v)) throw new BusinessError(f.label + '选项无效')
      if (f.type === 'money' && (!/^\d{1,10}(\.\d{1,2})?$/.test(v) || Number(v) <= 0))
        throw new BusinessError('金额须为正数，最多两位小数')
      if (v.length > 40 || /[\x00-\x1f]/.test(v)) throw new BusinessError(f.label + '格式不正确')
      d[f.key] = v
    }
    if (d.customer) this.get('customers', d.customer)
    if (d.phone && !/^[+\d ()-]{6,24}$/.test(d.phone)) throw new BusinessError('电话号码格式不正确')
    if (
      kind === 'contacts' &&
      d.status === '主要' &&
      this.rows(kind).some((r) => r.id !== id && r.data.customer === d.customer && r.data.status === '主要')
    )
      throw new BusinessError('该客户已有主要联系人')
    if (kind === 'leads' && old?.status === '已转化') throw new BusinessError('线索已转化')
    if (
      kind === 'deals' &&
      id &&
      this.rows('contracts').some((r) => r.data.deal === String(id)) &&
      (d.status !== '赢单' || d.customer !== old?.customer)
    )
      throw new BusinessError('已有合同，不能修改客户或撤销赢单')
    if (kind === 'contracts') {
      const deal = this.get('deals', d.deal)
      if (deal.status !== '赢单') throw new BusinessError('仅赢单商机可签约')
      d.customer = deal.customer
      const paid = this.paid(String(id))
      if (paid && (d.deal !== old?.deal || d.status === '待签署' || paid > cents(d.amount)))
        throw new BusinessError('请核对已收回款及关联商机')
      if (file) d.file = file.name
      else if (old?.file) d.file = old.file
    }
    if (kind === 'payments') {
      const c = this.get('contracts', d.contract)
      if (c.status === '待签署') throw new BusinessError('合同尚未签署')
      if (this.paid(d.contract, id) + cents(d.amount) > cents(c.amount))
        throw new BusinessError('回款超过合同未收余额')
      d.customer = c.customer
    }
    if (kind === 'notes' && d.next && d.next < d.date) throw new BusinessError('下次跟进日不能早于跟进日期')
    if (id) this.update(kind, id, d)
    else id = this.insert(kind, d)
    if (file)
      this.db.prepare('INSERT OR REPLACE INTO attachments VALUES(?,?,?)').run(id, file.name, file.bytes)
    if (kind === 'notes') {
      const linked = this.rows('tasks').find((r) => r.data.note === String(id) && r.data.status === '待完成')
      const task = {
        name: '再次跟进 · ' + d.name.slice(0, 30),
        customer: d.customer,
        date: d.next,
        status: '待完成',
        owner: d.owner,
        note: String(id),
      }
      if (linked) {
        if (!d.next) this.remove('tasks', linked.id)
        else this.update('tasks', linked.id, task)
      } else if (d.next && d.next !== old?.next) this.insert('tasks', task)
    }
    if (kind === 'tasks' && old?.note) this.update(kind, id, { ...d, note: old.note })
    return id
  }
  convert(id: number) {
    const lead = this.get('leads', id)
    if (lead.status === '已转化') throw new BusinessError('线索已转化')
    const customer = this.insert('customers', {
      name: lead.name,
      owner: lead.owner,
      city: lead.city,
      industry: '其他',
      level: 'C级',
    })
    this.insert('contacts', {
      name: lead.person,
      customer: String(customer),
      phone: lead.phone,
      role: '',
      status: '主要',
    })
    this.update('leads', id, { ...lead, status: '已转化', customer: String(customer) })
    return customer
  }
  remove(kind: Kind, id: number) {
    const key = (
      { customers: 'customer', deals: 'deal', contracts: 'contract', notes: 'note' } as Partial<
        Record<Kind, string>
      >
    )[kind]
    if (
      key &&
      this.db.prepare('SELECT 1 FROM records WHERE json_extract(body,?)=?').get('$.' + key, String(id))
    )
      throw new BusinessError('存在关联记录，请先处理关联业务')
    this.db.prepare('DELETE FROM attachments WHERE id=?').run(id)
    this.db.prepare('DELETE FROM records WHERE kind=? AND id=?').run(kind, id)
  }
  download(id: number) {
    const a = this.db.prepare('SELECT * FROM attachments WHERE id=?').get(id)
    if (!a) throw new BusinessError('没有附件')
    return new File([new Uint8Array(a.bytes as Uint8Array)], String(a.filename), {
      type: 'application/octet-stream',
    })
  }
  reset() {
    this.write(this.rev, () => {
      this.db.exec(
        "INSERT INTO meta SELECT 0 WHERE NOT EXISTS(SELECT 1 FROM meta); DELETE FROM records; DELETE FROM attachments; DELETE FROM sqlite_sequence WHERE name='records'; INSERT INTO sqlite_sequence VALUES('records',100)",
      )
      const names = [
        '华远科技',
        '星河智联',
        '云海集团',
        '启明医疗',
        '远景能源',
        '澜图智造',
        '青禾零售',
        '北辰信息',
        '星辰科技',
        '新域金融',
      ]
      const cities = ['上海', '北京', '深圳', '杭州', '成都', '苏州', '南京', '广州']
      const products = [
        '数字化平台',
        '智能客服',
        '数据中台',
        '云服务续费',
        '营销系统',
        '办公协同',
        '智能仓储',
        '零售终端',
      ]
      const people = '赵钱孙李周吴郑王冯陈褚卫'
      const person = (i: number) =>
        people[i % 12] + ['思远', '安然', '铭', '一诺', '宇航', '佳宁', '可欣'][i % 7]
      const owner = (i: number) => owners[i % owners.length]
      for (let i = 0; i < 100; i++)
        this.insert('customers', {
          name: names[i % 10] + (i < 10 ? '' : ' · ' + (1 + Math.floor(i / 10)) + '分部'),
          industry: industries[i % 6],
          city: cities[i % 8],
          owner: owner(i),
          level: levels[i % 3],
        })
      for (let i = 0; i < 200; i++)
        this.insert('contacts', {
          name: person(i),
          customer: String(101 + (i % 100)),
          role: i < 100 ? '采购总监' : '项目经理',
          phone: '010-0000' + String(i).padStart(4, '0'),
          status: i < 100 ? '主要' : '普通',
        })
      const won: number[] = []
      for (let i = 0; i < 80; i++) {
        const status = stages[i % 10 < 3 ? 0 : i % 10 < 5 ? 1 : i % 10 < 7 ? 2 : i % 10 < 9 ? 3 : 4]
        const id = this.insert('deals', {
          name: names[i % 10] + ' · ' + products[i % 8],
          customer: String(101 + (i % 10)),
          amount: String((5 + ((i * 17) % 64)) * 10000),
          date: day(['赢单', '输单'].includes(status) ? -i * 2 : 1 + (i % 36)),
          owner: owner(i + 2),
          status,
        })
        if (status === '赢单') won.push(id)
      }
      for (let i = 0; i < 300; i++)
        this.insert('notes', {
          name: ['确认采购时间', '约定产品演示', '讨论交付计划', '发送初步报价'][i % 4],
          customer: String(101 + (i % 100)),
          status: ['电话', '拜访', '微信', '邮件'][i % 4],
          date: day(-Math.floor((299 - i) / 10)),
          next: '',
          owner: owner(i),
        })
      for (let i = 0; i < 50; i++)
        this.insert('tasks', {
          name: ['确认合同条款', '安排产品演示', '发送方案报价', '回访试用进展', '跟进采购预算'][i % 5],
          customer: String(101 + (i % 10)),
          date: day(Math.floor((49 - i) / 5)),
          status: i % 7 === 0 ? '已完成' : '待完成',
          owner: owner(i),
        })
      for (let i = 0; i < 18; i++)
        this.insert('leads', {
          name: cities[i % 8] + ['天际软件', '新锐电子', '领航物流', '万象网络', '卓越智造'][i % 5],
          person: person(i),
          phone: '',
          owner: owner(i),
          city: cities[i % 8],
          status: i % 2 ? '待跟进' : '跟进中',
        })
      won.forEach((id, i) => {
        const deal = this.get('deals', id)
        const contract = this.save('contracts', 0, {
          name: deal.name + '合同',
          deal: String(id),
          amount: deal.amount,
          status: '已签署',
          date: day(-i * 10),
        })
        this.save('payments', 0, {
          name: deal.name + '首款',
          contract: String(contract),
          amount: String(+deal.amount * (i % 2 ? 0.5 : 1)),
          status: '转账',
          date: day(-i * 10),
        })
      })
    })
  }
}
