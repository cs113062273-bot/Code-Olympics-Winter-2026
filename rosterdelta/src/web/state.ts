// The workbench's single mutable state. Session code writes it; the view modules only read it.
import type { Condition, Plan, Roster } from '../domain.ts'
import type { Backup, Choice, Proof } from '../engine.ts'
import type { ExchangeStep } from '../exchange.ts'

export type Tamper = { running: true } | { running: false; label: string; message: string; accepted: boolean }
export type Check =
  | { status: 'idle' | 'checking' }
  | { status: 'verified'; kind: string; edges: number; ms: number; tamper?: Tamper }
  | { status: 'failed'; message: string }

export interface State {
  roster?: Roster
  /** Best repair of the loaded roster. */
  base?: Plan
  /** The plan on screen: the best repair, or the answer to the current condition. */
  plan?: Plan
  block: string
  seat: string
  choices: Choice[]
  backups: Backup[]
  proof?: Proof
  /** Certified exchange steps of the current single condition, in cycle order. */
  exchange: ExchangeStep[]
  mode: 'choices' | 'backup'
  origin: string
  condition: Condition | null
  error?: string
  busy: boolean
  samples: Array<{ title: string; summary: string }>
  solveMs?: number
  query?: { count: number; ms: number }
  check: Check
}

export const state: State = {
  block: '', seat: '', choices: [], backups: [], mode: 'choices', origin: 'Sample scenario',
  exchange: [], condition: null, busy: true, samples: [], check: { status: 'idle' },
}

export const staffName = (id: string | null) => state.roster?.staff.find(person => person.id === id)?.name ?? 'Unfilled'
export const seatName = (id: string) => state.roster?.seats.find(seat => seat.id === id)?.label ?? 'Seat'
export const blockLabel = (id: string) => state.roster?.blocks.find(block => block.id === id)?.label ?? id
