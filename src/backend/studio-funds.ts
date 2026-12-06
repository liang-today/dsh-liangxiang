/** Movements share the wallet transaction with the ticket or the original broadcast. */
export type StudioMovement = 'ticket' | 'reserve' | 'release' | 'air'
export interface StudioFunds {
  read(owner: string): {available_incense:number; total_incense:number}
  move(owner: string, kind: StudioMovement, amount: number, receipt: string, at: number): void
}
