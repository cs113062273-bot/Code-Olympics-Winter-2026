// Maximum-size rosters and the stress run shared by the CLI, the browser workbench and the tests.
import type { AtomicCondition, Roster } from './domain.ts'
import { Engine } from './engine.ts'
import { verify } from './verify.ts'

/** The largest roster the input contract accepts: 300 staff, 24 blocks and 500 seats, every person eligible everywhere. */
export function denseRoster(): Roster {
  const day = 86_400_000
  const blocks = Array.from({ length: 24 }, (_, index) => ({ id: `b${index}`, label: `Block ${index + 1}`,
    start: new Date(Date.UTC(2026, 11, 1) + index * day).toISOString().replace('.000Z', 'Z'),
    end: new Date(Date.UTC(2026, 11, 1) + (index + 1) * day).toISOString().replace('.000Z', 'Z') }))
  const staff = Array.from({ length: 300 }, (_, index) => ({ id: `p${index}`, name: `Staff ${index}`, skills: ['general'], maxShifts: 24,
    blocks: blocks.map(block => block.id) }))
  const seats = Array.from({ length: 500 }, (_, index) => ({ id: `s${index}`, label: `Post ${index}`, blockId: blocks[index % blocks.length].id,
    critical: index % 7 === 0, skill: 'general', published: `p${Math.floor(index / blocks.length)}`, locked: false }))
  return { version: 1, title: 'Dense maximum roster', blocks, staff, seats, absences: [] }
}

/** A maximum-size roster with sparse eligibility: five skills, partial availability, shift caps, valid locks and absences. */
export function constrainedRoster(seed = 1): Roster {
  let state = seed >>> 0
  const rng = (n: number): number => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state % n }
  const dense = denseRoster()
  const skills = ['audio', 'light', 'desk', 'medic', 'stage']
  const staff = dense.staff.map((person, index) => {
    const own = [...new Set([skills[index % 5], skills[rng(5)]])]
    const blocks = dense.blocks.filter(() => rng(10) < 6).map(block => block.id)
    return { ...person, skills: own, maxShifts: 1 + rng(5), blocks: blocks.length ? blocks : [dense.blocks[index % 24].id] }
  })
  const absences: Roster['absences'] = []
  for (let index = 0; index < 120; index++) {
    const person = staff[rng(staff.length)], blockId = person.blocks[rng(person.blocks.length)]
    if (!absences.some(item => item.staffId === person.id && item.blockId === blockId)) absences.push({ staffId: person.id, blockId })
  }
  const away = new Set(absences.map(item => `${item.staffId}|${item.blockId}`))
  const lockedShifts = new Map<string, number>(), lockedIn = new Set<string>()
  const seats = dense.seats.map((seat, index) => {
    const skill = skills[rng(5)]
    const eligible = staff.filter(person => person.skills.includes(skill) && person.blocks.includes(seat.blockId))
    const published = eligible.length && rng(10) < 8 ? eligible[rng(eligible.length)].id : staff[rng(staff.length)].id
    const person = staff.find(item => item.id === published)!
    const lockable = rng(100) < 12 && person.skills.includes(skill) && person.blocks.includes(seat.blockId) && !away.has(`${published}|${seat.blockId}`)
      && !lockedIn.has(`${published}|${seat.blockId}`) && (lockedShifts.get(published) ?? 0) < person.maxShifts
    if (lockable) { lockedIn.add(`${published}|${seat.blockId}`); lockedShifts.set(published, (lockedShifts.get(published) ?? 0) + 1) }
    return { ...seat, skill, critical: index % 5 === 0, published: index % 17 === 0 && !lockable ? null : published, locked: lockable }
  })
  return { ...dense, title: `Constrained maximum roster, seed ${seed}`, staff, seats, absences }
}

export interface StressReport {
  seed: number; staff: number; blocks: number; seats: number; edges: number
  solveMs: number
  /** Every replacement for every seat plus every refusal by a current assignee, answered from one solve. */
  conditions: number; feasible: number; queryMs: number
  /** Conditions re-solved from scratch, and how many gave the same answer as the residual query. */
  samples: number; agree: number; freshMs: number
  verified: number; verifyMs: number
}

/**
 * Answers every what-if on a maximum-size roster from one solve, then re-solves an evenly spaced
 * sample from scratch and verifies its proofs. The re-solve time per condition is measured, not assumed.
 */
export function runStress(seed: number, sampleCount = 12): StressReport {
  const clock = () => performance.now()
  let started = clock()
  const engine = new Engine(constrainedRoster(seed))
  const solveMs = clock() - started

  started = clock()
  type Answer = { condition: AtomicCondition; delta: number | null }
  const replacements: Answer[] = engine.roster.seats.flatMap(seat => engine.choices(seat.id)
    .map(choice => ({ condition: { kind: 'assign' as const, seatId: seat.id, staffId: choice.staffId }, delta: choice.delta })))
  const refusals: Answer[] = engine.backups()
    .map(backup => ({ condition: { kind: 'decline' as const, staffId: backup.staffId, blockId: backup.blockId }, delta: backup.delta }))
  const queryMs = clock() - started
  const answers = [...replacements, ...refusals]

  // Evenly spaced picks from both kinds, so the check covers refusals as well as replacements.
  const spaced = (list: Answer[], count: number) => list.filter((_, index) => index % Math.max(1, Math.floor(list.length / count)) === 0).slice(0, count)
  const sample = [...spaced(replacements, sampleCount - 4), ...spaced(refusals, 4)]
  started = clock()
  const fresh = sample.map(answer => engine.resolveFresh(answer.condition))
  const freshMs = (clock() - started) / sample.length
  const agree = sample.filter((answer, index) => {
    const outcome = fresh[index]
    return (outcome.status === 'optimal' ? outcome.delta : null) === answer.delta
  }).length

  started = clock()
  let verified = 0
  let edges = 0
  for (const answer of sample) {
    try {
      edges = verify(engine.prove(answer.condition)).edgesChecked
      verified++
    } catch { /* A rejected proof is reported through the count, not thrown. */ }
  }
  const verifyMs = (clock() - started) / sample.length

  const { roster } = engine
  return {
    seed, staff: roster.staff.length, blocks: roster.blocks.length, seats: roster.seats.length, edges, solveMs,
    conditions: answers.length, feasible: answers.filter(answer => answer.delta !== null).length, queryMs,
    samples: sample.length, agree, freshMs, verified, verifyMs,
  }
}
