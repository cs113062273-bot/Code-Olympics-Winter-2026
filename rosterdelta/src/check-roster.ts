import { check } from './domain.ts'
import type { AtomicCondition, Condition, Plan, Roster } from './domain.ts'

/** Recompute the objective and validate the human-readable roster without the solver audit. */
export function checkRoster(roster: Roster, assignments: Array<string | null>, condition: Condition | null): Plan {
  check(assignments.length === roster.seats.length, 'The result must cover every seat ID.')
  const people = new Map(roster.staff.map(person => [person.id, person]))
  const occupied = new Map<string, Set<string>>()
  const unavailable = new Map<string, Set<string>>()
  const indexBySeat = new Map<string, number>()
  for (const absence of roster.absences) {
    const blocks = unavailable.get(absence.staffId) ?? new Set<string>()
    blocks.add(absence.blockId)
    unavailable.set(absence.staffId, blocks)
  }
  let critical = 0, regular = 0, changed = 0
  for (const [index, seat] of roster.seats.entries()) {
    indexBySeat.set(seat.id, index)
    const id = assignments[index]
    if (id !== seat.published) changed++
    check(!seat.locked || id === seat.published, `The result changed locked seat ${seat.id}.`)
    if (id === null) {
      if (seat.critical) critical++
      else regular++
      continue
    }
    const person = people.get(id)
    check(person && person.skills.includes(seat.skill), `The result assigns an unqualified person to ${seat.id}.`)
    check(person.blocks.includes(seat.blockId) && !unavailable.get(id)?.has(seat.blockId), `The result assigns unavailable staff to ${seat.id}.`)
    const blocks = occupied.get(id) ?? new Set<string>()
    check(!blocks.has(seat.blockId), `The result double-books ${id} in ${seat.blockId}.`)
    blocks.add(seat.blockId)
    check(blocks.size <= person.maxShifts, `The result exceeds the shift cap for ${id}.`)
    occupied.set(id, blocks)
  }
  const requirements: AtomicCondition[] = condition?.kind === 'joint' ? condition.actions : condition === null ? [] : [condition]
  for (const action of requirements) {
    if (action.kind === 'assign') {
      const index = indexBySeat.get(action.seatId)
      check(index !== undefined && assignments[index] === action.staffId, 'The roster does not contain the requested assignment.')
    } else {
      check(!occupied.get(action.staffId)?.has(action.blockId), 'The roster still assigns the declining staff member.')
    }
  }
  const radix = roster.seats.length + 1
  return { assignments, objective: { critical, regular, changed }, cost: (critical * radix + regular) * radix + changed }
}
