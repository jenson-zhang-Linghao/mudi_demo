import { Store } from '../src/backend/store'
const db = new Store(process.env.CRM_DB_PATH)
db.reset()
db.db.close()
console.log('已重置本地模拟数据，请重新打开工作台')
