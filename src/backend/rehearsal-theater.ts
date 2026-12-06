import { DatabaseSync } from 'node:sqlite'
import { TICKET_VALID_MS } from '../shared/theater.ts'
import type { RadioOptions } from './rehearsal-radio.ts'
import { TheaterBoxOffice } from './theater.ts'
import { theaterTicketTables, ticketColumns } from './theater-schema.ts'

/** Only this adapter opens a separate practice database and supplies a test allowance. */
export class RehearsalTheater extends TheaterBoxOffice {
  private readonly practiceDb: DatabaseSync
  constructor(file:string, allowance=100_000_000, radio?:RadioOptions, catalogFile?:string) {
    if (!Number.isSafeInteger(allowance) || allowance < 0) throw new Error('invalid rehearsal allocation')
    const db = new DatabaseSync(file)
    db.exec('PRAGMA busy_timeout=4000; PRAGMA foreign_keys=OFF; BEGIN IMMEDIATE')
    try {
      db.exec(theaterTicketTables)
      if (!db.prepare('PRAGMA table_info(ticket)').all().some(c => c.name === 'expires_at')) {
        db.exec(`CREATE TABLE ticket_renewable(${ticketColumns})`)
        db.prepare('INSERT INTO ticket_renewable SELECT owner,program,version,paid,at,id,at+? FROM ticket').run(TICKET_VALID_MS)
        db.exec('DROP TABLE ticket; ALTER TABLE ticket_renewable RENAME TO ticket')
      }
      if (!db.prepare('PRAGMA table_info(purchase)').all().some(c => c.name === 'quoted_price')) {
        db.exec('ALTER TABLE purchase ADD COLUMN quoted_price INTEGER')
      }
      db.exec('CREATE INDEX IF NOT EXISTS ticket_owner_edition ON ticket(owner,program,version,expires_at)')
      if (db.prepare('PRAGMA foreign_key_check(purchase)').get()) throw Error('试演票根与原购票记录不一致。')
      db.exec('COMMIT')
    } catch (error) {db.exec('ROLLBACK'); db.close(); throw error}
    db.exec('PRAGMA foreign_keys=ON')
    try { super(db,{allowance},radio,catalogFile) }
    catch (error) { db.close(); throw error }
    this.practiceDb=db
  }
  close():void { this.practiceDb.close() }
}
