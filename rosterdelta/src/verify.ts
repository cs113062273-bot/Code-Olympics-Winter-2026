import { check, parseCondition, parseRoster, record } from './domain.ts'
import type { Condition, Plan, Roster } from './domain.ts'
import { checkRoster } from './check-roster.ts'
import { arcAt, buildGraph, resolve, restrictGraph, unreachableReason } from './network.ts'
import type { Base, Graph } from './network.ts'
import type { Outcome } from './engine.ts'

function numbers(value: unknown, length: number, name: string): number[] {
  check(Array.isArray(value) && value.length === length && value.every(item => Number.isSafeInteger(item) && Math.abs(item) <= 1e12), `${name} must contain ${length} bounded integers.`)
  return value
}

function flowCost(graph: Graph, flow: number[]): number {
  const balance = Array(graph.nodes).fill(0)
  let cost = 0
  graph.edges.forEach((edge, index) => {
    const units = flow[index]
    check(units >= 0 && units <= edge.capacity, `Flow on edge ${index} exceeds its bounds.`)
    balance[edge.from] -= units
    balance[edge.to] += units
    cost += edge.cost * units
  })
  check(balance.every((value, node) => value === (node === 0 ? -graph.units : node === graph.sink ? graph.units : 0)), 'Flow does not balance.')
  return cost
}

function visitResidual(graph: Graph, base: Base, visit: (from: number, to: number, weight: number) => void) {
  // Stryker disable next-line EqualityOperator: arcAt returns undefined for the identifier just past the last arc.
  for (let index = 0; index < 2 * graph.edges.length; index++) {
    const arc = arcAt(graph, base.flow, base.potential, index)
    if (arc) visit(arc.from, arc.to, arc.weight)
  }
}

function decode(roster: Roster, graph: Graph, flow: number[], condition: Condition | null): Plan {
  const assignments = roster.seats.map((seat, index) => seat.locked ? seat.published
    : graph.options[index].find(option => flow[option.edge] === 1)?.staffId ?? null)
  return checkRoster(roster, assignments, condition)
}

function readBase(value: unknown, graph: Graph, name: string): Base {
  const raw = record(value, name)
  return { flow: numbers(raw.flow, graph.edges.length, 'Flow'), potential: numbers(raw.potential, graph.nodes, 'Potential') }
}

function checkOptimal(roster: Roster, graph: Graph, base: Base, condition: Condition | null): Plan {
  const cost = flowCost(graph, base.flow)
  visitResidual(graph, base, (_from, _to, weight) => check(weight >= 0, 'A residual edge has negative reduced cost.'))
  const plan = decode(roster, graph, base.flow, condition)
  // Stryker disable next-line all: cross-implementation guard; graph costs and checkRoster agree unless one implementation is wrong.
  check(plan.cost === cost, 'Flow and domain objective disagree.')
  return plan
}

function cutVertices(value: unknown, graph: Graph): Set<number> {
  check(Array.isArray(value) && value.every(node => Number.isInteger(node) && node >= 0 && node < graph.nodes) && new Set(value).size === value.length, 'Invalid cut vertices.')
  return new Set(value)
}

function verifyJoint(roster: Roster, graph: Graph, base: Base, condition: Extract<Condition, { kind: 'joint' }>, witness: Record<string, unknown>, baseCost: number) {
  const restricted = restrictGraph(roster, graph, base, condition.actions)
  if ('reason' in restricted) {
    check(witness.kind === 'joint-rule', 'Joint conditions are blocked by a roster rule.')
    return { outcome: { status: 'impossible', reason: restricted.reason } as Outcome, additionalEdges: 0 }
  }
  const constrained = restricted.graph
  let outcome: Outcome
  if (witness.kind === 'joint-cut') {
    const vertices = cutVertices(witness.reachable, constrained)
    check(vertices.has(0) && !vertices.has(constrained.sink), 'The joint cut must separate source and sink.')
    const capacity = constrained.edges.reduce((sum, edge) => sum + (vertices.has(edge.from) && !vertices.has(edge.to) ? edge.capacity : 0), 0)
    check(capacity < constrained.units, 'The joint cut does not rule out all required assignments.')
    outcome = { status: 'impossible', reason: unreachableReason }
  } else {
    check(witness.kind === 'joint-flow', 'Expected a joint flow or cut.')
    const plan = checkOptimal(roster, constrained, readBase(witness.solution, constrained, 'Joint solution'), condition)
    outcome = { status: 'optimal', plan, delta: plan.cost - baseCost }
  }
  return { outcome, additionalEdges: constrained.edges.length }
}

function confirmClaim(value: unknown, outcome: Outcome) {
  const claim = record(value, 'Outcome')
  check(claim.status === outcome.status, 'Outcome status contradicts the certificate.')
  if (outcome.status === 'impossible') {
    check(claim.reason === outcome.reason, 'Infeasibility explanation contradicts the certificate.')
    return
  }
  const plan = record(claim.plan, 'Claimed plan')
  const objective = record(plan.objective, 'Claimed objective')
  const actual = outcome.plan
  const assignments = plan.assignments
  check(Array.isArray(assignments) && assignments.length === actual.assignments.length && assignments.every((person, index) => person === actual.assignments[index]), 'Claimed assignments do not match the certified flow.')
  check(claim.delta === outcome.delta && plan.cost === actual.cost && objective.critical === actual.objective.critical && objective.regular === actual.objective.regular && objective.changed === actual.objective.changed, 'Claimed cost or objective does not match the certified flow.')
}

export function verify(value: unknown): { outcome: Outcome; condition: Condition | null; edgesChecked: number; proofKind: string } {
  const proof = record(value, 'Proof')
  check(proof.format === 'rosterdelta-proof-v1', 'Unsupported proof format.')
  const roster = parseRoster(proof.roster)
  const condition = parseCondition(proof.condition, roster)
  const graph = buildGraph(roster)
  const base = readBase(proof.base, graph, 'Base')
  const initial = checkOptimal(roster, graph, base, null)
  const baseCost = initial.cost
  const witness = record(proof.witness, 'Witness')
  if (condition?.kind === 'joint') {
    const { outcome, additionalEdges } = verifyJoint(roster, graph, base, condition, witness, baseCost)
    confirmClaim(proof.outcome, outcome)
    return { outcome, condition, edgesChecked: graph.edges.length + additionalEdges, proofKind: witness.kind as string }
  }
  const constraint = resolve(graph, roster, base, condition)
  let outcome: Outcome
  if (constraint.status === 'satisfied') {
    check(witness.kind === 'base', 'The condition already holds. Expected a base witness.')
    // Stryker disable next-line all: cross-implementation guard; the residual rule and checkRoster agree unless one implementation is wrong.
    checkRoster(roster, initial.assignments, condition)
    outcome = { status: 'optimal', plan: initial, delta: 0 }
  } else if (constraint.status === 'blocked') {
    check(witness.kind === 'rule', 'The condition is blocked by a roster rule.')
    outcome = { status: 'impossible', reason: constraint.reason }
  } else {
    const arc = arcAt(graph, base.flow, base.potential, constraint.arcId)
    // Stryker disable next-line StringLiteral: resolve() returns only arcs with residual room.
    check(arc, 'The condition edge is unavailable.')
    if (witness.kind === 'cut') {
      const vertices = cutVertices(witness.reachable, graph)
      check(vertices.has(arc.to) && !vertices.has(arc.from), 'The cut does not separate the two endpoints.')
      visitResidual(graph, base, (from, to) => check(!vertices.has(from) || vertices.has(to), 'A residual edge crosses the claimed cut.'))
      outcome = { status: 'impossible', reason: unreachableReason }
    } else {
      check(witness.kind === 'path', 'Expected a residual path or a cut.')
      const { arcs, distance } = witness
      // Length needs no separate bound: a simple cycle that returns to its start has 2 to graph.nodes arcs.
      check(Array.isArray(arcs) && arcs[0] === arc.id, 'The path must start with the condition edge.')
      check(Array.isArray(distance) && distance.length === graph.nodes && distance.every(item => item === null || (Number.isSafeInteger(item) && item >= 0 && item <= 1e12)), 'Invalid shortest-path labels.')
      check(distance[arc.to] === 0 && distance[arc.from] !== null, 'Missing endpoint distance labels.')
      visitResidual(graph, base, (from, to, weight) => {
        if (distance[from] !== null) check(distance[to] !== null && distance[to] <= distance[from] + weight, 'A distance label violates its edge inequality.')
      })
      let node = arc.from
      let routeCost = 0
      const updated = [...base.flow]
      const visited = new Set([node])
      arcs.forEach((arcId, index) => {
        const step = arcAt(graph, base.flow, base.potential, arcId)
        check(step && step.from === node, 'Path contains a disconnected or unavailable edge.')
        check(index === arcs.length - 1 ? step.to === arc.from : !visited.has(step.to), 'Path must close one simple residual cycle.')
        visited.add(step.to)
        updated[Math.floor(arcId / 2)] += arcId % 2 === 0 ? 1 : -1
        routeCost += step.weight
        node = step.to
      })
      check(routeCost === arc.weight + distance[arc.from], 'The cycle does not attain the shortest-path bound.')
      // Reduced costs telescope around a cycle, so routeCost is exactly the change in flow cost.
      const cost = flowCost(graph, updated)
      const plan = decode(roster, graph, updated, condition)
      // Stryker disable next-line all: cross-implementation guard; graph costs and checkRoster agree unless one implementation is wrong.
      check(plan.cost === cost, 'Route cost does not agree with the repaired roster.')
      outcome = { status: 'optimal', plan, delta: routeCost }
    }
  }
  confirmClaim(proof.outcome, outcome)
  return { outcome, condition, edgesChecked: graph.edges.length, proofKind: witness.kind as string }
}
