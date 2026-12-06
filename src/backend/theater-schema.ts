export const ticketColumns = `owner TEXT NOT NULL, program TEXT NOT NULL, version TEXT NOT NULL, paid INTEGER NOT NULL CHECK(paid>=0),
  at INTEGER NOT NULL, id TEXT PRIMARY KEY, expires_at INTEGER NOT NULL`

export const theaterTicketTables = `CREATE TABLE IF NOT EXISTS ticket(${ticketColumns});
  CREATE TABLE IF NOT EXISTS purchase(owner TEXT NOT NULL, request TEXT NOT NULL, ticket TEXT NOT NULL REFERENCES ticket(id), quoted_price INTEGER, PRIMARY KEY(owner,request));`
