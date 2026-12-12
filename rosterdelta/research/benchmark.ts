import { readFileSync } from 'node:fs'
import { performance } from 'node:perf_hooks'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { audit, parseRoster } from '../src/domain.ts'
import type { Absence, AtomicCondition, Block, Condition, Roster } from '../src/domain.ts'
import { Engine } from '../src/engine.ts'
import { verify } from '../src/verify.ts'

function randomFor(seed: number) {
  return (maximum: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return Math.floor((seed / 2 ** 32) * maximum)
  }
}

function block(day: number, id = `b${day}`): Block {
  const dayStart = Date.UTC(2026, 11, 7 + day)
  const instant = (milliseconds: number) => new Date(milliseconds).toISOString().replace('.000Z', 'Z')
  return { id, label: `Day ${day + 1}`, start: instant(dayStart), end: instant(dayStart + 86_400_000) }
}

function synthetic(seed: number, staffCount: number, blockCount = 4, seatsPerBlock = 18): Roster {
  const rng = randomFor(seed)
  const blocks = Array.from({ length: blockCount }, (_, day) => block(day))
  const skills = Array.from({ length: 8 }, (_, index) => `role-${index}`)
  const staff = Array.from({ length: staffCount }, (_, index) => ({
    id: `p${index}`, name: `Staff ${index + 1}`, skills: skills.filter(() => rng(100) < 28),
    blocks: blocks.filter(() => rng(100) < 88).map(item => item.id), maxShifts: 1 + rng(blockCount),
  }))
  const seats = blocks.flatMap(item => Array.from({ length: seatsPerBlock }, (_, index) => ({
    id: `${item.id}-s${index}`, label: `Post ${index + 1}`, blockId: item.id,
    skill: skills[index % skills.length], critical: index % 5 === 0, published: null, locked: false,
  })))
  return { version: 1, title: `Synthetic ${staffCount} seed ${seed}`, blocks, staff, seats, absences: [] }
}

function projection(raw: string, start: number): Roster {
  const sections = new Map<string, string[][]>()
  let current: string[][] = []
  for (const line of raw.split(/\r?\n/).map(item => item.trim())) {
    if (/^SECTION_/.test(line)) { current = []; sections.set(line, current) }
    else if (line && !line.startsWith('#')) current.push(line.split(','))
  }
  const blocks = Array.from({ length: 6 }, (_, index) => block(start + index))
  const types = sections.get('SECTION_SHIFTS')!
  if (types.some(shift => Number(shift[1]) !== 480)) throw new Error('Projection assumes eight-hour shifts.')
  const off = new Map(sections.get('SECTION_DAYS_OFF')!.map(([person, ...days]) => [person, new Set(days.map(Number))]))
  const staff = sections.get('SECTION_STAFF')!.map(([id, perType, minutes]) => ({
    id, name: `Staff ${id}`, skills: perType.split('|').filter(limit => Number(limit.split('=')[1]) > 0).map(limit => limit.split('=')[0]),
    blocks: blocks.filter((_, index) => !off.get(id)?.has(start + index)).map(item => item.id), maxShifts: Math.min(6, Math.floor(Number(minutes) / 480)),
  }))
  const seats = sections.get('SECTION_COVER')!.flatMap(([rawDay, type, requirement]) => {
    const day = Number(rawDay)
    if (day < start || day >= start + blocks.length) return []
    return Array.from({ length: Number(requirement) }, (_, index) => ({ id: `d${day}-${type}-${index}`, label: `${type} post ${index + 1}`,
      blockId: blocks[day - start].id, skill: type, critical: type === 'N', published: null, locked: false }))
  })
  return { version: 1, title: `Instance 8 projected days ${start}–${start + 5}`, blocks, staff, seats, absences: [] }
}

export function direct(input: Roster, condition?: AtomicCondition) {
  const current = Array<string | null>(input.seats.length).fill(null)
  const taken = new Set<string>()
  const totals = new Map<string, number>()
  const absent = new Set(input.absences.map(a => `${a.staffId}/${a.blockId}`))
  if (condition?.kind === 'decline') absent.add(`${condition.staffId}/${condition.blockId}`)
  const people = new Map(input.staff.map(person => [person.id, person]))
  const register = (index: number, person: Roster['staff'][number]) => {
    current[index] = person.id
    totals.set(person.id, (totals.get(person.id) ?? 0) + 1)
    taken.add(`${person.id}/${input.seats[index].blockId}`)
  }
  const available = (person: Roster['staff'][number], index: number) => {
    const seat = input.seats[index]
    const key = `${person.id}/${seat.blockId}`
    return !taken.has(key) && !absent.has(key) && person.skills.includes(seat.skill)
      && person.blocks.includes(seat.blockId) && (totals.get(person.id) ?? 0) < person.maxShifts
  }
  const order = input.seats.map((_, index) => index).sort((a, b) => Number(input.seats[b].critical) - Number(input.seats[a].critical))
  for (const i of order) {
    const seat = input.seats[i]
    const requested = condition?.kind === 'assign' && condition.seatId === seat.id ? condition.staffId : undefined
    if (!seat.locked && !requested) continue
    if (seat.locked && requested && seat.published !== requested) return null
    const person = people.get(requested ?? seat.published ?? '')
    if (!person || !available(person, i)) return null
    register(i, person)
  }
  for (const i of order) {
    if (current[i] !== null) continue
    const person = people.get(input.seats[i].published ?? '')
    if (person && available(person, i)) register(i, person)
  }
  for (const i of order) {
    if (current[i] !== null) continue
    const person = input.staff.find(candidate => available(candidate, i))
    if (person) register(i, person)
  }
  return audit(input, current)
}

function incident(template: Roster, seed: number): Roster {
  const initial = direct(template)!
  const seats = template.seats.map((seat, index) => ({ ...seat, published: initial.assignments[index] }))
  const occupied = seats.filter(seat => seat.published !== null)
  const rng = randomFor(seed)
  const absences: Absence[] = []
  for (let index = 0; index < 5 && occupied.length; index++) {
    const [seat] = occupied.splice(rng(occupied.length), 1)
    absences.push({ staffId: seat.published!, blockId: seat.blockId })
  }
  return parseRoster({ ...template, seats, absences })
}

function quantile(values: number[], fraction: number) {
  const sorted = [...values].sort((a, b) => a - b)
  return Number(sorted[Math.ceil(sorted.length * fraction) - 1].toFixed(3))
}

function outcome(engine: Engine, condition: Condition | null) {
  const { outcome: claim } = verify(engine.prove(condition))
  return claim.status === 'optimal' ? claim.plan.objective : null
}

export function benchmarkInputs() {
  const projectionFile = process.env.ROSTERDELTA_INSTANCE8
  const projected = projectionFile ? readFileSync(projectionFile, 'utf8') : null
  const inputs = [
  { suite: 'Synthetic, 100 staff and 72 seats', rosters: Array.from({ length: 40 }, (_, i) => incident(synthetic(301 + i, 100), 913 + i)) },
  { suite: 'Synthetic, 24 staff and 72 seats', rosters: Array.from({ length: 40 }, (_, i) => incident(synthetic(701 + i, 24), 431 + i)) },
  { suite: 'Synthetic, 200 staff and 240 seats', rosters: Array.from({ length: 12 }, (_, i) => incident(synthetic(1201 + i, 200, 12, 20), 1601 + i)) },
  ]
  if (projected) inputs.push({ suite: 'Instance 8 projected, 30 staff', rosters: Array.from({ length: 12 }, (_, i) => incident(projection(projected, i * 2), 510 + i)) })
  return inputs
}

function main() {
const toOracle = process.argv.includes('--oracle-input')
const oracle: unknown[] = []
for (const { suite, rosters } of benchmarkInputs()) {
  const baseMs: number[] = [], listMs: number[] = [], proofMs: number[] = []
  const exact = { critical: 0, regular: 0, changed: 0 }
  const greedy = { critical: 0, regular: 0, changed: 0 }
  let betterCoverage = 0
  for (const [index, roster] of rosters.entries()) {
    const start = performance.now()
    const engine = new Engine(roster)
    baseMs.push(performance.now() - start)
    const missing = roster.seats.filter(seat => roster.absences.some(a => a.staffId === seat.published && a.blockId === seat.blockId))
    const shortlistStart = performance.now()
    const choices = missing.flatMap(seat => engine.choices(seat.id).map(item => ({ seatId: seat.id, ...item })))
    listMs.push(performance.now() - shortlistStart)
    const chosen = choices.find(candidate => candidate.delta !== null && candidate.delta > 0) ?? choices.find(candidate => candidate.delta !== null)
    const condition: Condition | null = chosen ? { kind: 'assign', seatId: chosen.seatId, staffId: chosen.staffId } : null
    const proofStart = performance.now()
    outcome(engine, condition)
    proofMs.push(performance.now() - proofStart)

    const directPlan = direct(roster)!
    for (const key of ['critical', 'regular', 'changed'] as const) {
      exact[key] += engine.plan.objective[key]
      greedy[key] += directPlan.objective[key]
    }
    if (directPlan.objective.critical > engine.plan.objective.critical || (directPlan.objective.critical === engine.plan.objective.critical && directPlan.objective.regular > engine.plan.objective.regular)) betterCoverage++
    if (toOracle && index < 6) {
      const reject = engine.backups().slice(0, 5).map(item => ({ kind: 'decline' as const, blockId: item.blockId, staffId: item.staffId }))
      const alternatives = choices.slice(0, 6).map(item => ({ kind: 'assign' as const, seatId: item.seatId, staffId: item.staffId }))
      const conditions = [null, ...alternatives, ...reject]
      oracle.push({ roster, scenarios: conditions.map(condition => ({ condition, expected: outcome(engine, condition) })) })
    }
  }
  if (!toOracle) console.log(JSON.stringify({ suite, rosters: rosters.length, exact, greedy, betterCoverage,
    ms: { base: [quantile(baseMs, .5), quantile(baseMs, .95)], shortlist: [quantile(listMs, .5), quantile(listMs, .95)], proofAndVerify: [quantile(proofMs, .5), quantile(proofMs, .95)] } }))
}
if (toOracle) console.log(JSON.stringify(oracle))
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main()
