import { StudioRequestError } from '../shared/api-error.ts'
import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { studioAnnouncementText, type V1Broadcast } from '../shared/backend-v1.ts'
import { parseRadioCommand, radioLine, LEGACY_RADIO_PRICE, type RadioItem, type RadioState } from '../shared/studio-radio.ts'

const AIR_TIME_MS = 10 * 60_000
export interface RadioOptions {
  editor:string; now():number; day(at:number):string; operatorOnAir?(at:number):boolean
  scheduled?:boolean; pool?:{database:string; wallet:string}
}
type Row = Omit<RadioItem, 'nickname'> & {nickname:string | null; owner:string; day:string; aired_at:number | null}
function publicItem(row: Row): RadioItem {
  return {id:row.id, message:row.message, status:row.status, ...(row.nickname ? {nickname:row.nickname} : {})}
}

/** Uses the box office transaction and private trial balance. An aired row is the single debit receipt. */
export class RehearsalRadio {
  constructor(private db:DatabaseSync, private options:RadioOptions) {
    db.exec(`CREATE TABLE IF NOT EXISTS studio_radio(id TEXT PRIMARY KEY,owner TEXT NOT NULL,day TEXT NOT NULL,
      request TEXT NOT NULL,nickname TEXT,message TEXT NOT NULL,status TEXT NOT NULL,price INTEGER NOT NULL, aired_at INTEGER,
      UNIQUE(owner,request));
      CREATE UNIQUE INDEX IF NOT EXISTS studio_radio_slot ON studio_radio(day) WHERE status IN ('approved','aired');
      CREATE UNIQUE INDEX IF NOT EXISTS studio_radio_hold ON studio_radio(owner,day) WHERE status IN ('pending','approved');
      CREATE INDEX IF NOT EXISTS studio_radio_owner ON studio_radio(owner,day);
      CREATE INDEX IF NOT EXISTS studio_radio_queue ON studio_radio(day,status);`)
    db.exec('BEGIN IMMEDIATE')
    try {
      if (!db.prepare('PRAGMA table_info(studio_radio)').all().some(column => column.name === 'nickname')) {
        db.exec('ALTER TABLE studio_radio ADD COLUMN nickname TEXT')
      }
      db.exec('COMMIT')
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }
  liveBroadcast(at: number): V1Broadcast | null {
    const row = this.db.prepare("SELECT * FROM studio_radio WHERE day=? AND status='aired'").get(this.options.day(at)) as Row | undefined
    if (!row || typeof row.aired_at !== 'number' || at >= row.aired_at + AIR_TIME_MS) return null
    return { id: 'studio-' + row.id, ...studioAnnouncementText(radioLine(publicItem(row))), level: 'important',
      starts_at: row.aired_at, updated_at: row.aired_at, expires_at: row.aired_at + AIR_TIME_MS }
  }
  state(owner:string): RadioState {
    const now = this.options.now(), day = this.options.day(now)
    const money = this.db.prepare(`SELECT COALESCE(SUM(CASE WHEN status='aired' THEN price ELSE 0 END),0) paid,
      COALESCE(SUM(CASE WHEN day=? AND status IN ('approved','pending') THEN price ELSE 0 END),0) held
      FROM studio_radio WHERE owner=?`).get(day,owner) as {paid:number;held:number}
    const own = this.db.prepare('SELECT * FROM studio_radio WHERE owner=? AND day=? ORDER BY rowid DESC LIMIT 1').get(owner,day) as Row | undefined
    const slot = this.db.prepare("SELECT * FROM studio_radio WHERE day=? AND status IN ('approved','aired')").get(day) as Row | undefined
    const editor = owner === this.options.editor
    const list = editor ? this.db.prepare("SELECT * FROM studio_radio WHERE day=? AND status IN ('pending','approved') ORDER BY rowid LIMIT 30").all(day) as unknown as Row[] : []
    return {day,...money,editor,used:slot?.status === 'aired',booked:!!slot,own:own ? publicItem(own) : null,queue:list.map(publicItem),
      live:slot?.status === 'aired' && slot.aired_at != null && now < slot.aired_at + AIR_TIME_MS ? publicItem(slot) : null}
  }
  apply(owner:string, input:unknown, available:number, price:number): void {
    const command = parseRadioCommand(input)
    const now = this.options.now(), day = this.options.day(now)
    if (command.day !== day) throw new StudioRequestError('已换日，请重新确认。')
    this.db.prepare("UPDATE studio_radio SET status='expired' WHERE day<? AND status IN ('pending','approved')").run(day)
    if (command.action === 'submit') {
      if (command.edition) throw new StudioRequestError('当前票房没有启用零点播单，请刷新后重试。')
      const prior = this.db.prepare('SELECT day,nickname,message,price FROM studio_radio WHERE owner=? AND request=?').get(owner,command.request_id)
      if (prior) {
        if (prior.day !== day || prior.message !== command.message || prior.nickname !== (command.nickname ?? null) ||
          (command.price !== undefined && command.price !== prior.price)) throw new StudioRequestError('投稿单号已用于另一份稿件。')
        return
      }
      if (!command.nickname) throw new StudioRequestError('请填写广播昵称后再投稿。')
      if (this.db.prepare("SELECT 1 FROM studio_radio WHERE day=? AND status IN ('approved','aired')").get(day)) throw new StudioRequestError('今天的播出名额已定。')
      if (this.db.prepare("SELECT 1 FROM studio_radio WHERE owner=? AND day=? AND status='pending'").get(owner,day)) throw new StudioRequestError('已有一份待审稿件。')
      const queue = this.db.prepare("SELECT COUNT(*) n FROM studio_radio WHERE day=? AND status='pending'").get(day)!
      if (Number(queue.n) >= 30) throw new StudioRequestError('今天待审已满，请下次再来。')
      if ((command.price ?? LEGACY_RADIO_PRICE) !== price) throw new StudioRequestError('请愿报价已变化，请重新确认。')
      if (available < price) throw new StudioRequestError('试演钱包可用香火不足。')
      this.db.prepare("INSERT INTO studio_radio(id,owner,day,request,nickname,message,status,price) VALUES(?,?,?,?,?,?,'pending',?)")
        .run(randomUUID(),owner,day,command.request_id,command.nickname,command.message,price)
      return
    }
    const row = this.db.prepare('SELECT * FROM studio_radio WHERE id=? AND day=?').get(command.id,day) as Row | undefined
    const cancel = command.action === 'cancel'
    if (!row || (cancel ? row.owner !== owner : owner !== this.options.editor)) throw new StudioRequestError('当前身份无权操作这份稿件。')
    const next = ({cancel:'cancelled',approve:'approved',reject:'rejected',air:'aired'} as const)[command.action]
    if (row.status === next) return
    if (command.action === 'air' ? row.status !== 'approved' : !['pending','approved'].includes(row.status)) throw new StudioRequestError('稿件的状态已改变，请刷新。')
    if (command.action === 'approve' && this.db.prepare("SELECT 1 FROM studio_radio WHERE day=? AND status IN ('approved','aired')").get(day)) throw new StudioRequestError('今天的播出名额已定。')
    if (command.action === 'air' && this.options.operatorOnAir?.(now)) throw new StudioRequestError('社区公告正在播出，请稍后再播。')
    this.db.prepare('UPDATE studio_radio SET status=?,aired_at=? WHERE id=?').run(next,next === 'aired' ? now : null,row.id)
    if (next === 'aired') this.db.prepare("UPDATE studio_radio SET status='expired' WHERE day=? AND status='pending'").run(day)
  }
}
