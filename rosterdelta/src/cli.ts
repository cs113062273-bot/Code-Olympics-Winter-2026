import { closeSync, fstatSync, openSync, readSync } from 'node:fs'
import { check, limits, parseCondition } from './domain.ts'
import { Engine } from './engine.ts'
import { verify } from './verify.ts'
import { runStress } from './stress.ts'

const usage = `RosterDelta CLI

  node src/cli.ts solve <roster.json>
  node src/cli.ts choices <roster.json> <seat-id>
  node src/cli.ts backup <roster.json> [block-id]
  node src/cli.ts assign <roster.json> <seat-id> <staff-id>
  node src/cli.ts decline <roster.json> <block-id> <staff-id>
  node src/cli.ts joint <roster.json> <joint-conditions.json>
  node src/cli.ts verify <proof.json>
  node src/cli.ts stress [seed]

solve, assign, decline, and joint return a proof document. Use - for one input on stdin.
stress answers every what-if on a generated 300 staff × 24 blocks × 500 seats roster
and re-solves a sample from scratch to compare answers and timing.
After npm run build, replace src/cli.ts with dist/cli/cli.js to use the compiled CLI.`

function read(file: string, maxBytes: number): unknown {
  const name = file === '-' ? 'Standard input' : file
  let fd: number
  try {
    fd = file === '-' ? 0 : openSync(file, 'r')
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    throw new Error(code === 'ENOENT' ? `${name} was not found.` : `${name} cannot be read (${code}).`)
  }
  try {
    const info = fstatSync(fd)
    check(!info.isDirectory(), `${name} is a folder, not a JSON file.`)
    check(!info.isFile() || info.size <= maxBytes, `${name} exceeds ${maxBytes} bytes.`)
    const buffer = Buffer.allocUnsafe(maxBytes + 1)
    let length = 0
    while (length <= maxBytes) {
      const bytes = readSync(fd, buffer, length, Math.min(64 * 1024, buffer.length - length), null)
      if (bytes === 0) break
      length += bytes
    }
    check(length <= maxBytes, `${name} exceeds ${maxBytes} bytes.`)
    let text: string
    try {
      // TextDecoder drops a leading byte order mark, which Windows editors often add.
      text = new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, length))
    } catch {
      throw new Error(`${name} is not valid UTF-8 text.`)
    }
    check(text.trim().length > 0, `${name} is empty.`)
    try {
      return JSON.parse(text)
    } catch (error) {
      throw new Error(`${name} is not valid JSON: ${(error as Error).message}`)
    }
  } finally {
    if (file !== '-') closeSync(fd)
  }
}

function run(args: string[]) {
  const [command, file, target, staff] = args
  if (!command || command === '--help' || command === '-h') {
    console.log(usage)
    return
  }
  if (command === 'stress') {
    check(args.length <= 2 && (file === undefined || /^\d{1,9}$/.test(file)), `Give stress an optional whole-number seed.\n\n${usage}`)
    return runStress(file === undefined ? 1 : Number(file))
  }
  check(file, `Provide a JSON file.\n\n${usage}`)
  const bounds = new Map([['solve', [2, 2]], ['choices', [3, 3]], ['backup', [2, 3]], ['assign', [4, 4]], ['decline', [4, 4]], ['joint', [3, 3]], ['verify', [2, 2]]])
  const arity = bounds.get(command)
  check(arity, `Unknown command "${command}".\n\n${usage}`)
  check(args.length >= arity[0] && args.length <= arity[1], `Wrong number of arguments for ${command}.\n\n${usage}`)
  if (command === 'verify') return verify(read(file, limits.proofBytes))
  const engine = new Engine(read(file, limits.inputBytes))
  if (command === 'choices') return engine.choices(target)
  if (command === 'backup') {
    check(!target || engine.roster.blocks.some(block => block.id === target), `Unknown block ${target}.`)
    return engine.backups(target)
  }
  const query = command === 'assign' ? { kind: command, seatId: target, staffId: staff }
    : command === 'decline' ? { kind: command, blockId: target, staffId: staff } : command === 'joint' ? read(target, limits.inputBytes) : null
  if (command === 'joint') check((query as { kind?: unknown } | null)?.kind === 'joint', 'Provide a joint condition document.')
  return engine.prove(parseCondition(query, engine.roster))
}

try {
  const result = run(process.argv.slice(2))
  if (result !== undefined) console.log(JSON.stringify(result, null, 2))
} catch (error) {
  console.error(`error: ${error instanceof Error ? error.message : String(error)}`)
  process.exitCode = 1
}
