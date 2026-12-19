// Talks to the solver worker and moves the workbench from one question to the next.
import type { Condition, Roster, Seat } from '../domain.ts'
import type { Proof } from '../engine.ts'
import { render } from './view.ts'
import { state } from './state.ts'
import { WorkerClient } from './worker-client.ts'
import SolverWorker from './worker.ts?worker&inline'

export const worker = new WorkerClient(() => new SolverWorker())
export const ask = worker.ask.bind(worker)
const timed = worker.timed.bind(worker)

/**
 * `context` changes whenever the roster or the question on screen changes, and `proofRequest`
 * whenever a dialog opens. A worker reply that arrives after either has moved on is dropped.
 */
export const session = { context: 0, proofRequest: 0 }

function defaultSeat(roster: Roster, preferred: string): Seat | undefined {
  const absentSeat = (seat: Seat) => roster.absences.some(absence => absence.staffId === seat.published && absence.blockId === seat.blockId)
  return roster.seats.find(seat => seat.id === preferred) ?? roster.seats.find(absentSeat) ?? roster.seats[0]
}

export function showError(error: unknown) {
  state.error = error instanceof Error ? error.message : String(error)
  render()
}

/** Solves a roster in the worker and shows its best repair. The previous roster stays if this fails. */
export async function load(input: unknown, origin: string, preserveSeat = false) {
  if (state.busy && state.roster) return
  session.context++
  state.busy = true
  state.error = undefined
  render()
  try {
    const { value: { roster, plan }, ms } = await timed('load', { input })
    const seat = defaultSeat(roster, preserveSeat ? state.seat : '')
    Object.assign(state, {
      roster, base: plan, plan, origin, mode: 'choices', condition: null, proof: undefined, exchange: [],
      block: seat?.blockId ?? roster.blocks[0]?.id ?? '', seat: seat?.id ?? '',
      choices: [], backups: [], solveMs: ms, query: undefined, check: { status: 'idle' },
    })
    state.busy = false
    await updatePanel()
    void certify()
  } catch (error) {
    state.busy = false
    showError(error)
  }
}

let refreshId = 0

/** Refreshes the side panel: replacements for the selected seat, or backup risk for the block. */
export async function updatePanel() {
  const current = ++refreshId
  state.error = undefined
  state.busy = true
  render()
  try {
    if (state.mode === 'backup' && state.block) {
      const { value: backups, ms } = await timed('backup', { blockId: state.block })
      if (current === refreshId) {
        state.backups = backups
        state.query = { count: backups.length, ms }
      }
    } else if (state.seat) {
      const { value: choices, ms } = await timed('choices', { seatId: state.seat })
      if (current === refreshId) {
        state.choices = choices
        state.query = { count: choices.length, ms }
      }
    } else {
      state.choices = []
      state.query = undefined
    }
  } catch (error) {
    if (current === refreshId) showError(error)
  } finally {
    if (current === refreshId) {
      state.busy = false
      render()
    }
  }
}

/** Shows the exact answer to one condition, or the best repair for `null`, with its proof. */
export async function choose(condition: Condition | null, switchToBackup = false) {
  if (state.busy) return
  session.context++
  state.error = undefined
  state.busy = true
  render()
  try {
    const { proof, exchange } = await ask('proof', { condition })
    state.proof = proof
    state.exchange = exchange
    state.condition = condition
    state.plan = proof.outcome.status === 'optimal' ? proof.outcome.plan : state.base
    state.check = { status: 'idle' }
    state.busy = false
    void certify()
    if (switchToBackup) {
      state.mode = 'backup'
      await updatePanel()
    }
  } catch (error) {
    showError(error)
  } finally {
    state.busy = false
    render()
  }
}

let certifyId = 0

/** Checks the proof for the current view in the worker, as an outside reviewer would, and shows the result. */
export async function certify() {
  const id = ++certifyId
  const condition = state.condition
  const current = () => id === certifyId && state.condition === condition
  state.check = { status: 'checking' }
  render()
  try {
    const proof = state.proof ?? (await ask('proof', { condition })).proof
    if (!current()) return
    state.proof = proof
    const { value, ms } = await timed('verify', { proof })
    if (!current()) return
    state.check = { status: 'verified', kind: value.proofKind, edges: value.edgesChecked, ms }
  } catch (error) {
    if (!current()) return
    state.check = { status: 'failed', message: error instanceof Error ? error.message : String(error) }
  }
  render()
}

/** Three forgeries a dishonest solver might try. Each press of Tamper with proof applies the next one. */
const tampering: Array<{ label: string; apply: (proof: Proof) => void }> = [
  {
    label: 'Gave one seat to a different person',
    apply: proof => {
      if (proof.outcome.status !== 'optimal') {
        proof.outcome.reason = 'This condition is feasible.'
        return
      }
      const assignments = proof.outcome.plan.assignments
      const index = Math.max(0, assignments.findIndex(person => person !== null))
      assignments[index] = proof.roster.staff.find(person => person.id !== assignments[index])?.id ?? null
    },
  },
  {
    label: 'Claimed one fewer change than the proof supports',
    apply: proof => {
      if (proof.outcome.status !== 'optimal') {
        proof.outcome = { status: 'optimal', plan: state.base!, delta: 0 }
        return
      }
      proof.outcome.plan.objective.changed -= 1
      proof.outcome.plan.cost -= 1
      proof.outcome.delta -= 1
    },
  },
  {
    label: 'Moved one unit of flow in the certificate',
    apply: proof => {
      const index = proof.base.flow.findIndex(value => value > 0)
      proof.base.flow[index] -= 1
    },
  },
]
let tamperIndex = 0

export async function tamper() {
  const check = state.check
  if (check.status !== 'verified' || !state.proof || state.busy) return
  const { label, apply } = tampering[tamperIndex++ % tampering.length]
  const forged = structuredClone(state.proof)
  apply(forged)
  check.tamper = { running: true }
  render()
  let result: { label: string; message: string; accepted: boolean }
  try {
    await ask('verify', { proof: forged })
    result = { label, message: '', accepted: true }
  } catch (error) {
    result = { label, message: error instanceof Error ? error.message : String(error), accepted: false }
  }
  if (state.check !== check) return
  check.tamper = { running: false, ...result }
  render()
}

export function switchBlock(blockId: string) {
  session.context++
  state.block = blockId
  state.seat = state.roster?.seats.find(seat => seat.blockId === blockId)?.id ?? ''
}

export function clearCondition() {
  session.context++
  if (state.condition === null) return
  state.exchange = []
  state.condition = null
  state.plan = state.base
  state.proof = undefined
  void certify()
}

export function cancel() {
  session.context++
  worker.cancel()
}
