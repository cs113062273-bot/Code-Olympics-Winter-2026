import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { checkRoster } from '../src/check-roster.ts'
import { limits, parseCondition, parseRoster } from '../src/domain.ts'
import type { AtomicCondition, Roster } from '../src/domain.ts'
import type { Proof } from '../src/engine.ts'
import { Engine } from '../src/engine.ts'
import { explainExchange } from '../src/exchange.ts'
import { verify } from '../src/verify.ts'
import { constrainedRoster, denseRoster } from '../scripts/dense-roster.ts'

const mutationSample = process.env.ROSTERDELTA_MUTATION_SAMPLE === '1'
function fixture(name: string): Roster {
  return parseRoster(JSON.parse(readFileSync(new URL(`../cases/${name}.json`, import.meta.url), 'utf8')))
}
const force = (seatId: string, staffId: string): AtomicCondition => ({ kind: 'assign', seatId, staffId })
const refuse = (blockId: string, staffId: string): AtomicCondition => ({ kind: 'decline', blockId, staffId })

test('grouped decisions share their constraints and check either a joint flow or real infeasibility', () => {
  const engine = new Engine(fixture('showcase'))
  const result = engine.prove({ kind: 'joint', actions: [refuse('doors', 'bo'), refuse('doors', 'chen')] })
  assert.equal(result.witness.kind, 'joint-flow')
  assert.equal(result.outcome.status, 'optimal')
  assert.equal(result.outcome.plan.objective.critical, 1)
  assert.deepEqual(verify(result).outcome, result.outcome)
  assert.ok(verify(result).edgesChecked > verify(engine.prove(null)).edgesChecked)
  const forbidden = engine.prove({ kind: 'joint', actions: [force('audio-lead', 'bo'), refuse('doors', 'bo')] })
  assert.equal(forbidden.witness.kind, 'joint-cut')
  assert.equal(verify(forbidden).outcome.status, 'impossible')
  const conflicting = engine.prove({ kind: 'joint', actions: [force('audio-lead', 'bo'), force('audio-lead', 'chen')] })
  assert.equal(verify(conflicting).proofKind, 'joint-rule')
  const locked = engine.prove({ kind: 'joint', actions: [refuse('doors', 'liv'), refuse('doors', 'bo')] })
  assert.equal(verify(locked).proofKind, 'joint-rule')
  assert.equal(engine.backups('doors')[0].staffId, 'liv')
  assert.equal(engine.backups('doors')[0].blocked, true)
  assert.throws(() => parseCondition({ kind: 'joint', actions: [refuse('doors', 'bo')] }, engine.roster), /at least two/)
  assert.throws(() => parseCondition({ kind: 'joint', actions: [refuse('doors', 'bo'), refuse('doors', 'bo')] }, engine.roster), /duplicate/)
})

test('certificate exchange identifies work released from another block because of a shift cap', () => {
  const engine = new Engine(fixture('cross-block'))
  const proof = engine.prove(force('audio', 'ari'))
  assert.deepEqual(engine.resolveFresh(force('audio', 'ari')), proof.outcome)
  const exchange = explainExchange(proof)
  assert.deepEqual(new Set(exchange.flatMap(step => 'blockId' in step ? [step.blockId] : [])), new Set(['morning', 'evening']))
  assert.ok(exchange.some(step => step.staffId === 'ari' && 'blockId' in step && step.blockId === 'evening' && step.direction === 'remove'))
  assert.deepEqual(explainExchange(engine.prove(null)), [])
})

test('renaming IDs, reordering input, and tightening constraints obey objective invariants', () => {
  for (const name of ['showcase', 'tie', 'bottleneck', 'cross-block']) {
    const roster = fixture(name)
    const base = new Engine(roster)
    const mapped = structuredClone(roster)
    mapped.staff.reverse().forEach(person => { person.id = `x-${person.id}`; person.skills.reverse(); person.blocks.reverse() })
    mapped.seats.reverse().forEach(seat => { if (seat.published) seat.published = `x-${seat.published}` })
    mapped.absences.reverse().forEach(absence => { absence.staffId = `x-${absence.staffId}` })
    mapped.blocks.reverse()
    assert.deepEqual(new Engine(mapped).plan.objective, base.plan.objective)
    for (const backup of base.backups()) {
      if (backup.blocked) continue
      const action = refuse(backup.blockId, backup.staffId)
      const restricted = base.prove(action)
      const fresh = base.resolveFresh(action)
      assert.equal(restricted.outcome.status, 'optimal')
      assert.equal(fresh.status, 'optimal')
      assert.ok(restricted.outcome.delta >= 0)
      assert.deepEqual(restricted.outcome.plan.objective, fresh.plan.objective)
    }
  }
})

test('independent roster checker rejects locks, qualifications, availability, collisions, caps and false conditions', () => {
  const roster = fixture('cross-block')
  assert.throws(() => checkRoster(roster, ['ari'], null), /cover every/)
  assert.throws(() => checkRoster(roster, ['chen', 'ari'], null), /unqualified/)
  assert.throws(() => checkRoster(roster, ['ari', 'ari'], null), /shift cap/)
  assert.throws(() => checkRoster(roster, ['bo', 'ari'], force('audio', 'ari')), /requested assignment/)
  assert.throws(() => checkRoster(roster, ['bo', 'ari'], refuse('evening', 'ari')), /declining/)
  roster.absences.push({ staffId: 'bo', blockId: 'morning' })
  assert.throws(() => checkRoster(roster, ['bo', 'ari'], null), /unavailable/)
  roster.seats[0].locked = true
  assert.throws(() => checkRoster(roster, ['ari', 'chen'], null), /changed locked/)
  roster.seats[0].locked = false
  roster.seats[1].blockId = 'morning'
  assert.throws(() => checkRoster(roster, ['ari', 'ari'], null), /double-books/)
})

test('1,200 correlated proof mutations cannot alter a certified decision', () => {
  const engine = new Engine(fixture('showcase'))
  const originals = [engine.prove(force('audio-lead', 'chen')), engine.prove({ kind: 'joint', actions: [refuse('doors', 'bo'), refuse('doors', 'chen')] })]
  const operations: Array<(proof: Proof, index: number) => void> = [
    (proof, index) => { proof.base.flow[index % proof.base.flow.length] += 2 },
    (proof, index) => { proof.base.potential[index % proof.base.potential.length] += 10 ** 13 },
    (proof, index) => { if (proof.outcome.status === 'optimal') proof.outcome.plan.cost += index + 1 },
    (proof, index) => { if (proof.outcome.status === 'optimal') proof.outcome.plan.assignments[index % proof.roster.seats.length] = `forged-${index}` },
    (proof, index) => { if (proof.witness.kind === 'path') proof.witness.arcs[index % proof.witness.arcs.length] = -1;
      if (proof.witness.kind === 'joint-flow') proof.witness.solution.flow[index % proof.witness.solution.flow.length] += 3 },
    (proof, index) => { if (proof.outcome.status === 'optimal') { proof.outcome.plan.objective.changed += index + 1; proof.outcome.delta += index + 1 } },
  ]
  const cases = mutationSample ? operations.length * 2 : 1200
  for (let index = 0; index < cases; index++) {
    const proof = structuredClone(originals[index % 2])
    operations[Math.floor(index / 2) % operations.length](proof, index)
    assert.throws(() => verify(proof))
  }
  const cutProof = engine.prove({ kind: 'joint', actions: [force('audio-lead', 'bo'), refuse('doors', 'bo')] })
  assert.equal(cutProof.witness.kind, 'joint-cut')
  cutProof.witness.reachable = [0, 1]
  assert.throws(() => verify(cutProof), /separate/)
})

test('12,000 malformed roster inputs fail safely throughout the model contract', () => {
  const valid = fixture('cross-block')
  const variants: Array<(raw: Roster, i: number) => unknown> = [
    (_raw, i) => i, (_raw, i) => [i], (_raw, i) => `invalid-${i}`,
    (raw, i) => ({ ...raw, version: i + 2 }), (raw, i) => ({ ...raw, title: 'x'.repeat(121) + i }),
    (raw, i) => ({ ...raw, blocks: [{ ...raw.blocks[0], start: `unparseable-${i}` }] }),
    (raw, i) => ({ ...raw, blocks: [{ ...raw.blocks[0], end: raw.blocks[0].start, label: `time-${i}` }] }),
    (raw, i) => { raw.blocks[1].id = raw.blocks[0].id; raw.title = `case ${i}`; return raw },
    (raw, i) => { raw.staff[0].id = `invalid/${i}`; return raw },
    (raw, i) => { raw.staff[0].blocks = [`missing-${i}`]; return raw },
    (raw, i) => { raw.staff[0].skills = [`role-${i}`, `role-${i}`]; return raw },
    (raw, i) => { raw.staff[0].maxShifts = i + 3; return raw },
    (raw, i) => { raw.seats[0].published = `missing-${i}`; return raw },
    (raw, i) => { raw.seats[0].blockId = `missing-${i}`; return raw },
    (raw, i) => { raw.seats[0].published = null; raw.seats[0].locked = true; raw.title = `case ${i}`; return raw },
    (raw, i) => ({ ...raw, seats: [{ ...raw.seats[0], critical: i }] }),
    (raw, i) => ({ ...raw, absences: [{ staffId: `missing-${i}`, blockId: 'morning' }] }),
    (raw, i) => ({ ...raw, staff: Array(limits.staff + 1).fill(i) }),
    (raw, i) => { raw.seats[1].id = raw.seats[0].id; raw.title = `case ${i}`; return raw },
    (raw, i) => { raw.absences = Array(2).fill({ staffId: 'bo', blockId: 'morning' }); raw.title = `case ${i}`; return raw },
  ]
  for (let i = 0; i < (mutationSample ? variants.length : 12_000); i++) {
    const input = variants[i % variants.length](structuredClone(valid), i)
    assert.throws(() => parseRoster(input), { name: 'Error' })
  }
})

test('maximum dense model handles 300 staff, 24 blocks and 500 seats, including backups and joint conditions', { skip: mutationSample }, () => {
  const begin = performance.now()
  const engine = new Engine(denseRoster())
  const solved = performance.now()
  assert.deepEqual(engine.plan.objective, { critical: 0, regular: 0, changed: 0 })
  assert.equal(engine.choices('s0').length, 300)
  const shortlist = performance.now()
  const proof = engine.prove(force('s0', 'p1'))
  const checked = verify(proof)
  assert.equal(checked.outcome.status, 'optimal')
  assert.equal(checked.outcome.plan.objective.changed, 2)
  assert.ok(checked.edgesChecked >= 150_000)
  const proved = performance.now()
  const backups = engine.backups('b0')
  assert.equal(backups.length, engine.roster.seats.filter(seat => seat.blockId === 'b0').length)
  assert.ok(backups.every(backup => backup.blocked === false && backup.delta === 1))
  const covered = performance.now()
  const joint = engine.prove({ kind: 'joint', actions: [refuse('b0', 'p0'), refuse('b0', 'p1'), force('s1', 'p0')] })
  assert.equal(joint.witness.kind, 'joint-flow')
  assert.deepEqual(verify(joint).outcome, joint.outcome)
  assert.equal(joint.outcome.status, 'optimal')
  assert.equal(joint.outcome.plan.assignments[1], 'p0')
  assert.ok(!joint.outcome.plan.assignments.some((staffId, index) => engine.roster.seats[index].blockId === 'b0' && ['p0', 'p1'].includes(staffId!)))
  const jointDone = performance.now()
  const ms = (from: number, to: number) => `${(to - from).toFixed(1)} ms`
  console.log(`Maximum dense: ${checked.edgesChecked} edges, base ${ms(begin, solved)}, shortlist ${ms(solved, shortlist)}, proof ${Buffer.byteLength(JSON.stringify(proof))} bytes in ${ms(shortlist, proved)}, ${backups.length} backups ${ms(proved, covered)}, joint ${ms(covered, jointDone)}`)
})

test('constrained maximum roster agrees with fresh re-solves under sparse skills, locks, caps and absences', { skip: mutationSample }, () => {
  const input = constrainedRoster(7)
  const begin = performance.now()
  const engine = new Engine(input)
  const solved = performance.now()
  assert.equal(input.seats.length, 500)
  assert.ok(input.seats.filter(seat => seat.locked).length >= 20)
  assert.equal(verify(engine.prove(null)).outcome.status, 'optimal')
  assert.equal(checkRoster(input, engine.plan.assignments, null).cost, engine.plan.cost)
  let seed = 11, agreed = 0, impossible = 0
  const rng = (n: number): number => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed % n }
  for (let index = 0; index < 40; index++) {
    const seat: Roster['seats'][number] = input.seats[rng(input.seats.length)]
    const condition: AtomicCondition = index % 2
      ? force(seat.id, input.staff[rng(input.staff.length)].id)
      : refuse(seat.blockId, engine.plan.assignments[input.seats.indexOf(seat)] ?? input.staff[rng(input.staff.length)].id)
    const proof = engine.prove(condition)
    const checked = verify(proof)
    assert.deepEqual(checked.outcome, proof.outcome)
    const fresh = engine.resolveFresh(condition)
    assert.equal(proof.outcome.status, fresh.status, JSON.stringify(condition))
    if (proof.outcome.status === 'optimal' && fresh.status === 'optimal') assert.equal(proof.outcome.delta, fresh.delta)
    else impossible++
    agreed++
  }
  const queried = performance.now()
  const backups = engine.backups(input.blocks[0].id)
  const firstFeasible = backups.findIndex(backup => !backup.blocked)
  assert.ok(backups.slice(firstFeasible < 0 ? backups.length : firstFeasible).every(backup => !backup.blocked))
  const decline = backups.filter(backup => !backup.blocked).slice(0, 2)
  const joint = engine.prove({ kind: 'joint', actions: decline.map(backup => refuse(backup.blockId, backup.staffId)) })
  assert.deepEqual(verify(joint).outcome, joint.outcome)
  const done = performance.now()
  assert.ok(impossible > 0 && impossible < agreed)
  console.log(`Constrained maximum: base ${(solved - begin).toFixed(1)} ms, ${agreed} residual answers equal fresh re-solves (${impossible} infeasible) in ${(queried - solved).toFixed(1)} ms, ${backups.length} backups and a checked joint scenario in ${(done - queried).toFixed(1)} ms`)
})
