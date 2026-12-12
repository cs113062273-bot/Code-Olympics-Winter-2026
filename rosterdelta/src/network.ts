import { audit, pair } from './domain.ts'
import type { AtomicCondition, Roster } from './domain.ts'

export type ExchangeEdge = { type: 'quota'; staffId: string } | { type: 'seat'; seatIndex: number; staffId: string | null }
export interface Edge { from: number; to: number; capacity: number; cost: number; exchange?: ExchangeEdge }
export interface Graph {
  edges: Edge[]; nodes: number; units: number; sink: number
  assignmentEdges: Map<string, number>; blockEdges: Map<string, number>
  options: Array<Array<{ staffId: string; edge: number }>>
}
export interface Base { flow: number[]; potential: number[] }
export interface ResidualArc { from: number; to: number; id: number; weight: number }
export const unreachableReason = 'This choice has no feasible roster under the current locks, availability and limits.'

interface Restrictions { forced: Map<string, string>; declined: Set<string> }

export function buildGraph(roster: Roster, restrictions?: Restrictions): Graph {
  const edges: Edge[] = []
  const assignmentEdges = new Map<string, number>()
  const blockEdges = new Map<string, number>()
  const people = new Map<number, number>()
  const fixedBlocks = new Set<string>()
  const fixedCounts = new Map<string, number>()
  const absent = new Set(roster.absences.map(item => pair(item.staffId, item.blockId)))
  let nodes = 2
  let units = 0
  const sink = 1
  const radix = roster.seats.length + 1
  function edge(from: number, to: number, capacity: number, cost: number, exchange?: ExchangeEdge): number {
    const index = edges.length
    edges.push({ from, to, capacity, cost, exchange })
    return index
  }
  for (const seat of roster.seats) {
    if (!seat.locked || seat.published === null) continue
    fixedBlocks.add(pair(seat.published, seat.blockId))
    fixedCounts.set(seat.published, (fixedCounts.get(seat.published) ?? 0) + 1)
  }
  const options = roster.seats.map(() => [] as Graph['options'][number])
  roster.seats.forEach((seat, seatIndex) => {
    if (seat.locked) return
    const seatNode = nodes++
    units++
    edge(seatNode, sink, 1, 0)
    const forced = restrictions?.forced.get(seat.id)
    if (forced === undefined) edge(0, seatNode, 1, (seat.critical ? radix ** 2 : radix) + Number(seat.published !== null), { type: 'seat', seatIndex, staffId: null })
    roster.staff.forEach((person, index) => {
      const blockKey = pair(person.id, seat.blockId)
      if (!person.skills.includes(seat.skill) || !person.blocks.includes(seat.blockId) || absent.has(blockKey)) return
      if ((forced !== undefined && person.id !== forced) || restrictions?.declined.has(blockKey)) return
      let personNode = people.get(index)
      if (personNode === undefined) {
        personNode = nodes++
        people.set(index, personNode)
        edge(0, personNode, person.maxShifts - (fixedCounts.get(person.id) ?? 0), 0, { type: 'quota', staffId: person.id })
      }
      let blockEdge = blockEdges.get(blockKey)
      if (blockEdge === undefined) {
        blockEdge = edge(personNode, nodes++, Number(!fixedBlocks.has(blockKey)), 0)
        blockEdges.set(blockKey, blockEdge)
      }
      const assignmentEdge = edge(edges[blockEdge].to, seatNode, 1, Number(seat.published !== person.id), { type: 'seat', seatIndex, staffId: person.id })
      assignmentEdges.set(pair(seat.id, person.id), assignmentEdge)
      options[seatIndex].push({ staffId: person.id, edge: assignmentEdge })
    })
  })
  return { edges, nodes, units, sink, options, assignmentEdges, blockEdges }
}

export function extractPlan(roster: Roster, graph: Graph, flow: number[]) {
  return audit(roster, roster.seats.map((seat, index) => {
    if (seat.locked) return seat.published
    return graph.options[index].find(option => flow[option.edge] === 1)?.staffId ?? null
  }))
}

export function arcAt(graph: Graph, flow: number[], potential: number[], arcId: number): ResidualArc | undefined {
  if (!Number.isSafeInteger(arcId) || arcId < 0) return undefined
  const index = Math.floor(arcId / 2)
  const edge = graph.edges[index]
  if (!edge) return undefined
  const reverse = arcId % 2 === 1
  const room = reverse ? flow[index] : edge.capacity - flow[index]
  if (room <= 0) return undefined
  const from = reverse ? edge.to : edge.from
  const to = reverse ? edge.from : edge.to
  return { from, to, id: arcId, weight: (reverse ? -edge.cost : edge.cost) + potential[from] - potential[to] }
}

export function topology(graph: Graph): number[][] {
  const adjacent: number[][] = Array.from({ length: graph.nodes }, () => [])
  graph.edges.forEach((edge, index) => {
    adjacent[edge.from].push(2 * index)
    adjacent[edge.to].push(2 * index + 1)
  })
  return adjacent
}

export type Constraint = { status: 'satisfied' } | { status: 'blocked'; reason: string } | { status: 'residual'; arcId: number }

export function resolve(graph: Graph, roster: Roster, base: Base, condition: AtomicCondition | null): Constraint {
  if (condition === null) return { status: 'satisfied' }
  if (condition.kind === 'assign') {
    const seat = roster.seats.find(item => item.id === condition.seatId)!
    if (seat.locked) {
      return seat.published === condition.staffId ? { status: 'satisfied' } : { status: 'blocked', reason: `${seat.label} is locked to its published assignee.` }
    }
    const index = graph.assignmentEdges.get(pair(condition.seatId, condition.staffId))
    if (index === undefined) return { status: 'blocked', reason: `This person lacks the required skill or is unavailable for ${seat.label}.` }
    return base.flow[index] === 1 ? { status: 'satisfied' } : { status: 'residual', arcId: 2 * index }
  }
  const seat = roster.seats.find(item => item.locked && item.blockId === condition.blockId && item.published === condition.staffId)
  if (seat) return { status: 'blocked', reason: `Unlock ${seat.label} before removing its published assignee.` }
  const index = graph.blockEdges.get(pair(condition.staffId, condition.blockId))
  return index === undefined || base.flow[index] === 0 ? { status: 'satisfied' } : { status: 'residual', arcId: 2 * index + 1 }
}

export function restrictGraph(roster: Roster, graph: Graph, base: Base, actions: AtomicCondition[]): { graph: Graph } | { reason: string } {
  const forced = new Map<string, string>()
  const declined = new Set<string>()
  for (const action of actions) {
    const rule = resolve(graph, roster, base, action)
    if (rule.status === 'blocked') return { reason: rule.reason }
    if (action.kind === 'decline') {
      declined.add(pair(action.staffId, action.blockId))
    } else {
      const previous = forced.get(action.seatId)
      if (previous !== undefined && previous !== action.staffId) return { reason: `Multiple people are required in the same seat (${action.seatId}).` }
      forced.set(action.seatId, action.staffId)
    }
  }
  return { graph: buildGraph(roster, { forced, declined }) }
}
