import { readFileSync } from 'node:fs'
import { check, limits, parseCondition } from './domain.ts'
import { Engine } from './engine.ts'
import { verify } from './verify.ts'

const usage = `RosterDelta CLI (Node 24.12+)

  node src/cli.ts solve <roster.json>
  node src/cli.ts choices <roster.json> <seat-id>
  node src/cli.ts backup <roster.json> [block-id]
  node src/cli.ts assign <roster.json> <seat-id> <staff-id>
  node src/cli.ts decline <roster.json> <block-id> <staff-id>
  node src/cli.ts verify <proof.json>

solve, assign, and decline return a proof document. Use - to read from stdin.`

function read(file: string, maxBytes: number): unknown {
  const data = readFileSync(file === '-' ? 0 : file)
  check(data.length <= maxBytes, `File exceeds ${maxBytes} bytes.`)
  return JSON.parse(data.toString('utf8').replace(/^\uFEFF/, ''))
}

function run(args: string[]) {
  const [command, file, target, staff] = args
  if (!command || command === '--help' || command === '-h') {
    console.log(usage)
    return
  }
  check(file, `Provide a JSON file.\n\n${usage}`)
  const bounds = new Map([['solve', [2, 2]], ['choices', [3, 3]], ['backup', [2, 3]], ['assign', [4, 4]], ['decline', [4, 4]], ['verify', [2, 2]]])
  const arity = bounds.get(command)
  check(arity && args.length >= arity[0] && args.length <= arity[1], usage)
  if (command === 'verify') return verify(read(file, limits.proofBytes))
  const engine = new Engine(read(file, limits.inputBytes))
  if (command === 'choices') return engine.choices(target)
  if (command === 'backup') {
    check(!target || engine.roster.blocks.some(block => block.id === target), `Unknown block ${target}.`)
    return engine.backups(target)
  }
  const query = command === 'assign' ? { kind: command, seatId: target, staffId: staff }
    : command === 'decline' ? { kind: command, blockId: target, staffId: staff } : null
  return engine.prove(parseCondition(query, engine.roster))
}

try {
  const result = run(process.argv.slice(2))
  if (result !== undefined) console.log(JSON.stringify(result, null, 2))
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error))
  process.exitCode = 1
}
