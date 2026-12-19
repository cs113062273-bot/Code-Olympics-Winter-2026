import type { Condition, Roster } from '../domain.ts'
import { check } from '../domain.ts'
import { Engine } from '../engine.ts'
import type { Proof } from '../engine.ts'
import { explainExchange } from '../exchange.ts'
import type { ExchangeStep } from '../exchange.ts'
import { verify } from '../verify.ts'
import { runStress } from '../stress.ts'

export interface RequestData {
  load: { input: unknown }; choices: { seatId: string }; backup: { blockId: string }
  proof: { condition: Condition | null }; verify: { proof: unknown }; stress: { seed: number }
}

export interface ResultData {
  load: { roster: Roster; plan: Engine['plan'] }; choices: ReturnType<Engine['choices']>
  backup: ReturnType<Engine['backups']>; proof: { proof: Proof; exchange: ExchangeStep[] }; verify: ReturnType<typeof verify>
  stress: ReturnType<typeof runStress>
}

type Request = { [Key in keyof RequestData]: { id: number; kind: Key } & RequestData[Key] }[keyof RequestData]
let engine: Engine | undefined

self.onmessage = ({ data }: MessageEvent<Request>) => {
  const started = performance.now()
  try {
    let result: ResultData[keyof ResultData]
    if (data.kind === 'verify') {
      result = verify(data.proof)
    } else if (data.kind === 'stress') {
      // Runs on its own engine, so the roster open in the workbench is left as it is.
      result = runStress(data.seed)
    } else if (data.kind === 'load') {
      const candidate = new Engine(data.input)
      engine = candidate
      result = { roster: engine.roster, plan: engine.plan }
    } else {
      check(engine, 'Load a roster first.')
      if (data.kind === 'choices') result = engine.choices(data.seatId)
      else if (data.kind === 'backup') result = engine.backups(data.blockId)
      else {
        const proof = engine.prove(data.condition)
        result = { proof, exchange: explainExchange(proof) }
      }
    }
    self.postMessage({ id: data.id, ok: true, result, ms: performance.now() - started })
  } catch (error) {
    self.postMessage({ id: data.id, ok: false, error: error instanceof Error ? error.message : String(error) })
  }
}
