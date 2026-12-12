import assert from 'node:assert/strict'
import { createReadStream, readFileSync, writeFileSync, appendFileSync } from 'node:fs'
import { createInterface } from 'node:readline'
import type { AtomicCondition, Objective, Roster } from '../src/domain.ts'
import { Engine } from '../src/engine.ts'
import type { Outcome, Proof } from '../src/engine.ts'
import { verify } from '../src/verify.ts'
import { benchmarkInputs, direct } from './benchmark.ts'

interface Batch { suite: string; roster: Roster; actions: AtomicCondition[] }
const objective = (result: Outcome): Objective | null => result.status === 'optimal' ? result.plan.objective : null
const quantile = (values: number[], percentile: number) => +[...values].sort((a, b) => a - b)[Math.ceil(values.length * percentile) - 1].toFixed(3)

function batches(): Batch[] {
  return benchmarkInputs().flatMap(({ suite, rosters }) => rosters.slice(0, 5).map(roster => {
    const engine = new Engine(roster)
    const affected = roster.seats.filter(seat => roster.absences.some(absence => absence.staffId === seat.published && absence.blockId === seat.blockId))
    // Fix the set before timing. Both feasible and constrained-out cases are shared by all methods.
    const forced = affected.flatMap(seat => engine.choices(seat.id).slice(0, 4).map(({ staffId }) => ({ kind: 'assign' as const, seatId: seat.id, staffId }))).slice(0, 16)
    const backups = engine.backups().slice(0, 8).map(({ blockId, staffId }) => ({ kind: 'decline' as const, blockId, staffId }))
    return { suite, roster, actions: [...forced, ...backups] }
  }))
}

async function main() {
  const [method, inputs, certificates] = process.argv.slice(2)
  if (method === 'prepare') { console.log(JSON.stringify(batches())); return }
  assert.ok(['residual', 'fresh', 'greedy', 'verify'].includes(method) && inputs && certificates, 'Usage: prepare | METHOD batches.json certificates.ndjson')
  const durations: number[] = [], sizes: number[] = []
  const results: Array<Array<Objective | null>> = []
  if (method === 'verify') {
    const lines = createInterface({ input: createReadStream(certificates, 'utf8'), crlfDelay: Infinity })
    for await (const line of lines) {
      const proofs: Proof[] = JSON.parse(line)
      const start = performance.now()
      results.push(proofs.map(proof => objective(verify(proof).outcome)))
      durations.push(performance.now() - start)
    }
  } else {
    const input: Batch[] = JSON.parse(readFileSync(inputs, 'utf8'))
    if (method === 'residual') writeFileSync(certificates, '')
    for (const { roster, actions } of input) {
      const engine = method === 'greedy' ? null : new Engine(roster)
      const start = performance.now()
      if (method === 'residual') {
        const proofs = actions.map(condition => engine!.prove(condition))
        durations.push(performance.now() - start)
        results.push(proofs.map(proof => objective(proof.outcome)))
        sizes.push(...proofs.map(proof => Buffer.byteLength(JSON.stringify(proof))))
        appendFileSync(certificates, `${JSON.stringify(proofs)}\n`)
      } else {
        results.push(actions.map(condition => engine ? objective(engine.resolveFresh(condition)) : direct(roster, condition)?.objective ?? null))
        durations.push(performance.now() - start)
      }
    }
  }
  console.log(JSON.stringify({ method, results, milliseconds: [quantile(durations, .5), quantile(durations, .95)],
    peakMiB: +(process.resourceUsage().maxRSS / 1024).toFixed(2),
    proofBytes: sizes.length ? [quantile(sizes, .5), quantile(sizes, .95), Math.max(...sizes)] : null }))
}

await main()
