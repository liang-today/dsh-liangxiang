import { StudioRequestError } from '../shared/api-error.ts'
import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { createBusinessDateProvider } from '../shared/business-date.ts'
import { radioLine, type RadioCommand, type RadioItem, type RadioRound } from '../shared/studio-radio.ts'
import { studioAnnouncementText, type V1Broadcast } from '../shared/backend-v1.ts'
import type { StudioFunds } from './studio-funds.ts'

const dates = createBusinessDateProvider('Asia/Shanghai')
const DAY = 86_400_000
export const radioDay = dates.businessDateOf

export function radioTimes(day: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw Error('稿期无效。')
  const cutoff = Date.parse(day + 'T22:00:00+08:00')
  if (!Number.isFinite(cutoff) || radioDay(cutoff) !== day) throw Error('稿期无效。')
  const midnight = cutoff + 7_200_000
  return { cutoff, midnight, end: midnight + DAY }
}

export interface RadioCandidate {
  number: number
  nickname: string
  message: string
  status: 'pending' | 'cancelled' | 'expired' | 'aired'
}
export type RadioDecision = 'open' | 'ai' | 'empty' | 'review' | 'manual' | 'withdrawn'
export interface RadioEdition {
  day: string
  decision: RadioDecision
  choice: number | null
  revision: number
  notified: number
  notice_part: number
  closed: number
}
export interface RadioReview extends RadioEdition { candidates: RadioCandidate[] }
type Job = 'selection' | 'notice'

/** The issue date is the collection date. Its one broadcast belongs to the following Beijing day. */
export class RadioEditions {
  private readonly issues:string
  private readonly candidates:string
  private readonly audit:string
  constructor(readonly db: DatabaseSync, readonly now: () => number, private readonly pool?:{database:string;wallet:string}, private readonly funds?:StudioFunds) {
    // Practice wallets have independent balances. ATTACH puts their posts in one community issue
    // while keeping the balance check and reservation in the same SQLite transaction.
    const schema=pool?'radio_pool':'main'
    if (pool) db.prepare('ATTACH DATABASE ? AS radio_pool').run(pool.database)
    this.issues=schema+'.radio_edition'
    this.candidates=schema+'.radio_candidate'
    this.audit=schema+'.radio_review_log'
    db.exec(`CREATE TABLE IF NOT EXISTS ${this.issues}(
      day TEXT PRIMARY KEY, decision TEXT NOT NULL DEFAULT 'open', choice INTEGER,
      revision INTEGER NOT NULL DEFAULT 0, notified INTEGER NOT NULL DEFAULT -1,
      notice_part INTEGER NOT NULL DEFAULT 0, closed INTEGER NOT NULL DEFAULT 0,
      selection_token TEXT,selection_after INTEGER NOT NULL DEFAULT 0,
      notice_token TEXT,notice_after INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE IF NOT EXISTS ${this.candidates}(
        day TEXT NOT NULL REFERENCES radio_edition(day),number INTEGER NOT NULL,id TEXT NOT NULL UNIQUE,
        owner TEXT NOT NULL,request TEXT NOT NULL,nickname TEXT NOT NULL,message TEXT NOT NULL,
        price INTEGER NOT NULL CHECK(price>0),status TEXT NOT NULL DEFAULT 'pending',aired_at INTEGER,
        PRIMARY KEY(day,number),UNIQUE(owner,request));
      CREATE INDEX IF NOT EXISTS ${schema}.radio_candidate_wallet ON radio_candidate(owner,status,day);
      CREATE TABLE IF NOT EXISTS ${this.audit}(day TEXT NOT NULL,revision INTEGER NOT NULL,at INTEGER NOT NULL,
        decision TEXT NOT NULL,choice INTEGER,PRIMARY KEY(day,revision));
      CREATE UNIQUE INDEX IF NOT EXISTS ${schema}.radio_candidate_single_air ON radio_candidate(day) WHERE status='aired';`)
  }

  private transaction<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE')
    try {const result = fn(); this.db.exec('COMMIT'); return result}
    catch (error) {this.db.exec('ROLLBACK'); throw error}
  }

  review(day: string): RadioReview {
    radioTimes(day)
    const issue = this.db.prepare(`SELECT day,decision,choice,revision,notified,notice_part,closed FROM ${this.issues} WHERE day=?`).get(day) as unknown as RadioEdition | undefined
    const candidates = this.db.prepare(`SELECT number,nickname,message,status FROM ${this.candidates} WHERE day=? ORDER BY number`).all(day) as unknown as RadioCandidate[]
    return {...(issue ?? {day,decision:'open',choice:null,revision:0,notified:-1,notice_part:0,closed:0}),candidates}
  }

  wallet(owner: string) {
    if(this.pool) owner=JSON.stringify([this.pool.wallet,owner])
    const now = this.now(), day = radioDay(now), times = radioTimes(day)
    const paid = this.db.prepare(`SELECT COALESCE(SUM(price),0) n FROM ${this.candidates} WHERE owner=? AND status='aired'`).get(owner)!.n as number
    const held = this.db.prepare(`SELECT COALESCE(SUM(n),0) n FROM (SELECT MAX(c.price) n FROM ${this.candidates} c
      JOIN ${this.issues} e ON e.day=c.day WHERE c.owner=? AND c.status='pending' AND e.closed=0 AND c.day>=? GROUP BY c.day)`).get(owner,radioDay(now-DAY))!.n as number
    const rows = this.db.prepare(`SELECT c.id,c.number,c.nickname,c.message,
      CASE WHEN c.status='pending' AND e.choice=c.number THEN 'approved' ELSE c.status END status
      FROM ${this.candidates} c JOIN ${this.issues} e ON c.day=e.day WHERE c.owner=? AND c.day=? ORDER BY c.number DESC`).all(owner,day) as unknown as RadioItem[]
    const previous = this.db.prepare(`SELECT id,number,nickname,message,status FROM ${this.candidates} WHERE owner=? AND day<? ORDER BY day DESC,(status='aired') DESC,number DESC LIMIT 1`).get(owner,day) as unknown as RadioItem | undefined
    const quote = this.db.prepare(`SELECT price FROM ${this.candidates} WHERE owner=? AND day=? AND status='pending' LIMIT 1`).get(owner,day)?.price as number | undefined
    const round: RadioRound = {cutoff_at:times.cutoff, air_at:times.midnight, open:now<times.cutoff, submissions:rows, ...(quote !== undefined && {quote})}
    return {day,held,paid,own:rows[0] ?? previous ?? null,round}
  }

  // The enclosing wallet transaction also checks outstanding reservations and ticket debits.
  submit(owner:string, cmd:Extract<RadioCommand,{action:'submit'}>, available:number, currentPrice:number): void {
    if(this.pool) owner=JSON.stringify([this.pool.wallet,owner])
    const prior = this.db.prepare(`SELECT * FROM ${this.candidates} WHERE owner=? AND request=?`).get(owner,cmd.request_id)
    if (prior) {
      if (prior.day!==cmd.day || prior.nickname!==cmd.nickname || prior.message!==cmd.message || prior.price!==cmd.price) throw new StudioRequestError('投稿单号已用于另一份原稿。')
      return
    }
    const now=this.now(), day=radioDay(now)
    if (day!==cmd.day || now>=radioTimes(day).cutoff) throw new StudioRequestError('本轮已截稿，请在下轮开放后确认。')
    if (!cmd.edition || !cmd.nickname) throw new StudioRequestError('请更新梁相，在请愿页确认投稿。')
    const reservation=this.db.prepare(`SELECT price FROM ${this.candidates} WHERE owner=? AND day=? AND status='pending' LIMIT 1`).get(owner,day)
    const price=reservation ? Number(reservation.price) : currentPrice
    if (cmd.price!==price) throw new StudioRequestError('请愿报价已变化，请重新确认。')
    if (!reservation && available<price) throw new StudioRequestError('可用香火不足。')
    const id=randomUUID()
    if (!reservation) this.funds?.move(owner,'reserve',price,id,now)
    this.db.prepare(`INSERT OR IGNORE INTO ${this.issues}(day) VALUES(?)`).run(day)
    this.db.prepare(`INSERT INTO ${this.candidates}(day,number,id,owner,request,nickname,message,price)
      SELECT ?,COALESCE(MAX(number),0)+1,?,?,?,?,?,? FROM ${this.candidates} WHERE day=?`)
      .run(day,id,owner,cmd.request_id,cmd.nickname,cmd.message,price,day)
    this.db.prepare(`UPDATE ${this.issues} SET revision=revision+1 WHERE day=?`).run(day)
  }

  cancel(owner:string, day:string, id:string): boolean {
    if(this.pool) owner=JSON.stringify([this.pool.wallet,owner])
    const row=this.db.prepare(`SELECT owner,day,number,status,price FROM ${this.candidates} WHERE id=?`).get(id)
    if (!row) return false
    if (row.owner!==owner || row.day!==day) throw new StudioRequestError('当前身份无权撤回这份稿件。')
    if (row.status==='cancelled') return true
    if (radioDay(this.now())!==day || row.status!=='pending') throw new StudioRequestError('这份稿件已结束。')
    this.db.prepare(`UPDATE ${this.candidates} SET status='cancelled' WHERE id=?`).run(id)
    if (this.funds && !this.db.prepare(`SELECT 1 FROM ${this.candidates} WHERE day=? AND owner=? AND status='pending' LIMIT 1`).get(day,owner)) {
      this.funds.move(owner,'release',Number(row.price),id,this.now())
    }
    this.db.prepare(`UPDATE ${this.issues} SET decision=CASE WHEN choice=? THEN 'withdrawn' ELSE decision END,
      choice=CASE WHEN choice=? THEN NULL ELSE choice END,revision=revision+1,notice_part=0,
      selection_token=NULL,selection_after=0,notice_token=NULL,notice_after=0 WHERE day=?`).run(Number(row.number),Number(row.number),day)
    return true
  }

  private editable(day:string): boolean {
    const at=this.now(), times=radioTimes(day)
    return at>=times.cutoff && at<times.midnight
  }

  /** Only the operator's local interface can call this. Every write compares the reviewed revision. */
  pick(day:string, choice:number|null, revision:number): void {
    this.transaction(()=>{
      if (!this.editable(day)) throw Error('可在本稿期北京时间 22 点至零点间改选或撤下。')
      const current=this.review(day)
      if (current.revision!==revision || current.closed) throw Error('候选或决定已更新，请重新查看。')
      if (!current.candidates.length) throw Error('本期没有候选稿。')
      if (choice!==null && !current.candidates.some(c=>c.number===choice && c.status==='pending')) throw Error('这个编号不是可选的原稿。')
      this.db.prepare(`UPDATE ${this.issues} SET decision=?,choice=?,revision=revision+1,
        notice_part=0,notice_after=0,notice_token=NULL,selection_token=NULL WHERE day=?`)
        .run(choice===null?'withdrawn':'manual',choice,day)
      this.db.prepare(`INSERT INTO ${this.audit}(day,revision,at,decision,choice) VALUES(?,?,?,?,?)`)
        .run(day,revision+1,this.now(),choice===null?'withdrawn':'manual',choice)
    })
  }

  claim(day:string, job:Job): {token:string; review:RadioReview}|null {
    return this.transaction(()=>{
      if (!this.editable(day)) return null
      const now=this.now(),token=randomUUID()
      if (job==='selection') this.db.prepare(`INSERT OR IGNORE INTO ${this.issues}(day) VALUES(?)`).run(day)
      const eligible=job==='selection' ? "decision='open'" : "decision IN ('ai','manual') AND choice IS NOT NULL AND notified<>revision"
      const changed=this.db.prepare(`UPDATE ${this.issues} SET ${job}_token=?,${job}_after=?
        WHERE day=? AND closed=0 AND ${eligible} AND ${job}_after<=?`).run(token,now+180_000,day,now).changes
      return changed ? {token,review:this.review(day)} : null
    })
  }

  selected(r:RadioReview,token:string,choice:number|null,failed=false):void {
    this.transaction(()=>{
      if (!this.editable(r.day)) return
      if (choice!==null && !r.candidates.some(c=>c.number===choice && c.status==='pending')) throw Error('选稿编号无效。')
      this.db.prepare(`UPDATE ${this.issues} SET choice=?,decision=?,revision=revision+1,selection_token=NULL,
        notice_part=0,notice_after=0 WHERE day=? AND revision=? AND selection_token=? AND decision='open' AND closed=0`)
        .run(choice,failed?'review':choice===null?'empty':'ai',r.day,r.revision,token)
    })
  }

  notified(r:RadioReview,token:string,parts:number,complete:boolean):boolean {
    return !!this.db.prepare(`UPDATE ${this.issues} SET notice_part=?,notified=CASE WHEN ? THEN revision ELSE notified END,
        notice_token=CASE WHEN ? THEN NULL ELSE notice_token END,notice_after=?
        WHERE day=? AND revision=? AND notice_token=? AND closed=0`)
      .run(parts,Number(complete),Number(complete),this.now()+180_000,r.day,r.revision,token).changes
  }

  finishDue(operatorOnAir: (at:number)=>boolean): void {
    const now=this.now(), day=radioDay(now)
    const due=this.db.prepare(`SELECT day FROM ${this.issues} WHERE closed=0 AND day<? ORDER BY day`).all(day)
    for (const row of due) this.transaction(()=>{
      const issue=this.review(String(row.day))
      if (issue.closed) return
      const {midnight,end}=radioTimes(issue.day)
      const allowed=now>=midnight && now<end && issue.choice!==null &&
        (issue.decision==='manual' || (issue.decision==='ai' && issue.notified===issue.revision))
      const waiting=allowed && operatorOnAir(now)
      if (this.funds) {
        const winner=allowed ? this.db.prepare(`SELECT owner FROM ${this.candidates} WHERE day=? AND number=? AND status='pending'`).get(issue.day,issue.choice) : undefined
        const reserved=this.db.prepare(`SELECT owner,MIN(id) AS receipt,MAX(price) AS price FROM ${this.candidates} WHERE day=? AND status='pending' GROUP BY owner`).all(issue.day)
        for (const row of reserved) {
          const wins=row.owner===winner?.owner
          if (!wins || !waiting) this.funds.move(String(row.owner),wins?'air':'release',Number(row.price),String(row.receipt),now)
        }
      }
      if (waiting) {
        this.db.prepare(`UPDATE ${this.candidates} SET status='expired' WHERE day=? AND number<>? AND status='pending'`).run(issue.day,issue.choice)
        return
      }
      if (allowed) this.db.prepare(`UPDATE ${this.candidates} SET status='aired',aired_at=? WHERE day=? AND number=? AND status='pending'`).run(now,issue.day,issue.choice)
      this.db.prepare(`UPDATE ${this.candidates} SET status='expired' WHERE day=? AND status='pending'`).run(issue.day)
      this.db.prepare(`UPDATE ${this.issues} SET closed=1 WHERE day=?`).run(issue.day)
    })
  }

  live(at:number):V1Broadcast|null {
    const row=this.db.prepare(`SELECT id,day,nickname,message,aired_at FROM ${this.candidates} WHERE day=? AND status='aired'`).get(radioDay(at-DAY))
    if (!row || typeof row.aired_at!=='number') return null
    const expires=radioTimes(String(row.day)).end
    if (at<row.aired_at || at>=expires) return null
    return {id:'studio-'+row.id,...studioAnnouncementText(radioLine({nickname:String(row.nickname),message:String(row.message)})),level:'important',starts_at:row.aired_at,updated_at:row.aired_at,expires_at:expires}
  }
}
