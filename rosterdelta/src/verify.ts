import { check, parseCondition, parseRoster, record } from './domain.ts'
import type { Condition, Plan, Roster } from './domain.ts'
import { arcAt, buildGraph, extractPlan, resolve, unreachableReason } from './network.ts'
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
  for (let index = 0; index < 2 * graph.edges.length; index++) {
    const arc = arcAt(graph, base.flow, base.potential, index)
    if (arc) visit(arc.from, arc.to, arc.weight)
  }
}

function checkCondition(roster: Roster, condition: Condition | null, plan: Plan) {
  if (condition?.kind === 'assign') {
    const seatIndex = roster.seats.findIndex(seat => seat.id === condition.seatId)
    check(plan.assignments[seatIndex] === condition.staffId, 'The roster does not contain the requested assignment.')
  } else if (condition?.kind === 'decline') {
    check(roster.seats.every((seat, index) => seat.blockId !== condition.blockId || plan.assignments[index] !== condition.staffId), 'The roster still assigns the declining staff member.')
  }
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
  const rawBase = record(proof.base, 'Base')
  const base: Base = { flow: numbers(rawBase.flow, graph.edges.length, 'Flow'), potential: numbers(rawBase.potential, graph.nodes, 'Potential') }
  const baseCost = flowCost(graph, base.flow)
  visitResidual(graph, base, (_from, _to, weight) => check(weight >= 0, 'A base residual edge has negative reduced cost.'))
  const initial = extractPlan(roster, graph, base.flow)
  check(initial.cost === baseCost, 'Base flow and domain objective disagree.')

  const witness = record(proof.witness, 'Witness')
  const constraint = resolve(graph, roster, base, condition)
  let outcome: Outcome
  if (constraint.status === 'satisfied') {
    check(witness.kind === 'base', 'The condition already holds. Expected a base witness.')
    outcome = { status: 'optimal', plan: initial, delta: 0 }
  } else if (constraint.status === 'blocked') {
    check(witness.kind === 'rule', 'The condition is blocked by a roster rule.')
    outcome = { status: 'impossible', reason: constraint.reason }
  } else {
    const arc = arcAt(graph, base.flow, base.potential, constraint.arcId)
    check(arc, 'The condition edge is unavailable.')
    if (witness.kind === 'cut') {
      check(Array.isArray(witness.reachable) && witness.reachable.length <= graph.nodes && witness.reachable.every(node => Number.isInteger(node) && node >= 0 && node < graph.nodes), 'Invalid cut vertices.')
      const vertices = new Set(witness.reachable)
      check(vertices.has(arc.to) && !vertices.has(arc.from), 'The cut does not separate the two endpoints.')
      visitResidual(graph, base, (from, to) => check(!vertices.has(from) || vertices.has(to), 'A residual edge crosses the claimed cut.'))
      outcome = { status: 'impossible', reason: unreachableReason }
    } else {
      check(witness.kind === 'path', 'Expected a residual path or a cut.')
      const { arcs, distance } = witness
      check(Array.isArray(arcs) && arcs.length >= 2 && arcs.length <= graph.nodes && arcs[0] === arc.id, 'Invalid path length or leading edge.')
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
      const cost = flowCost(graph, updated)
      const plan = extractPlan(roster, graph, updated)
      check(plan.cost === cost && cost - baseCost === routeCost, 'Route cost does not agree with the repaired roster.')
      outcome = { status: 'optimal', plan, delta: routeCost }
    }
  }
  if (outcome.status === 'optimal') checkCondition(roster, condition, outcome.plan)
  confirmClaim(proof.outcome, outcome)
  return { outcome, condition, edgesChecked: graph.edges.length, proofKind: witness.kind as string }
}
