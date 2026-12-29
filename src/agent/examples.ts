export const examples = [
  '查询上海的 A 级客户',
  '查看华远科技 #101 的商机',
  '为华远科技 #101 添加电话跟进，三天后提醒回访',
  '新增远航科技客户、联系人和 50 万元商机',
  '查看各负责人赢单金额',
]
export type Turn = { question: string; reply: string }
export type EventData = {
  delta?: string
  view?: string
  trace?: string
  step?: string
  answer?: string
  error?: string
}
