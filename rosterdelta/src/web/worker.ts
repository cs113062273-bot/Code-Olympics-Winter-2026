import type { Condition, Roster } from '../domain.ts'
import { check } from '../domain.ts'
import { Engine } from '../engine.ts'
import { verify } from '../verify.ts'

export interface RequestData {
  load: { input: unknown }; choices: { seatId: string }; backup: { blockId: string }
  proof: { condition: Condition | null }; verify: { proof: unknown }
}

export interface ResultData {
  load: { roster: Roster; plan: Engine['plan'] }; choices: ReturnType<Engine['choices']>
  backup: ReturnType<Engine['backups']>; proof: ReturnType<Engine['prove']>; verify: ReturnType<typeof verify>
}

type Request = { [Key in keyof RequestData]: { id: number; kind: Key } & RequestData[Key] }[keyof RequestData]
let engine: Engine | undefined

self.onmessage = ({ data }: MessageEvent<Request>) => {
  try {
    let result: ResultData[keyof ResultData]
    if (data.kind === 'verify') {
      result = verify(data.proof)
    } else if (data.kind === 'load') {
      const candidate = new Engine(data.input)
      engine = candidate
      result = { roster: engine.roster, plan: engine.plan }
    } else {
      check(engine, 'Load a roster first.')
      if (data.kind === 'choices') result = engine.choices(data.seatId)
      else if (data.kind === 'backup') result = engine.backups(data.blockId)
      else result = engine.prove(data.condition)
    }
    self.postMessage({ id: data.id, ok: true, result })
  } catch (error) {
    self.postMessage({ id: data.id, ok: false, error: error instanceof Error ? error.message : String(error) })
  }
}
