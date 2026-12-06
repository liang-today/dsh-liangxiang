import { StudioRequestError } from '../shared/api-error.ts'
import { TheaterCatalogStore } from './theater-catalog.ts'
import { RehearsalRadio, type RadioOptions } from './rehearsal-radio.ts'
import { RadioEditions } from './radio-editions.ts'
import { parseRadioCommand } from '../shared/studio-radio.ts'
import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { StudioFunds } from './studio-funds.ts'
import { LEGACY_PROGRAMS, parseTheaterOrder, studioPrices, TICKET_VALID_MS, validTicket, type TheaterTicket, type TheaterWallet } from '../shared/theater.ts'

type Funding = {allowance:number} | {ledger:StudioFunds}

/** Tickets and radio decisions share the same SQLite transaction as their payment. */
export class TheaterBoxOffice {
  private readonly radio?: RehearsalRadio
  readonly editions?: RadioEditions
  private readonly catalog: TheaterCatalogStore
  readonly community: boolean
  constructor(private readonly db:DatabaseSync, private readonly funding:Funding, radio?:RadioOptions, catalogFile?:string) {
    this.community='ledger' in funding
    this.catalog = new TheaterCatalogStore(this.db, catalogFile)
    if (radio && !this.community) this.radio = new RehearsalRadio(this.db,radio)
    if (radio?.scheduled) this.editions = new RadioEditions(this.db,radio.now,radio.pool,'ledger' in funding ? funding.ledger : undefined)
  }
  liveBroadcast(at: number) { return this.editions?.live(at) ?? this.radio?.liveBroadcast(at) ?? null }
  state(owner: string, now = Date.now()): TheaterWallet {
    // Read receipts, reservations and airings from one snapshot, including when nested inside a purchase.
    this.db.exec('SAVEPOINT theater_wallet_read')
    try {
      const tickets = this.db.prepare('SELECT program,version,paid,at,id,expires_at FROM ticket WHERE owner=? ORDER BY at,id').all(owner) as unknown as TheaterTicket[]
      let radio = this.radio?.state(owner)
      if (this.editions) {
        const scheduled=this.editions.wallet(owner)
        radio ??= {day:scheduled.day,held:0,paid:0,editor:false,used:false,own:null,live:null,queue:[]}
        if (radio.own && (radio.own.status==='pending' || radio.own.status==='approved')) scheduled.round.previous=radio.own
        radio.held+=scheduled.held
        radio.paid+=scheduled.paid
        radio.day=scheduled.day
        radio.own=scheduled.own ?? (scheduled.round.previous ? null : radio.own)
        radio.round=scheduled.round
        radio.editor=false
        radio.queue=[]
      }
      const community='ledger' in this.funding ? this.funding.ledger.read(owner) : undefined
      const stock = 'allowance' in this.funding
        ? this.funding.allowance - tickets.reduce((total, t) => total + t.paid, 0) - (radio?.paid ?? 0)
        : community!.total_incense
      return {balance:community?.available_incense ?? stock-(radio?.held ?? 0), ...(community && {funding:'community' as const}), prices:studioPrices(stock), server_time:now, tickets, ...(radio ? {radio} : {})}
    } finally {this.db.exec('RELEASE theater_wallet_read')}
  }
  forClient(wallet: TheaterWallet, modern: boolean, pricing = true): TheaterWallet {
    // Earlier players treat every returned ticket as playable forever and read the price from the program.
    const tickets = pricing ? wallet.tickets : wallet.tickets.filter(t => validTicket(t,wallet.server_time!))
    if (!modern) return {...wallet, tickets: tickets.filter(t =>
      LEGACY_PROGRAMS.some(p => p.id === t.program && p.sha256 === t.version))}
    this.catalog.refresh()
    const catalog = this.catalog.current()
    return {...wallet, tickets, catalog:pricing ? catalog : {...catalog,programs:catalog.programs.map(p=>({...p,price:wallet.prices!.film}))},
      editions: this.catalog.archives(tickets, catalog)}
  }
  broadcast(owner: string, input: unknown, now = Date.now()): TheaterWallet {
    if (!this.editions && !this.radio) throw new StudioRequestError('广播尚未开放。')
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const before = this.state(owner,now)
      if (this.editions) {
        const cmd=parseRadioCommand(input)
        if (cmd.action==='submit') this.editions.submit(owner,cmd,before.balance,before.prices!.radio)
        else if (cmd.action==='cancel') {
          if (!this.editions.cancel(owner,cmd.day,cmd.id)) {
            if (!this.radio) throw new StudioRequestError('本轮没有这份稿件。')
            this.radio.apply(owner,input,before.balance,before.prices!.radio)
          }
        } else throw new StudioRequestError('当前身份无权执行此操作。')
      } else this.radio!.apply(owner,input,before.balance,before.prices!.radio)
      const wallet = this.state(owner,now)
      this.db.exec('COMMIT')
      return wallet
    } catch (error) { this.db.exec('ROLLBACK'); throw error }
  }
  order(owner: string, input: unknown, now: number, legacy = false): TheaterWallet {
    const order = parseTheaterOrder(input)
    // A rejected stale order must never roll back an operator's catalog update.
    if (!legacy) this.catalog.refresh()
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const prior = this.db.prepare('SELECT program,version,COALESCE(quoted_price,paid) AS quote FROM purchase JOIN ticket ON purchase.ticket=ticket.id WHERE purchase.owner=? AND request=?').get(owner, order.request_id)
      if (prior && (prior.program !== order.program || prior.version !== order.version || prior.quote !== order.price)) throw new StudioRequestError('该单号已用于另一场演出。')
      if (!prior) {
        const catalog = legacy ? LEGACY_PROGRAMS : this.catalog.current().programs
        if (!catalog.some(p => p.id === order.program && p.sha256 === order.version))
          throw new StudioRequestError('场次或票价已变化，请重新选节目。')
        let ticket = this.db.prepare('SELECT id FROM ticket WHERE owner=? AND program=? AND version=? AND expires_at>? ORDER BY expires_at DESC LIMIT 1').get(owner,order.program,order.version,now)
        if (!ticket) {
          const wallet = this.state(owner,now)
          if (order.price !== wallet.prices!.film) throw new StudioRequestError('票价已变化，请重新确认。')
          if (wallet.balance < order.price) throw new StudioRequestError('可用香火不足。')
          const id = randomUUID()
          if ('ledger' in this.funding) this.funding.ledger.move(owner,'ticket',order.price,id,now)
          this.db.prepare('INSERT INTO ticket(owner,program,version,paid,at,id,expires_at) VALUES(?,?,?,?,?,?,?)').run(owner,order.program,order.version,order.price,now,id,now+TICKET_VALID_MS)
          ticket = {id}
        }
        this.db.prepare('INSERT INTO purchase(owner,request,ticket,quoted_price) VALUES(?,?,?,?)').run(owner,order.request_id,ticket.id!,order.price)
      }
      const wallet = this.state(owner,now)
      this.db.exec('COMMIT')
      return wallet
    } catch (error) { this.db.exec('ROLLBACK'); throw error }
  }
}
