import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { audit, parseCondition, parseRoster } from '../src/domain.ts'
import type { Roster } from '../src/domain.ts'
import { Engine } from '../src/engine.ts'
import { MinHeap, shortestPaths, tracePath } from '../src/flow.ts'
import { arcAt, buildGraph, resolve, restrictGraph, topology, unreachableReason } from '../src/network.ts'
import { verify } from '../src/verify.ts'

const raw = (name: string) => JSON.parse(readFileSync(new URL(`../cases/${name}.json`, import.meta.url), 'utf8'))
const fixture = (name: string): Roster => parseRoster(raw(name))
const exactly = (message: string) => (error: unknown) => error instanceof Error && error.message === message

test('roster parser reports oversize lists, anchored UTC instants, and grouped duplicates by name', () => {
  const input = raw('cross-block')
  assert.throws(() => parseRoster(null), exactly('Roster must be an object.'))
  assert.throws(() => parseRoster({ ...input, blocks: Array(25).fill(input.blocks[0]) }), exactly('Blocks must be an array with at most 24 entries.'))
  for (const start of ['x2026-12-19T09:00:00Z', '2026-12-19T09:00:00Zx']) {
    const shifted = structuredClone(input)
    shifted.blocks[0].start = start
    assert.throws(() => parseRoster(shifted), exactly('Block start must use YYYY-MM-DDTHH:mm:ssZ.'), start)
  }
  const roster = parseRoster(input)
  const refusal = { kind: 'decline', staffId: 'bo', blockId: 'morning' }
  assert.throws(() => parseCondition({ kind: 'joint', actions: [refusal, refusal] }, roster), exactly('Joint actions contains duplicate IDs.'))
})

test('domain audit names each broken roster rule and counts every shift', () => {
  const roster = fixture('cross-block')
  assert.deepEqual(audit(roster, ['ari', 'chen']), { assignments: ['ari', 'chen'], objective: { critical: 0, regular: 0, changed: 2 }, cost: 2 })
  assert.deepEqual(audit(roster, [null, null]).objective, { critical: 1, regular: 1, changed: 2 })
  assert.throws(() => audit(roster, []), exactly('Assignments must contain one entry per seat.'))
  assert.throws(() => audit(roster, ['zed', null]), exactly('Unknown staff member in Audio lead.'))
  assert.throws(() => audit(roster, ['ari', 'ari']), exactly('Ari Shah exceeds their shift limit.'))
  const absent = structuredClone(roster)
  absent.absences.push({ staffId: 'ari', blockId: 'morning' })
  assert.throws(() => audit(absent, ['ari', null]), exactly('Ari Shah is unavailable in Audio lead.'))
  const locked = structuredClone(roster)
  locked.seats[0].locked = true
  assert.throws(() => audit(locked, [null, 'ari']), exactly('Audio lead is locked to Bo Lin.'))
  const sameBlock = structuredClone(roster)
  sameBlock.seats[1].blockId = 'morning'
  sameBlock.staff[0].maxShifts = 2
  assert.throws(() => audit(sameBlock, ['ari', 'ari']), exactly('Ari Shah is assigned twice in the same block.'))
  const twoShifts = structuredClone(roster)
  twoShifts.staff[0].maxShifts = 2
  assert.equal(audit(twoShifts, ['ari', 'ari']).objective.changed, 1)
})

test('priority queue pops 2,000 random keys in nondecreasing order', () => {
  let seed = 7
  const heap = new MinHeap()
  const keys: number[] = []
  for (let index = 0; index < 2000; index++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    const key = seed % 97
    keys.push(key)
    heap.push([key, index])
  }
  const popped: number[] = []
  for (let entry = heap.pop(); entry; entry = heap.pop()) popped.push(entry[0])
  assert.deepEqual(popped, keys.sort((a, b) => a - b))
  assert.equal(heap.pop(), undefined)
})

test('residual paths, rule diagnostics and arc identifiers fail precisely', () => {
  const engine = new Engine(fixture('showcase'))
  const roster = engine.roster
  const base = engine.prove(null).base
  const graph = buildGraph(roster)
  const start = arcAt(graph, base.flow, base.potential, 2 * graph.assignmentEdges.get('audio-lead/chen')!)!.to
  const tree = shortestPaths(graph, topology(graph), base, start)
  const unreachable = tree.distance.findIndex(value => !Number.isFinite(value))
  assert.ok(unreachable >= 0)
  assert.throws(() => tracePath(graph, tree.prior, start, unreachable), exactly('No path between these residual vertices.'))
  const forward = 2 * graph.assignmentEdges.get('audio-lead/chen')!
  assert.ok(arcAt(graph, base.flow, base.potential, forward))
  assert.equal(arcAt(graph, base.flow, base.potential, forward + 0.5), undefined)
  // A predecessor cycle cannot come from Dijkstra, but tracePath must still stop on one.
  const loop = Array<number>(graph.nodes).fill(-1)
  const { from, to } = graph.edges[forward / 2]
  loop[to] = forward
  loop[from] = forward + 1
  assert.throws(() => tracePath(graph, loop, graph.sink, to), exactly('No path between these residual vertices.'))
  assert.equal(arcAt(graph, base.flow, base.potential, -2), undefined)
  assert.deepEqual(resolve(graph, roster, base, { kind: 'assign', seatId: 'lighting', staffId: 'bo' }), { status: 'blocked', reason: 'Lighting booth is locked to its published assignee.' })
  assert.deepEqual(resolve(graph, roster, base, { kind: 'assign', seatId: 'audio-lead', staffId: 'kit' }), { status: 'blocked', reason: 'This person lacks the required skill or is unavailable for Audio lead.' })
  assert.deepEqual(resolve(graph, roster, base, { kind: 'decline', blockId: 'doors', staffId: 'liv' }), { status: 'blocked', reason: 'Unlock Lighting booth before removing its published assignee.' })
  assert.deepEqual(restrictGraph(roster, graph, base, [{ kind: 'assign', seatId: 'audio-lead', staffId: 'bo' }, { kind: 'assign', seatId: 'audio-lead', staffId: 'chen' }]),
    { reason: 'Multiple people are required in the same seat (audio-lead).' })
  assert.equal(unreachableReason, 'This choice has no feasible roster under the current locks, availability and limits.')
  assert.throws(() => engine.choices('nope'), exactly('Unknown seat nope.'))
})

test('replacement shortlists list every eligible person from cheapest to infeasible', () => {
  let reordered = 0
  for (const name of ['showcase', 'bottleneck', 'cross-block', 'tie']) {
    const engine = new Engine(fixture(name))
    for (const seat of engine.roster.seats) {
      const deltas = engine.choices(seat.id).map(choice => choice.delta ?? Infinity)
      assert.deepEqual(deltas, [...deltas].sort((a, b) => a - b), `${name}/${seat.id}`)
      const order = engine.choices(seat.id).map(choice => choice.staffId)
      reordered += Number(order.join() !== engine.roster.staff.map(person => person.id).filter(id => order.includes(id)).join())
    }
  }
  assert.ok(reordered > 0, 'At least one shortlist differs from roster order.')
})

test('backup risk covers every assignment by default and orders feasible losses by impact', () => {
  for (const name of ['showcase', 'bottleneck', 'cross-block', 'tie']) {
    const engine = new Engine(fixture(name))
    const backups = engine.backups()
    assert.equal(backups.length, engine.plan.assignments.filter(Boolean).length, name)
    const blocked = backups.findIndex(entry => !entry.blocked)
    assert.ok(backups.slice(blocked < 0 ? backups.length : blocked).every(entry => !entry.blocked), name)
    const deltas = backups.filter(entry => !entry.blocked).map(entry => entry.delta!)
    assert.deepEqual(deltas, [...deltas].sort((a, b) => b - a), name)
  }
  assert.ok(new Set(new Engine(fixture('showcase')).backups('doors').map(entry => entry.delta)).size > 1)
})

test('verifier rejects bounded-integer, cut, claim, label and cycle forgeries with the matching diagnosis', () => {
  const engine = new Engine(fixture('showcase'))
  const baseline = engine.prove(null)
  assert.throws(() => verify(null), exactly('Proof must be an object.'))
  const largeDual = structuredClone(baseline)
  largeDual.base.potential[0] = 1e12 + 1
  assert.throws(() => verify(largeDual), exactly(`Potential must contain ${baseline.base.potential.length} bounded integers.`))
  const changed = structuredClone(baseline)
  assert.equal(changed.outcome.status, 'optimal')
  changed.outcome.plan.objective.changed++
  assert.throws(() => verify(changed), exactly('Claimed cost or objective does not match the certified flow.'))

  const joint = engine.prove({ kind: 'joint', actions: [{ kind: 'assign', seatId: 'audio-lead', staffId: 'bo' }, { kind: 'decline', blockId: 'doors', staffId: 'bo' }] })
  assert.equal(joint.witness.kind, 'joint-cut')
  const reachable = joint.witness.reachable
  const constrained = restrictGraph(engine.roster, buildGraph(engine.roster), joint.base, joint.condition!.kind === 'joint' ? joint.condition!.actions : [])
  assert.ok('graph' in constrained)
  const nodes = constrained.graph.nodes
  const forged = (vertices: number[]) => { const copy = structuredClone(joint); if (copy.witness.kind === 'joint-cut') copy.witness.reachable = vertices; return copy }
  assert.throws(() => verify(forged([...reachable, reachable[0]])), exactly('Invalid cut vertices.'))
  assert.throws(() => verify(forged([...reachable, nodes])), exactly('Invalid cut vertices.'))
  const everythingButSink = Array.from({ length: nodes }, (_, node) => node).filter(node => node !== constrained.graph.sink)
  assert.throws(() => verify(forged(everythingButSink)), exactly('The joint cut does not rule out all required assignments.'))

  const tied = fixture('tie')
  tied.staff.find(person => person.id === 'robin')!.maxShifts = 0
  const cut = new Engine(tied).prove({ kind: 'assign', seatId: 'radio', staffId: 'robin' })
  assert.equal(cut.witness.kind, 'cut')
  const cutGraph = buildGraph(cut.roster)
  const lead = arcAt(cutGraph, cut.base.flow, cut.base.potential, 2 * cutGraph.assignmentEdges.get('radio/robin')!)!
  const withoutHead = structuredClone(cut)
  if (withoutHead.witness.kind === 'cut') withoutHead.witness.reachable = withoutHead.witness.reachable.filter(node => node !== lead.to)
  assert.throws(() => verify(withoutHead), exactly('The cut does not separate the two endpoints.'))
  const withTail = structuredClone(cut)
  if (withTail.witness.kind === 'cut') withTail.witness.reachable.push(lead.from)
  assert.throws(() => verify(withTail), exactly('The cut does not separate the two endpoints.'))

  const path = engine.prove({ kind: 'assign', seatId: 'audio-lead', staffId: 'chen' })
  assert.equal(path.witness.kind, 'path')
  const graph = buildGraph(path.roster)
  const residual = (id: number) => arcAt(graph, path.base.flow, path.base.potential, id)
  const first = residual(path.witness.arcs[0])!
  const open = structuredClone(path)
  if (open.witness.kind === 'path') open.witness.arcs.pop()
  assert.throws(() => verify(open), exactly('Path must close one simple residual cycle.'))
  const otherLead = structuredClone(path)
  if (otherLead.witness.kind === 'path') otherLead.witness.arcs[0] = otherLead.witness.arcs[1]
  assert.throws(() => verify(otherLead), exactly('The path must start with the condition edge.'))

  const boundary = structuredClone(path)
  if (boundary.witness.kind === 'path') boundary.witness.distance[boundary.witness.distance.indexOf(null)] = 1e12
  // A label at the documented 1e12 limit is valid input. This one also satisfies every residual inequality.
  assert.equal(verify(boundary).outcome.status, 'optimal')

  const inflated = structuredClone(path)
  if (inflated.witness.kind === 'path') {
    const middle = residual(inflated.witness.arcs[1])!.to
    assert.notEqual(middle, first.to)
    inflated.witness.distance[middle] = 1e12
  }
  assert.throws(() => verify(inflated), exactly('A distance label violates its edge inequality.'))

  // A zero-reduced-cost residual 2-cycle on a partially used quota edge leaves cost and flow unchanged,
  // so only the simple-cycle rule can reject a route that detours through it.
  const looped = structuredClone(path)
  assert.equal(looped.witness.kind, 'path')
  const quota = Array.from({ length: graph.edges.length }, (_, edge) => 2 * edge)
    .find(id => residual(id)?.weight === 0 && residual(id + 1)?.weight === 0 && looped.witness.kind === 'path'
      && looped.witness.arcs.some(arc => residual(arc)!.to === residual(id)!.from))
  assert.notEqual(quota, undefined)
  if (looped.witness.kind === 'path') {
    const at = looped.witness.arcs.findIndex(arc => residual(arc)!.to === residual(quota!)!.from)
    looped.witness.arcs.splice(at + 1, 0, quota!, quota! + 1)
  }
  assert.throws(() => verify(looped), exactly('Path must close one simple residual cycle.'))
})

test('shortest-path cache returns the tree of the requested source through eviction and reuse', () => {
  const blocks = ['b0', 'b1', 'b2', 'b3'].map((id, index) => ({ id, label: id, start: `2026-12-1${index}T09:00:00Z`, end: `2026-12-1${index}T17:00:00Z` }))
  const skills = ['audio', 'light', 'desk']
  const staff = Array.from({ length: 90 }, (_, index) => ({ id: `p${index}`, name: `P ${index}`, skills: [...new Set([skills[index % 3], skills[(index * 2 + 1) % 3]])],
    maxShifts: 1 + (index % 3), blocks: blocks.filter((_, block) => (index + block) % 5 !== 0).map(block => block.id) }))
  const seats = Array.from({ length: 120 }, (_, index) => ({ id: `s${index}`, label: `S ${index}`, blockId: blocks[index % 4].id, critical: index % 5 === 0,
    skill: skills[index % 3], published: index % 6 === 0 ? null : `p${(index * 11) % 90}`, locked: false }))
  const input = { version: 1, title: 'Cache', blocks, staff, seats, absences: [] }
  const reference = new Engine(input)
  const referenceCache = (reference as unknown as { paths: Map<number, unknown> }).paths
  const fresh = new Map(seats.map(seat => { referenceCache.clear(); return [seat.id, reference.choices(seat.id)] }))
  const shared = new Engine(input)
  const order = [...seats, ...seats.slice().reverse(), ...seats.filter((_, index) => index % 3 === 0)]
  for (const seat of order) assert.deepEqual(shared.choices(seat.id), fresh.get(seat.id), seat.id)
  const cache = (shared as unknown as { paths: Map<number, unknown> }).paths
  assert.equal(cache.size, 48)
  const before = [...cache.keys()]
  shared.choices(order.at(-40)!.id)
  const after = [...cache.keys()]
  assert.deepEqual(after.toSorted(), before.toSorted(), 'a cache hit must not evict')
  assert.notDeepEqual(after, before, 'a cache hit must refresh recency')
  const keys = [...cache.keys()], values = [...cache.values()]
  keys.forEach((key, index) => cache.set(key, values[(index + 1) % values.length]))
  const recent = order.slice(-12).reverse()
  assert.ok(recent.some(seat => JSON.stringify(shared.choices(seat.id)) !== JSON.stringify(fresh.get(seat.id))), 'misplaced trees must change answers')
})
