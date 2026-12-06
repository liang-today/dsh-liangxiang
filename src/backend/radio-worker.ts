import { DatabaseSync } from 'node:sqlite'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { BACKEND_SCHEMA_USER_VERSION } from './schema.ts'
import { RadioEditions } from './radio-editions.ts'
import { radioDelivery, RadioSelectionWorker, startRadioSelection } from './radio-selection.ts'

/** The private worker selects and notifies. Only the community backend airs and charges. */
export function startRadioWorker(env: NodeJS.ProcessEnv = process.env): () => Promise<void> {
  const file = env.LIANGXIANG_BACKEND_DB
  if (!file || !existsSync(file)) throw Error('请指定社区后台已经打开的数据库。')
  if (!env.LIANGXIANG_RADIO_DEEPSEEK_API_KEY || !env.LIANGXIANG_RADIO_SERVERCHAN_SENDKEY) {
    throw Error('请为梁小号配置选稿与通知凭据。')
  }
  const db = new DatabaseSync(file)
  try {
    db.exec('PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON')
    if (db.prepare('PRAGMA user_version').get()?.user_version !== BACKEND_SCHEMA_USER_VERSION) {
      throw Error('请先启动同版本的社区后台，再开启梁小号选案。')
    }
    const editions = new RadioEditions(db, Date.now)
    const stop = startRadioSelection(new RadioSelectionWorker(editions, radioDelivery(env), null), true)
    return async () => { await stop(); db.close() }
  } catch (error) {
    db.close()
    throw error
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const close = startRadioWorker()
  let closing = false
  const stop = () => { if (!closing) { closing = true; void close() } }
  process.once('SIGTERM', stop)
  process.once('SIGINT', stop)
}
