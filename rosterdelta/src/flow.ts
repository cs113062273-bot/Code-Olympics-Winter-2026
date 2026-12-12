import { check } from './domain.ts'
import { arcAt } from './network.ts'
import type { Base, Graph } from './network.ts'

type Entry = [distance: number, node: number]

class MinHeap {
  private entries: Entry[] = []

  push(entry: Entry) {
    const heap = this.entries
    let index = heap.length
    heap.push(entry)
    while (index > 0) {
      const parent = Math.floor((index - 1) / 2)
      if (heap[parent][0] <= entry[0]) break
      heap[index] = heap[parent]
      index = parent
    }
    heap[index] = entry
  }

  pop(): Entry | undefined {
    const heap = this.entries
    const root = heap[0]
    const last = heap.pop()
    if (!heap.length || !last) return root
    let index = 0
    while (2 * index + 1 < heap.length) {
      let child = 2 * index + 1
      if (child + 1 < heap.length && heap[child + 1][0] < heap[child][0]) child++
      if (heap[child][0] >= last[0]) break
      heap[index] = heap[child]
      index = child
    }
    heap[index] = last
    return root
  }
}

export function shortestPaths(graph: Graph, adjacent: number[][], base: Base, start: number, stop?: number) {
  const distance = Array<number>(graph.nodes).fill(Infinity)
  const prior = Array<number>(graph.nodes).fill(-1)
  const heap = new MinHeap()
  distance[start] = 0
  heap.push([0, start])
  for (let next = heap.pop(); next; next = heap.pop()) {
    const [weight, node] = next
    if (distance[node] !== weight) continue
    if (node === stop) break
    for (const arcId of adjacent[node]) {
      const arc = arcAt(graph, base.flow, base.potential, arcId)
      if (!arc) continue
      const total = weight + arc.weight
      if (total >= distance[arc.to]) continue
      distance[arc.to] = total
      prior[arc.to] = arcId
      heap.push([total, arc.to])
    }
  }
  return { distance, prior }
}

export function tracePath(graph: Graph, prior: number[], from: number, to: number): number[] {
  const reversed: number[] = []
  for (let node = to; node !== from;) {
    const arc = prior[node]
    check(arc >= 0 && reversed.length < graph.nodes, 'No path between these residual vertices.')
    reversed.push(arc)
    const edge = graph.edges[Math.floor(arc / 2)]
    node = arc % 2 === 0 ? edge.from : edge.to
  }
  return reversed.reverse()
}

export function push(flow: number[], arcs: number[]) {
  for (const arc of arcs) flow[Math.floor(arc / 2)] += arc % 2 === 0 ? 1 : -1
}

export function solveConstrainedGraph(graph: Graph, adjacent: number[][]): { base: Base } | { reachable: number[] } {
  const base: Base = { flow: Array(graph.edges.length).fill(0), potential: Array(graph.nodes).fill(0) }
  for (let unit = 0; unit < graph.units; unit++) {
    const { distance, prior } = shortestPaths(graph, adjacent, base, 0, graph.sink)
    const sinkDistance = distance[graph.sink]
    if (!Number.isFinite(sinkDistance)) return { reachable: distance.flatMap((label, node) => Number.isFinite(label) ? [node] : []) }
    push(base.flow, tracePath(graph, prior, 0, graph.sink))
    // Clamping every label at the settled sink distance keeps all residual weights
    // nonnegative, including edges whose tails were unreachable from the source.
    for (let node = 0; node < graph.nodes; node++) base.potential[node] += Math.min(distance[node], sinkDistance)
  }
  return { base }
}

export function solveGraph(graph: Graph, adjacent: number[][]): Base {
  const result = solveConstrainedGraph(graph, adjacent)
  check('base' in result, 'Cannot route all seats. Check the flow model.')
  return result.base
}
