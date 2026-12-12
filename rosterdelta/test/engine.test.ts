import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import test from 'node:test'
import { audit, parseRoster } from '../src/domain.ts'
import type { Condition, Roster } from '../src/domain.ts'
import { Engine } from '../src/engine.ts'
import type { Proof } from '../src/engine.ts'
import { verify } from '../src/verify.ts'

const example = (name: string): Roster => parseRoster(JSON.parse(readFileSync(new URL(`../cases/${name}.json`, import.meta.url), 'utf8')))
const assign = (seatId: string, staffId: string): Condition => ({ kind: 'assign', seatId, staffId })
const decline = (blockId: string, staffId: string): Condition => ({ kind: 'decline', blockId, staffId })

function objective(proof: Proof) {
  const { outcome } = verify(JSON.parse(JSON.stringify(proof)))
  assert.equal(outcome.status, 'optimal')
  return outcome.plan.objective
}

test('published example separates specifying Chen from losing Bo for the block', () => {
  const engine = new Engine(example('showcase'))
  assert.deepEqual(objective(engine.prove(null)), { critical: 0, regular: 0, changed: 2 })
  assert.deepEqual(objective(engine.prove(assign('audio-lead', 'chen'))), { critical: 0, regular: 0, changed: 3 })
  assert.deepEqual(objective(engine.prove(decline('doors', 'bo'))), { critical: 0, regular: 0, changed: 4 })
  assert.deepEqual(engine.choices('audio-lead').map(entry => [entry.staffId, entry.delta]), [['bo', 0], ['chen', 1]])
})

test('bottleneck exposes critical coverage loss and a locked absence stays invalid', () => {
  const bottleneck = new Engine(example('bottleneck'))
  assert.equal(bottleneck.backups('floor')[0].staffId, 'ari')
  assert.deepEqual(objective(bottleneck.prove(decline('floor', 'ari'))), { critical: 1, regular: 0, changed: 3 })
  const locked = example('showcase')
  locked.absences.push({ staffId: 'liv', blockId: 'doors' })
  assert.throws(() => new Engine(locked), /locked.*Unlock/)
  const covered = new Engine(example('showcase'))
  assert.equal(verify(covered.prove(decline('doors', 'liv'))).proofKind, 'rule')
})

test('equal alternatives, explicit hard conflicts and reachable cuts', () => {
  const tied = example('tie')
  const engine = new Engine(tied)
  assert.deepEqual(engine.choices('radio').map(entry => entry.delta), [0, 0])
  assert.equal(verify(engine.prove(assign('radio', 'imani'))).proofKind, 'rule')
  tied.staff.find(person => person.id === 'robin')!.maxShifts = 0
  const blocked = new Engine(tied).prove(assign('radio', 'robin'))
  assert.equal(verify(blocked).proofKind, 'cut')
  const cut = structuredClone(blocked)
  assert.equal(cut.witness.kind, 'cut')
  cut.witness.reachable.pop()
  assert.throws(() => verify(cut), /cut|endpoint/)
})

test('unfilled critical seats outrank standard coverage and all published seat changes', () => {
  const input = example('tie')
  input.staff = [{ id: 'imani', name: 'Imani', skills: ['radio', 'desk'], blocks: ['opening'], maxShifts: 1 }]
  input.seats[0].published = null
  input.absences = []
  const engine = new Engine(input)
  assert.deepEqual(engine.plan.assignments, ['imani', null])
  assert.deepEqual(objective(engine.prove(null)), { critical: 0, regular: 1, changed: 2 })
  const missed = objective(engine.prove(assign('desk', 'imani')))
  assert.deepEqual(missed, { critical: 1, regular: 0, changed: 0 })
})

test('invalid UTC timestamps, overlapping blocks, unknown references, and invalid proof are rejected', () => {
  const conflicting = example('showcase')
  conflicting.blocks[1].start = '2026-12-19T11:00:00Z'
  assert.throws(() => parseRoster(conflicting), /overlap/)
  conflicting.blocks[1].start = '2026-02-30T11:00:00Z'
  assert.throws(() => parseRoster(conflicting), /not a valid UTC instant/)
  assert.throws(() => new Engine({ version: 2 }), /version/)
  const engine = new Engine(example('showcase'))
  const proof = engine.prove(assign('audio-lead', 'chen'))
  const badCost = structuredClone(proof)
  assert.equal(badCost.outcome.status, 'optimal')
  badCost.outcome.delta = 0
  assert.throws(() => verify(badCost), /Claimed cost/)
  const badPlan = structuredClone(proof)
  assert.equal(badPlan.outcome.status, 'optimal')
  badPlan.outcome.plan.assignments[0] = 'chen'
  assert.throws(() => verify(badPlan), /Claimed assignments/)
  const badLabels = structuredClone(proof)
  assert.equal(badLabels.witness.kind, 'path')
  badLabels.witness.distance = badLabels.witness.distance.map(() => 7)
  assert.throws(() => verify(badLabels), /distance/)
  const badFlow = structuredClone(proof)
  badFlow.base.flow[0] = 100
  assert.throws(() => verify(badFlow), /bounds/)
})

function nextRandom(seed: number) {
  return (n: number) => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return Math.floor(seed / 2 ** 32 * n) }
}

function smallRoster(seed: number): Roster {
  const random = nextRandom(seed)
  const sample = example('showcase')
  const blocks = sample.blocks.slice(0, 2)
  const staff = Array.from({ length: 4 }, (_, index) => ({
    id: `p${index}`, name: `Person ${index}`, skills: ['a', 'b'].filter(() => random(17) < 13),
    blocks: blocks.filter(() => random(17) < 15).map(block => block.id), maxShifts: random(3),
  }))
  const seats = Array.from({ length: 5 }, (_, index) => {
    const original = random(6)
    return { id: `s${index}`, label: `Seat ${index}`, blockId: blocks[index % 2].id,
      skill: random(17) < 9 ? 'a' : 'b', critical: random(17) < 7, published: staff[original]?.id ?? null, locked: false }
  })
  const absences = seed % 3 === 0 ? [{ staffId: 'p0', blockId: blocks[0].id }] : []
  const fixed = new Map<string, Set<string>>()
  for (const seat of seats) {
    if (random(3) !== 0) continue
    const eligible = staff.filter(person => {
      const occupied = fixed.get(person.id)
      return person.skills.includes(seat.skill) && person.blocks.includes(seat.blockId)
        && (occupied?.size ?? 0) < person.maxShifts && !occupied?.has(seat.blockId)
        && !absences.some(absence => absence.staffId === person.id && absence.blockId === seat.blockId)
    })
    if (!eligible.length) continue
    const person = eligible[random(eligible.length)]
    seat.published = person.id
    seat.locked = true
    const occupied = fixed.get(person.id) ?? new Set<string>()
    occupied.add(seat.blockId)
    fixed.set(person.id, occupied)
  }
  return { version: 1, title: `Random ${seed}`, blocks, staff, seats, absences }
}

// This oracle enumerates schedules directly from the rules. It does not build a graph,
// use the production parser/audit, or encode priorities into a scalar edge cost.
function enumerate(input: Roster, condition: Condition | null) {
  const operations = condition?.kind === 'joint' ? condition.actions : condition ? [condition] : []
  const options = input.seats.map(seat => input.staff.filter(person => person.skills.includes(seat.skill)
      && person.blocks.includes(seat.blockId)
      && !input.absences.some(absence => absence.staffId === person.id && absence.blockId === seat.blockId))
    .map<string | null>(person => person.id).concat(null))
  let optimum: [number, number, number] | null = null
  const visit = (picked: Array<string | null>) => {
    if (picked.length < options.length) {
      for (const next of options[picked.length]) visit([...picked, next])
      return
    }
    const used = new Set<string>()
    const totals = new Map<string, number>()
    const score: [number, number, number] = [0, 0, 0]
    for (const [i, seat] of input.seats.entries()) {
      const person = picked[i]
      if (seat.locked && person !== seat.published) return
      for (const action of operations) {
        if (action.kind === 'assign' && seat.id === action.seatId && action.staffId !== person) return
        if (action.kind === 'decline' && seat.blockId === action.blockId && action.staffId === person) return
      }
      if (person === null) score[seat.critical ? 0 : 1]++
      else {
        const key = `${person}/${seat.blockId}`
        const total = (totals.get(person) ?? 0) + 1
        if (used.has(key) || total > input.staff.find(item => item.id === person)!.maxShifts) return
        totals.set(person, total)
        used.add(key)
      }
      if (seat.published !== person) score[2]++
    }
    const decisive = optimum && score.findIndex((value, index) => value !== optimum![index])
    if (!optimum || (decisive !== null && decisive !== -1 && score[decisive] < optimum[decisive])) optimum = score
  }
  visit([])
  return optimum
}

test('1,024 seeded rosters including random locks agree with enumeration for 31,744 base, single, and joint queries', () => {
  const cases = process.env.ROSTERDELTA_MUTATION_SAMPLE === '1' ? 16 : 1024
  let locked = 0
  let count = 0
  for (let seed = 1; seed <= cases; seed++) {
    const roster = smallRoster(seed)
    locked += Number(roster.seats.some(seat => seat.locked))
    const engine = new Engine(roster)
    const usedBySeat = new Map(roster.seats.map(seat => [seat.id, engine.choices(seat.id)]))
    const conditions: (Condition | null)[] = [null, ...roster.seats.flatMap(seat => roster.staff.map(person => assign(seat.id, person.id))),
      ...roster.blocks.flatMap(block => roster.staff.map(person => decline(block.id, person.id)))]
    conditions.push({ kind: 'joint', actions: [{ kind: 'decline', staffId: 'p0', blockId: roster.blocks[0].id }, { kind: 'decline', staffId: 'p1', blockId: roster.blocks[1].id }] },
      { kind: 'joint', actions: [{ kind: 'assign', seatId: roster.seats[0].id, staffId: 'p2' }, { kind: 'assign', seatId: roster.seats[1].id, staffId: 'p2' }] })
    for (const condition of conditions) {
      const expected = enumerate(roster, condition)
      const { outcome } = verify(engine.prove(condition))
      const auditResult = outcome.status === 'optimal' ? audit(roster, outcome.plan.assignments) : null
      const actual = auditResult ? [auditResult.objective.critical, auditResult.objective.regular, auditResult.objective.changed] : null
      assert.deepEqual(actual, expected, `seed ${seed}, condition ${JSON.stringify(condition)}`)
      if (condition?.kind === 'assign') {
        const choice = usedBySeat.get(condition.seatId)?.find(item => item.staffId === condition.staffId)
        if (expected !== null) assert.ok(choice, 'Every feasible candidate is listed.')
        if (choice) {
          assert.deepEqual(choice.objective, auditResult?.objective ?? null)
          assert.equal(choice.delta, outcome.status === 'optimal' ? outcome.delta : null)
        }
      }
      count++
    }
  }
  assert.equal(count, 31 * cases)
  assert.ok(locked >= cases * 0.3, `${locked} rosters included valid locks`)
})

test('CLI streams a proof into the verifier and accepts no false claim', () => {
  const args = ['src/cli.ts', 'assign', 'cases/showcase.json', 'audio-lead', 'chen']
  const produced = spawnSync(process.execPath, args, { encoding: 'utf8' })
  assert.equal(produced.status, 0, produced.stderr)
  const check = spawnSync(process.execPath, ['src/cli.ts', 'verify', '-'], { encoding: 'utf8', input: produced.stdout })
  assert.equal(check.status, 0, check.stderr)
  assert.equal(JSON.parse(check.stdout).outcome.plan.objective.changed, 3)
  const proof = JSON.parse(produced.stdout)
  proof.outcome.plan.cost = -1
  assert.equal(spawnSync(process.execPath, ['src/cli.ts', 'verify', '-'], { input: JSON.stringify(proof) }).status, 1)
})
