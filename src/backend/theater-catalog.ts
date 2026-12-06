import { readFileSync, statSync } from 'node:fs'
import type { DatabaseSync } from 'node:sqlite'
import bundled from './theater-catalog.json' with { type: 'json' }
import { LEGACY_PROGRAMS, parseTheaterCatalog, type TheaterCatalog, type TheaterProgram, type TheaterTicket } from '../shared/theater.ts'

/** Retain the exact playable edition for every old ticket across catalog updates. */
export class TheaterCatalogStore {
  private fileStamp = ''
  private cached: TheaterCatalog | undefined
  constructor(private readonly db: DatabaseSync, private readonly file?: string) {
    db.exec(`CREATE TABLE IF NOT EXISTS theater_catalog(slot INTEGER PRIMARY KEY CHECK(slot=1),revision INTEGER NOT NULL,body TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS theater_edition(program TEXT NOT NULL,version TEXT NOT NULL,body TEXT NOT NULL,PRIMARY KEY(program,version));`)
    this.install(parseTheaterCatalog(bundled))
    const seed = db.prepare('INSERT OR IGNORE INTO theater_edition VALUES(?,?,?)')
    for (const p of LEGACY_PROGRAMS) seed.run(p.id,p.sha256,JSON.stringify(p))
  }
  private install(c: TheaterCatalog): void {
    this.db.exec('SAVEPOINT theater_catalog_update')
    try {
      const change = this.db.prepare(`INSERT INTO theater_catalog VALUES(1,?,?) ON CONFLICT(slot) DO UPDATE
        SET revision=excluded.revision,body=excluded.body WHERE excluded.revision>theater_catalog.revision`).run(c.revision,JSON.stringify(c))
      if (change.changes) {
        const put = this.db.prepare('INSERT INTO theater_edition VALUES(?,?,?) ON CONFLICT(program,version) DO UPDATE SET body=excluded.body')
        for (const p of c.programs) put.run(p.id,p.sha256,JSON.stringify(p))
      }
      this.db.exec('RELEASE theater_catalog_update')
    } catch (e) { this.db.exec('ROLLBACK TO theater_catalog_update; RELEASE theater_catalog_update'); throw e }
  }
  refresh(): void {
    if (!this.file) return
    let stamp: string, catalog: TheaterCatalog
    try {
      const st = statSync(this.file, {bigint:true})
      stamp = [st.ino,st.mtimeNs,st.ctimeNs,st.size].join('/')
      if (stamp === this.fileStamp || !st.isFile() || st.size > 1_048_576n) return
      catalog = parseTheaterCatalog(JSON.parse(readFileSync(this.file,'utf8')))
    } catch { return } // A partial/missing update keeps the last committed catalog, including across restarts.
    this.install(catalog)
    this.fileStamp = stamp
  }
  current(): TheaterCatalog {
    const head = this.db.prepare('SELECT revision FROM theater_catalog WHERE slot=1').get()!
    if (this.cached?.revision !== head.revision) {
      const row = this.db.prepare('SELECT body FROM theater_catalog WHERE slot=1').get()!
      this.cached = parseTheaterCatalog(JSON.parse(String(row.body)))
    }
    return this.cached!
  }
  archives(tickets: TheaterTicket[], active: TheaterCatalog): TheaterProgram[] {
    const lookup = this.db.prepare('SELECT body FROM theater_edition WHERE program=? AND version=?')
    const live = new Map(active.programs.map(p => [p.id,p.sha256]))
    const seen = new Set<string>()
    return tickets.flatMap(t => {
      if (live.get(t.program) === t.version) return []
      const key = t.program+'@'+t.version
      if (seen.has(key)) return []
      seen.add(key)
      const row = lookup.get(t.program,t.version)
      return row ? [JSON.parse(String(row.body)) as TheaterProgram] : []
    })
  }
}
