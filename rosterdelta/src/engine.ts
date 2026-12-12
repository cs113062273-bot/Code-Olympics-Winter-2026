import { check, parseCondition, parseRoster } from './domain.ts'
import type { AtomicCondition, Condition, Objective, Plan, Roster } from './domain.ts'
import { push, shortestPaths, solveConstrainedGraph, solveGraph, tracePath } from './flow.ts'
import { arcAt, buildGraph, extractPlan, resolve, restrictGraph, topology, unreachableReason } from './network.ts'
import type { Base, Graph } from './network.ts'

export type Outcome =
  | { status: 'optimal'; plan: Plan; delta: number }
  | { status: 'impossible'; reason: string }

export type Witness =
  | { kind: 'base' | 'rule' }
  | { kind: 'path'; arcs: number[]; distance: Array<number | null> }
  | { kind: 'cut'; reachable: number[] }
  | { kind: 'joint-rule' }
  | { kind: 'joint-flow'; solution: Base }
  | { kind: 'joint-cut'; reachable: number[] }

export interface Proof {
  format: 'rosterdelta-proof-v1'; roster: Roster; base: Base
  condition: Condition | null; outcome: Outcome; witness: Witness
}

export interface Choice { staffId: string; objective: Objective | null; delta: number | null }
export interface Backup extends Choice { blockId: string; blocked: boolean }

export function objectiveFromCost(cost: number, seats: number): Objective {
  const radix = seats + 1
  return { critical: Math.floor(cost / radix ** 2), regular: Math.floor(cost / radix) % radix, changed: cost % radix }
}

export class Engine {
  readonly roster: Roster
  readonly plan: Plan
  private graph: Graph
  private adjacent: number[][]
  private base: Base
  private paths = new Map<number, ReturnType<typeof shortestPaths>>()

  constructor(input: unknown) {
    this.roster = parseRoster(input)
    this.graph = buildGraph(this.roster)
    this.adjacent = topology(this.graph)
    this.base = solveGraph(this.graph, this.adjacent)
    this.plan = extractPlan(this.roster, this.graph, this.base.flow)
  }

  // Stryker disable all: the cache policy changes runtime only. Every cached tree is exact for the same base.
  private tree(source: number) {
    const cached = this.paths.get(source)
    if (cached) {
      this.paths.delete(source)
      this.paths.set(source, cached)
      return cached
    }
    const result = shortestPaths(this.graph, this.adjacent, this.base, source)
    this.paths.set(source, result)
    if (this.paths.size > 48) this.paths.delete(this.paths.keys().next().value!)
    return result
  }
  // Stryker restore all

  private query(condition: AtomicCondition | null) {
    const constraint = resolve(this.graph, this.roster, this.base, condition)
    if (constraint.status !== 'residual') return constraint
    const arc = arcAt(this.graph, this.base.flow, this.base.potential, constraint.arcId)
    // Stryker disable next-line StringLiteral: resolve() returns only arcs with residual room.
    check(arc, 'The requested change has no residual edge.')
    const tree = this.tree(arc.to)
    const delta = arc.weight + tree.distance[arc.from]
    return { status: 'route' as const, arc, tree, delta }
  }

  private describe(condition: AtomicCondition): Pick<Choice, 'objective' | 'delta'> {
    const answer = this.query(condition)
    if (answer.status === 'blocked') return { objective: null, delta: null }
    if (answer.status === 'satisfied') return { objective: this.plan.objective, delta: 0 }
    if (!Number.isFinite(answer.delta)) return { objective: null, delta: null }
    return { objective: objectiveFromCost(this.plan.cost + answer.delta, this.roster.seats.length), delta: answer.delta }
  }

  choices(seatId: string): Choice[] {
    const index = this.roster.seats.findIndex(seat => seat.id === seatId)
    check(index >= 0, `Unknown seat ${seatId}.`)
    const seat = this.roster.seats[index]
    const people = seat.locked ? [seat.published!] : this.graph.options[index].map(option => option.staffId)
    return people.map(staffId => ({ staffId, ...this.describe({ kind: 'assign', seatId, staffId }) }))
      .sort((a, b) => (a.delta ?? Infinity) - (b.delta ?? Infinity))
  }

  backups(blockId?: string): Backup[] {
    const affected = this.roster.seats.flatMap((seat, index) => {
      const staffId = this.plan.assignments[index]
      if (!staffId || (blockId !== undefined && seat.blockId !== blockId)) return []
      const result = this.describe({ kind: 'decline', staffId, blockId: seat.blockId })
      return [{ staffId, blockId: seat.blockId, ...result, blocked: result.objective === null }]
    })
    return affected.sort((a, b) => {
      return Number(b.blocked) - Number(a.blocked) || (b.delta ?? 0) - (a.delta ?? 0)
    })
  }

  private solveAll(actions: AtomicCondition[]): Pick<Proof, 'outcome' | 'witness'> {
    const result = restrictGraph(this.roster, this.graph, this.base, actions)
    if ('reason' in result) return { outcome: { status: 'impossible', reason: result.reason }, witness: { kind: 'joint-rule' } }
    const { graph } = result
    const solution = solveConstrainedGraph(graph, topology(graph))
    if ('reachable' in solution) {
      return { outcome: { status: 'impossible', reason: unreachableReason }, witness: { kind: 'joint-cut', reachable: solution.reachable } }
    }
    const plan = extractPlan(this.roster, graph, solution.base.flow)
    return { outcome: { status: 'optimal', plan, delta: plan.cost - this.plan.cost }, witness: { kind: 'joint-flow', solution: solution.base } }
  }

  /** Exact reference for experiments. It deliberately bypasses all residual-query reuse. */
  resolveFresh(condition: AtomicCondition): Outcome {
    return this.solveAll([condition]).outcome
  }

  prove(input: Condition | null): Proof {
    const condition = parseCondition(input, this.roster)
    const header = { format: 'rosterdelta-proof-v1' as const, roster: this.roster, base: this.base, condition }
    if (condition?.kind === 'joint') return { ...header, ...this.solveAll(condition.actions) }
    const answer = this.query(condition)
    if (answer.status === 'blocked') {
      return { ...header, outcome: { status: 'impossible', reason: answer.reason }, witness: { kind: 'rule' } }
    }
    if (answer.status === 'satisfied') {
      return { ...header, outcome: { status: 'optimal', plan: this.plan, delta: 0 }, witness: { kind: 'base' } }
    }
    const { arc, tree, delta } = answer
    if (!Number.isFinite(delta)) {
      const reachable = tree.distance.flatMap((value, node) => Number.isFinite(value) ? [node] : [])
      return { ...header, outcome: { status: 'impossible', reason: unreachableReason }, witness: { kind: 'cut', reachable } }
    }
    const arcs = [arc.id, ...tracePath(this.graph, tree.prior, arc.to, arc.from)]
    const changed = [...this.base.flow]
    push(changed, arcs)
    const plan = extractPlan(this.roster, this.graph, changed)
    return {
      ...header, outcome: { status: 'optimal', plan, delta },
      witness: { kind: 'path', arcs, distance: tree.distance.map(value => Number.isFinite(value) ? value : null) },
    }
  }
}
