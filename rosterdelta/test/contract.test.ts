import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { limits, parseCondition, parseRoster, record } from '../src/domain.ts'
import type { Roster } from '../src/domain.ts'
import { Engine } from '../src/engine.ts'
import type { Proof } from '../src/engine.ts'
import { arcAt, buildGraph } from '../src/network.ts'
import { verify } from '../src/verify.ts'

const example = (name = 'cross-block') => JSON.parse(readFileSync(new URL(`../cases/${name}.json`, import.meta.url), 'utf8'))
const checkMessage = (message: string) => (error: unknown) => error instanceof Error && error.message === message

function modify(source: unknown, path: PropertyKey[], value: unknown) {
  const modified = structuredClone(source) as Record<PropertyKey, unknown>
  const target = path.slice(0, -1).reduce((item, key) => item[key] as Record<PropertyKey, unknown>, modified)
  target[path.at(-1)!] = value
  return modified
}

test('malformed roster fields identify the actual input error and keep legitimate boundaries', () => {
  const raw = example()
  const idMessage = (field: string) => `${field} must be an ID using letters, digits, underscores or hyphens.`
  const labelMessage = (field: string) => `${field} must be non-empty text up to 120 characters.`
  const listMessage = (field: string, length: number) => `${field} must be an array with at most ${length} entries.`
  const utcMessage = (field: string) => `${field} must use YYYY-MM-DDTHH:mm:ssZ.`
  const bad: Array<[PropertyKey[], unknown, string]> = [
    [['version'], '1', 'Roster version must be 1.'], [['title'], ' ', labelMessage('Roster title')],
    [['blocks'], {}, listMessage('Blocks', 24)], [['blocks', 0], null, 'Block 1 must be an object.'],
    [['blocks', 0, 'id'], 'a'.repeat(49), idMessage('Block ID')], [['blocks', 0, 'label'], '', labelMessage('Block label')],
    [['blocks', 0, 'start'], '2026/12/19', utcMessage('Block start')], [['blocks', 0, 'end'], 'end', utcMessage('Block end')],
    [['blocks', 0, 'end'], raw.blocks[0].start, 'Block morning must end after it starts.'],
    [['blocks', 0, 'start'], '2026-02-30T09:00:00Z', 'Block start is not a valid UTC instant.'],
    [['blocks', 1, 'id'], 'morning', 'Blocks contains duplicate IDs.'],
    [['blocks', 1, 'start'], '2026-12-19T11:45:00Z', 'Blocks morning and evening overlap.'],
    [['staff'], null, listMessage('Staff', 300)], [['staff', 0], [], 'Staff 1 must be an object.'],
    [['staff', 0, 'id'], '/ari', idMessage('Staff ID')], [['staff', 0, 'name'], false, labelMessage('Staff name')],
    [['staff', 0, 'blocks'], '', listMessage('Available blocks for ari', 24)], [['staff', 0, 'blocks', 0], 'morning/', idMessage('Available block')],
    [['staff', 0, 'blocks'], ['morning', 'morning'], 'Available blocks for ari contains duplicate IDs.'],
    [['staff', 0, 'blocks'], ['unknown'], 'Staff ari refers to an unknown block.'],
    [['staff', 0, 'skills'], {}, listMessage('Skills for ari', 100)], [['staff', 0, 'skills', 0], 'audio/', idMessage('Skill')],
    [['staff', 0, 'skills'], ['audio', 'audio'], 'Skills for ari contains duplicate IDs.'],
    [['staff', 0, 'maxShifts'], -1, 'Staff ari needs a maxShifts between 0 and 2.'],
    [['staff', 0, 'maxShifts'], .5, 'Staff ari needs a maxShifts between 0 and 2.'],
    [['staff', 1, 'id'], 'ari', 'Staff contains duplicate IDs.'],
    [['seats'], false, listMessage('Seats', 500)], [['seats', 0], false, 'Seat 1 must be an object.'],
    [['seats', 0, 'id'], '/', idMessage('Seat ID')], [['seats', 0, 'blockId'], '/morning', idMessage('Seat block ID')],
    [['seats', 0, 'published'], '/bo', idMessage('Published assignment')], [['seats', 0, 'locked'], 'true', 'Seat locked must be true or false.'],
    [['seats', 0, 'blockId'], 'unknown', 'Seat audio refers to an unknown block.'],
    [['seats', 0, 'published'], 'unknown', 'Seat audio refers to an unknown staff member.'],
    [['seats', 0], { ...raw.seats[0], published: null, locked: true }, 'Seat audio has no published assignee to lock.'],
    [['seats', 0, 'label'], 0, labelMessage('Seat label')], [['seats', 0, 'skill'], '/audio', idMessage('Seat skill')],
    [['seats', 0, 'critical'], 1, 'Seat critical must be true or false.'],
    [['seats', 1, 'id'], 'audio', 'Seats contains duplicate IDs.'],
    [['absences'], 'bad', listMessage('Absences', 7200)], [['absences'], [[]], 'Absence 1 must be an object.'],
    [['absences'], [{ staffId: '/bo', blockId: 'morning' }], idMessage('Absent staff ID')],
    [['absences'], [{ staffId: 'bo', blockId: '/morning' }], idMessage('Absence block ID')],
    [['absences'], [{ staffId: 'bo', blockId: 'unknown' }], 'An absence refers to unknown staff or block.'],
    [['absences'], Array(2).fill({ staffId: 'bo', blockId: 'morning' }), 'Absences contains duplicate IDs.'],
  ]
  for (const [path, value, message] of bad) assert.throws(() => parseRoster(modify(raw, path, value)), checkMessage(message), path.join('.'))
  for (const value of [null, '', 0, []]) assert.throws(() => record(value, 'Example'), checkMessage('Example must be an object.'))
  const touching = structuredClone(raw)
  touching.title = ' x '
  touching.blocks[1].start = touching.blocks[0].end
  touching.staff[0].name = 'x'.repeat(120)
  touching.staff[0].maxShifts = 0
  assert.equal(parseRoster(touching).title, 'x')
  assert.equal(parseRoster(touching).staff[0].name.length, 120)

  const min = { version: 1, title: 'Boundary', staff: [], seats: [], blocks: [], absences: [] }
  assert.deepEqual(parseRoster(min), min)
  const dense = structuredClone(min) as Roster
  dense.blocks = Array.from({ length: 24 }, (_, n) => ({ id: `b${n}`, label: `Block ${n}`, start: `2026-12-19T${String(n).padStart(2, '0')}:00:00Z`, end: `2026-12-19T${String(n).padStart(2, '0')}:30:00Z` }))
  dense.staff = Array.from({ length: 300 }, (_, n) => ({ id: `s${n}`, name: `Name ${n}`, maxShifts: 24, skills: Array.from({ length: 100 }, (_, i) => `skill${i}`), blocks: dense.blocks.map(item => item.id) }))
  dense.seats = Array.from({ length: 500 }, (_, n) => ({ id: `s${n}`, label: `Post ${n}`, blockId: 'b0', skill: 'skill0', critical: false, published: null, locked: false }))
  dense.absences = dense.staff.flatMap(person => dense.blocks.map(block => ({ staffId: person.id, blockId: block.id })))
  assert.deepEqual(parseRoster(dense), dense)
})

test('condition diagnostics and installed locks have defined failure contracts', () => {
  const roster = parseRoster(example())
  const invalid: Array<[unknown, string]> = [
    [false, 'Condition must be an object.'],
    [{ kind: 'assign', seatId: 'audio', staffId: '' }, 'Condition staff ID must be an ID using letters, digits, underscores or hyphens.'],
    [{ kind: 'assign', seatId: 'audio', staffId: 'new' }, 'Unknown staff member new.'],
    [{ kind: 'assign', seatId: '/', staffId: 'ari' }, 'Condition seat ID must be an ID using letters, digits, underscores or hyphens.'],
    [{ kind: 'assign', seatId: 'new', staffId: 'ari' }, 'Unknown seat new.'],
    [{ kind: 'move', staffId: 'ari' }, 'Condition kind must be assign or decline.'],
    [{ kind: 'decline', blockId: '/', staffId: 'ari' }, 'Condition block ID must be an ID using letters, digits, underscores or hyphens.'],
    [{ kind: 'decline', blockId: 'new', staffId: 'ari' }, 'Unknown block new.'],
    [{ kind: 'joint', actions: false }, 'Joint actions must be an array with at most 32 entries.'],
    [{ kind: 'joint', actions: [null] }, 'Joint action must be an object.'],
    [{ kind: 'joint', actions: [] }, 'Joint analysis needs at least two actions.'],
  ]
  for (const [value, message] of invalid) assert.throws(() => parseCondition(value, roster), checkMessage(message))
  assert.equal(limits.joint, 32)
  const fixed = example()
  fixed.seats[0].locked = true
  fixed.seats[0].published = 'chen'
  assert.throws(() => parseRoster(fixed), /lacks the required skill/)
  fixed.seats[0].published = 'bo'
  fixed.staff[1].blocks = []
  assert.throws(() => parseRoster(fixed), /Unlock the seat first/)
})

test('verifier rejects suboptimal feasible flows, false bounds, short cuts, and mismatched structured claims', () => {
  const engine = new Engine(example('showcase'))
  const conditional = engine.prove({ kind: 'assign', seatId: 'audio-lead', staffId: 'chen' })
  assert.equal(conditional.witness.kind, 'path')
  assert.equal(conditional.outcome.status, 'optimal')
  const outcome = conditional.outcome
  const baseline = engine.prove(null)
  const badDual = structuredClone(baseline)
  for (const arc of conditional.witness.arcs) badDual.base.flow[Math.floor(arc / 2)] += arc % 2 === 0 ? 1 : -1
  badDual.outcome = { ...outcome, delta: 0 }
  assert.throws(() => verify(badDual), checkMessage('A residual edge has negative reduced cost.'))

  const wrongInputs: Array<[PropertyKey[], unknown, string]> = [
    [['format'], 'v0', 'Unsupported proof format.'], [['base'], null, 'Base must be an object.'],
    [['base', 'flow'], [], `Flow must contain ${baseline.base.flow.length} bounded integers.`],
    [['base', 'flow', 0], .5, `Flow must contain ${baseline.base.flow.length} bounded integers.`],
    [['base', 'flow', 0], -1, 'Flow on edge 0 exceeds its bounds.'],
    [['base', 'potential'], [], `Potential must contain ${baseline.base.potential.length} bounded integers.`],
    [['witness'], null, 'Witness must be an object.'], [['witness', 'kind'], 'path', 'The condition already holds. Expected a base witness.'],
    [['outcome'], 0, 'Outcome must be an object.'], [['outcome', 'status'], 'impossible', 'Outcome status contradicts the certificate.'],
    [['outcome', 'plan'], 0, 'Claimed plan must be an object.'], [['outcome', 'plan', 'objective'], 0, 'Claimed objective must be an object.'],
    [['outcome', 'plan', 'assignments'], [], 'Claimed assignments do not match the certified flow.'],
    [['outcome', 'plan', 'objective', 'critical'], 1, 'Claimed cost or objective does not match the certified flow.'],
    [['outcome', 'plan', 'objective', 'regular'], 1, 'Claimed cost or objective does not match the certified flow.'],
  ]
  for (const [path, value, message] of wrongInputs) assert.throws(() => verify(modify(baseline, path, value)), checkMessage(message), path.join('.'))
  const unbalanced = structuredClone(baseline)
  unbalanced.base.flow[unbalanced.base.flow.indexOf(1)] = 0
  assert.throws(() => verify(unbalanced), checkMessage('Flow does not balance.'))
  const safeDual = structuredClone(baseline)
  safeDual.base.potential = safeDual.base.potential.map(value => value + 1e12 - Math.max(...baseline.base.potential))
  assert.deepEqual(verify(safeDual).outcome, baseline.outcome)

  const graph = buildGraph(conditional.roster)
  const lead = arcAt(graph, conditional.base.flow, conditional.base.potential, conditional.witness.arcs[0])!
  assert.equal(arcAt(graph, conditional.base.flow, conditional.base.potential, -.5), undefined)
  assert.equal(arcAt(graph, conditional.base.flow, conditional.base.potential, 1e6), undefined)
  const badPath: Array<[PropertyKey[], unknown, string]> = [
    [['witness', 'kind'], 'base', 'Expected a residual path or a cut.'], [['witness', 'arcs'], [], 'The path must start with the condition edge.'],
    [['witness', 'distance'], [], 'Invalid shortest-path labels.'], [['witness', 'distance', lead.to], -1, 'Invalid shortest-path labels.'],
    [['witness', 'distance', lead.to], .25, 'Invalid shortest-path labels.'], [['witness', 'distance', lead.to], 10 ** 13, 'Invalid shortest-path labels.'],
    [['witness', 'distance', lead.to], 1, 'Missing endpoint distance labels.'], [['witness', 'distance', lead.from], null, 'Missing endpoint distance labels.'],
    [['witness', 'arcs', 1], -1, 'Path contains a disconnected or unavailable edge.'],
  ]
  for (const [path, value, message] of badPath) assert.throws(() => verify(modify(conditional, path, value)), checkMessage(message), path.join('.'))
  const falseBound = engine.prove({ kind: 'decline', blockId: 'doors', staffId: 'bo' })
  assert.equal(falseBound.witness.kind, 'path')
  falseBound.witness.distance = falseBound.witness.distance.map(value => value === null ? null : 0)
  assert.throws(() => verify(falseBound), checkMessage('The cycle does not attain the shortest-path bound.'))
  const unreachable = conditional.witness.distance.findIndex((value, node) => value !== null && node !== lead.from && node !== lead.to)
  assert.throws(() => verify(modify(conditional, ['witness', 'distance', unreachable], null)), /edge inequality/)
  const disconnected = structuredClone(conditional)
  assert.equal(disconnected.witness.kind, 'path')
  disconnected.witness.arcs[1] = disconnected.witness.arcs[3]
  assert.throws(() => verify(disconnected), /disconnected/)

  const impossible = engine.prove({ kind: 'joint', actions: [{ kind: 'assign', seatId: 'audio-lead', staffId: 'bo' }, { kind: 'decline', blockId: 'doors', staffId: 'bo' }] })
  assert.equal(impossible.witness.kind, 'joint-cut')
  assert.throws(() => verify(modify(impossible, ['witness', 'reachable'], [0])), /does not rule out/)
  assert.throws(() => verify(modify(impossible, ['witness', 'reachable'], [-1, 0])), checkMessage('Invalid cut vertices.'))
  assert.throws(() => verify(modify(impossible, ['outcome', 'reason'], 'incorrect')), /explanation contradicts/)
  const joint = engine.prove({ kind: 'joint', actions: [{ kind: 'decline', staffId: 'bo', blockId: 'doors' }, { kind: 'decline', staffId: 'chen', blockId: 'doors' }] })
  assert.throws(() => verify(modify(joint, ['witness', 'kind'], 'base')), checkMessage('Expected a joint flow or cut.'))
  assert.throws(() => verify(modify(joint, ['witness', 'solution'], 0)), checkMessage('Joint solution must be an object.'))
  const rule = engine.prove({ kind: 'joint', actions: [{ kind: 'decline', staffId: 'liv', blockId: 'doors' }, { kind: 'decline', staffId: 'bo', blockId: 'doors' }] })
  assert.throws(() => verify(modify(rule, ['witness', 'kind'], 'base')), checkMessage('Joint conditions are blocked by a roster rule.'))
  const singleRule = engine.prove({ kind: 'decline', staffId: 'liv', blockId: 'doors' })
  assert.throws(() => verify(modify(singleRule, ['witness', 'kind'], 'base')), checkMessage('The condition is blocked by a roster rule.'))
  assert.ok((conditional as Proof).condition)
})
