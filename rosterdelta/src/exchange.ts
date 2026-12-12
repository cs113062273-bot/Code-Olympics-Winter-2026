import type { Proof } from './engine.ts'
import { buildGraph } from './network.ts'

export type ExchangeStep = { direction: 'add' | 'remove'; seatId: string; blockId: string; staffId: string | null }
  | { direction: 'add' | 'remove'; staffId: string; quota: true }

export function explainExchange(proof: Proof): ExchangeStep[] {
  if (proof.witness.kind !== 'path') return []
  const graph = buildGraph(proof.roster)
  return proof.witness.arcs.flatMap<ExchangeStep>(arcId => {
    const tag = graph.edges[Math.floor(arcId / 2)].exchange
    if (!tag) return []
    const direction = arcId % 2 === 0 ? 'add' : 'remove'
    if (tag.type === 'quota') return [{ direction, staffId: tag.staffId, quota: true }]
    const { id, blockId } = proof.roster.seats[tag.seatIndex]
    return [{ direction, seatId: id, blockId, staffId: tag.staffId }]
  })
}
