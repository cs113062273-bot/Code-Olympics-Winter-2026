// The edge-case catalogue. Each test names one input a judge might try and the exact behaviour
// RosterDelta promises for it. The README's edge-case table links to these names. The larger
// property, fuzz and enumeration suites live in the other test files.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, describe, test } from 'node:test'
import { limits, parseCondition, parseRoster } from '../src/domain.ts'
import { Engine } from '../src/engine.ts'
import { verify } from '../src/verify.ts'

const folder = mkdtempSync(join(tmpdir(), 'rosterdelta-edge-'))
after(() => rmSync(folder, { recursive: true, force: true }))
// The mutation run repeats the suite once per mutant; the CLI cases spawn processes and only exercise cli.ts, which is not mutated.
const cliTest = process.env.ROSTERDELTA_MUTATION_SAMPLE ? test.skip : test

/** Runs the CLI as a judge would and returns its exit status and streams. */
function cli(...args: string[]) {
  const result = spawnSync(process.execPath, ['src/cli.ts', ...args], { encoding: 'utf8' })
  return { status: result.status, stdout: result.stdout, stderr: result.stderr.trim() }
}

function file(name: string, contents: string | Buffer): string {
  const path = join(folder, name)
  writeFileSync(path, contents)
  return path
}

/** One block, two qualified people and one critical seat published to Ana. */
function small(change: (roster: any) => void = () => {}): any {
  const roster = {
    version: 1, title: 'Edge case',
    blocks: [{ id: 'am', label: 'Morning', start: '2026-12-20T08:00:00Z', end: '2026-12-20T12:00:00Z' }],
    staff: [
      { id: 'ana', name: 'Ana', skills: ['desk'], blocks: ['am'], maxShifts: 1 },
      { id: 'ben', name: 'Ben', skills: ['desk'], blocks: ['am'], maxShifts: 1 },
    ],
    seats: [{ id: 'desk', label: 'Desk', blockId: 'am', skill: 'desk', critical: true, published: 'ana' }],
    absences: [] as unknown[],
  }
  change(roster)
  return roster
}

const objective = (roster: unknown) => new Engine(roster).plan.objective

describe('empty input', () => {
  cliTest('an empty file fails with "is empty", not a JSON parser message', () => {
    const run = cli('solve', file('empty.json', ''))
    assert.equal(run.status, 1)
    assert.match(run.stderr, /^error: .*empty\.json is empty\.$/)
  })

  cliTest('a file containing only whitespace counts as empty', () => {
    assert.match(cli('solve', file('blank.json', '  \n\t')).stderr, /blank\.json is empty\.$/)
  })

  cliTest('empty standard input counts as empty', () => {
    const result = spawnSync(process.execPath, ['src/cli.ts', 'solve', '-'], { input: '', encoding: 'utf8' })
    assert.equal(result.status, 1)
    assert.equal(result.stderr.trim(), 'error: Standard input is empty.')
  })

  test('an empty JSON object names the first missing field', () => {
    assert.throws(() => parseRoster({}), { message: 'Roster version must be 1.' })
    assert.throws(() => parseRoster({ version: 1 }), { message: 'Blocks is missing.' })
  })

  test('a roster with no blocks, staff or seats is valid and needs no changes', () => {
    const engine = new Engine({ version: 1, title: 'Nothing scheduled', blocks: [], staff: [], seats: [] })
    assert.deepEqual(engine.plan.objective, { critical: 0, regular: 0, changed: 0 })
    assert.deepEqual(engine.backups(), [])
  })

  test('a seat nobody is qualified for stays visibly unfilled', () => {
    const roster = small(r => { r.seats[0].skill = 'rigging'; r.seats[0].published = null })
    assert.deepEqual(objective(roster), { critical: 1, regular: 0, changed: 0 })
  })

  test('when every qualified person is absent the critical vacancy is reported and still proved optimal', () => {
    const roster = small(r => { r.absences = [{ staffId: 'ana', blockId: 'am' }, { staffId: 'ben', blockId: 'am' }] })
    const proof = new Engine(roster).prove(null)
    assert.deepEqual(proof.outcome.status === 'optimal' && proof.outcome.plan.objective, { critical: 1, regular: 0, changed: 1 })
    assert.equal(verify(proof).proofKind, 'base')
  })
})

describe('malformed input', () => {
  cliTest('broken JSON reports the file and the parser position', () => {
    const run = cli('solve', file('broken.json', '{"version": 1,'))
    assert.equal(run.status, 1)
    assert.match(run.stderr, /broken\.json is not valid JSON: .*position/)
  })

  cliTest('a UTF-16 file is rejected as not UTF-8 instead of being misread', () => {
    assert.match(cli('solve', file('utf16.json', Buffer.from('\uFEFF{}', 'utf16le'))).stderr, /utf16\.json is not valid UTF-8 text\.$/)
  })

  cliTest('a UTF-8 byte order mark, as saved by some Windows editors, is accepted', () => {
    const run = cli('solve', file('bom.json', '\uFEFF' + JSON.stringify(small())))
    assert.equal(run.status, 0)
    assert.equal(JSON.parse(run.stdout).format, 'rosterdelta-proof-v1')
  })

  cliTest('a missing file and a folder fail with their own messages', () => {
    assert.equal(cli('solve', join(folder, 'absent.json')).stderr, `error: ${join(folder, 'absent.json')} was not found.`)
    assert.equal(cli('solve', folder).stderr, `error: ${folder} is a folder, not a JSON file.`)
  })

  cliTest('an unknown command and a wrong argument count print usage and exit 1', () => {
    const unknown = cli('repair', 'x.json')
    assert.equal(unknown.status, 1)
    assert.match(unknown.stderr, /^error: Unknown command "repair"\.\n\nRosterDelta CLI/)
    assert.match(cli('assign', 'x.json', 'desk').stderr, /^error: Wrong number of arguments for assign\./)
  })

  test('a JSON array, string or null where the roster belongs is rejected', () => {
    for (const value of [[], 'roster', null, 7]) assert.throws(() => parseRoster(value), { message: 'Roster must be an object.' })
  })

  test('wrong field types are rejected with the field name', () => {
    assert.throws(() => parseRoster(small(r => { r.seats[0].critical = 'yes' })), { message: 'Seat critical must be true or false.' })
    assert.throws(() => parseRoster(small(r => { r.staff[0].maxShifts = '1' })), { message: 'Staff ana needs a maxShifts between 0 and 1.' })
    assert.throws(() => parseRoster(small(r => { r.staff[0].maxShifts = 0.5 })), { message: 'Staff ana needs a maxShifts between 0 and 1.' })
    assert.throws(() => parseRoster(small(r => { r.staff[0].skills = 'desk' })), { message: 'Skills for ana must be an array with at most 100 entries.' })
  })

  test('IDs with spaces or punctuation are rejected, display names may use any language', () => {
    assert.throws(() => parseRoster(small(r => { r.staff[1].id = 'ben lee' })), { message: 'Staff ID must be an ID using letters, digits, underscores or hyphens.' })
    const roster = parseRoster(small(r => { r.staff[1].name = '陳 Chén 🎧' }))
    assert.equal(roster.staff[1].name, '陳 Chén 🎧')
  })

  test('a blank or whitespace-only label is rejected and surrounding spaces are trimmed', () => {
    assert.throws(() => parseRoster(small(r => { r.seats[0].label = '   ' })), { message: 'Seat label must be non-empty text up to 120 characters.' })
    assert.equal(parseRoster(small(r => { r.title = '  Gala  ' })).title, 'Gala')
  })

  test('times must be UTC with a Z suffix and must be real calendar instants', () => {
    const at = (start: string) => small(r => { r.blocks[0].start = start })
    assert.throws(() => parseRoster(at('2026-12-20T08:00:00+08:00')), { message: 'Block start must use YYYY-MM-DDTHH:mm:ssZ.' })
    assert.throws(() => parseRoster(at('2026-02-30T08:00:00Z')), { message: 'Block start is not a valid UTC instant.' })
    assert.throws(() => parseRoster(at('2026-12-20T12:00:00Z')), { message: 'Block am must end after it starts.' })
  })

  test('a reference to an unknown block or person is rejected', () => {
    assert.throws(() => parseRoster(small(r => { r.seats[0].blockId = 'pm' })), { message: 'Seat desk refers to an unknown block.' })
    assert.throws(() => parseRoster(small(r => { r.seats[0].published = 'zoe' })), { message: 'Seat desk refers to an unknown staff member.' })
    assert.throws(() => parseRoster(small(r => { r.absences = [{ staffId: 'zoe', blockId: 'am' }] })), { message: 'An absence refers to unknown staff or block.' })
  })

  test('a "__proto__" key is treated as an unknown field, not as an object prototype', () => {
    const hostile = JSON.parse(JSON.stringify(small()).replace('"title"', '"__proto__":{"polluted":true},"title"'))
    assert.throws(() => parseRoster(hostile), /unknown field "__proto__"/)
    assert.equal(({} as Record<string, unknown>).polluted, undefined)
  })
})

describe('huge input', () => {
  cliTest('a file over the 2 MB input cap is refused before it is parsed', () => {
    const run = cli('solve', file('huge.json', ' '.repeat(limits.inputBytes + 1)))
    assert.equal(run.status, 1)
    assert.match(run.stderr, /huge\.json exceeds 2000000 bytes\.$/)
  })

  cliTest('piped input over the cap is refused with the same limit', () => {
    const result = spawnSync(process.execPath, ['src/cli.ts', 'solve', '-'], { input: ' '.repeat(limits.inputBytes + 10), encoding: 'utf8' })
    assert.equal(result.stderr.trim(), 'error: Standard input exceeds 2000000 bytes.')
  })

  test('one entry past each size limit is rejected with the limit in the message', () => {
    const many = (count: number, make: (index: number) => unknown) => Array.from({ length: count }, (_, index) => make(index))
    assert.throws(() => parseRoster(small(r => { r.staff = many(limits.staff + 1, i => ({ ...r.staff[0], id: `p${i}` })) })), { message: 'Staff must be an array with at most 300 entries.' })
    assert.throws(() => parseRoster(small(r => { r.seats = many(limits.seats + 1, i => ({ ...r.seats[0], id: `s${i}` })) })), { message: 'Seats must be an array with at most 500 entries.' })
    assert.throws(() => parseRoster(small(r => { r.title = 'x'.repeat(121) })), { message: 'Roster title must be non-empty text up to 120 characters.' })
  })
  // The 300 staff × 24 blocks × 500 seats maximum itself is solved in adversarial.test.ts, and
  // scripts/browser-check.mjs loads it in the offline browser workbench.
})

describe('ambiguous input', () => {
  test('a misspelt field such as "lock" is rejected instead of silently leaving the seat unlocked', () => {
    assert.throws(() => parseRoster(small(r => { r.seats[0].lock = true })), {
      message: 'Seat 1 has an unknown field "lock". Allowed fields: id, label, blockId, skill, critical, published, locked.',
    })
    // Every row kind names its position, and the JSON Schema pointer used by the template stays allowed.
    assert.throws(() => parseRoster(small(r => { r.titel = 'x' })), /^Error: Roster has an unknown field "titel"\. Allowed fields: \$schema, /)
    assert.throws(() => parseRoster(small(r => { r.blocks[0].stop = 'x' })), /^Error: Block 1 has an unknown field "stop"/)
    assert.throws(() => parseRoster(small(r => { r.staff[1].max = 1 })), /^Error: Staff 2 has an unknown field "max"/)
    assert.throws(() => parseRoster(small(r => { r.absences = [{ staffId: 'ana', blockId: 'am', why: 'ill' }] })), /^Error: Absence 1 has an unknown field "why"/)
    assert.equal(parseRoster(small(r => { r.$schema = './roster.schema.json' })).title, 'Edge case')
  })

  test('duplicate IDs are rejected rather than resolved by position', () => {
    assert.throws(() => parseRoster(small(r => { r.staff[1].id = 'ana' })), { message: 'Staff contains duplicate IDs.' })
    assert.throws(() => parseRoster(small(r => { r.absences = [{ staffId: 'ana', blockId: 'am' }, { staffId: 'ana', blockId: 'am' }] })), { message: 'Absences contains duplicate IDs.' })
  })

  test('overlapping blocks are rejected, touching blocks are allowed', () => {
    const second = (start: string) => small(r => { r.blocks.push({ id: 'pm', label: 'Afternoon', start, end: '2026-12-20T16:00:00Z' }) })
    assert.throws(() => parseRoster(second('2026-12-20T11:59:59Z')), { message: 'Blocks am and pm overlap.' })
    assert.equal(parseRoster(second('2026-12-20T12:00:00Z')).blocks.length, 2)
  })

  test('a missing "published" is an error, an explicit null means the seat was published empty', () => {
    assert.throws(() => parseRoster(small(r => { delete r.seats[0].published })), { message: 'Published assignment must be an ID using letters, digits, underscores or hyphens.' })
    assert.deepEqual(objective(small(r => { r.seats[0].published = null })), { critical: 0, regular: 0, changed: 1 })
  })

  test('equal-cost replacements are both reported with the same cost, so list order implies no preference', () => {
    const engine = new Engine(small(r => { r.staff.push({ ...r.staff[1], id: 'cy', name: 'Cy' }); r.absences = [{ staffId: 'ana', blockId: 'am' }] }))
    assert.deepEqual(engine.choices('desk').map(choice => [choice.staffId, choice.delta]), [['ben', 0], ['cy', 0]])
  })

  test('a published assignment that already breaks a rule is repaired and counted as a change', () => {
    const roster = small(r => { r.staff[0].skills = ['bar'] })
    const engine = new Engine(roster)
    assert.deepEqual(engine.plan.assignments, ['ben'])
    assert.deepEqual(engine.plan.objective, { critical: 0, regular: 0, changed: 1 })
  })

  test('a locked seat whose person is absent is refused with the seat to unlock', () => {
    const roster = small(r => { r.seats[0].locked = true; r.absences = [{ staffId: 'ana', blockId: 'am' }] })
    assert.throws(() => parseRoster(roster), { message: 'Ana is unavailable in Desk, which is locked. Unlock the seat first.' })
  })

  test('declining someone who is not working that block is already satisfied at no cost', () => {
    const proof = new Engine(small()).prove({ kind: 'decline', staffId: 'ben', blockId: 'am' })
    assert.equal(proof.outcome.status === 'optimal' && proof.outcome.delta, 0)
  })

  test('requiring two people in one seat is a reported conflict, not a crash', () => {
    const engine = new Engine(small())
    const both = { kind: 'joint', actions: [{ kind: 'assign', seatId: 'desk', staffId: 'ana' }, { kind: 'assign', seatId: 'desk', staffId: 'ben' }] }
    const proof = engine.prove(parseCondition(both, engine.roster))
    assert.deepEqual(proof.outcome, { status: 'impossible', reason: 'Multiple people are required in the same seat (desk).' })
    assert.equal(verify(proof).proofKind, 'joint-rule')
  })

  test('requiring an unqualified person is impossible with the rule that blocks it', () => {
    const roster = small(r => { r.staff.push({ id: 'cy', name: 'Cy', skills: ['bar'], blocks: ['am'], maxShifts: 1 }) })
    const proof = new Engine(roster).prove({ kind: 'assign', seatId: 'desk', staffId: 'cy' })
    assert.deepEqual(proof.outcome, { status: 'impossible', reason: 'This person lacks the required skill or is unavailable for Desk.' })
  })
})

describe('forged proofs', () => {
  const engine = new Engine(small(r => { r.absences = [{ staffId: 'ana', blockId: 'am' }] }))
  const proof = engine.prove(null)

  test('an untouched proof verifies', () => {
    assert.equal(verify(proof).proofKind, 'base')
  })

  test('claiming a different person in the plan is rejected', () => {
    const forged = structuredClone(proof)
    if (forged.outcome.status === 'optimal') forged.outcome.plan.assignments = [null]
    assert.throws(() => verify(forged), /Claimed/)
  })

  test('editing the roster inside the proof after solving is rejected', () => {
    const forged = structuredClone(proof)
    forged.roster.staff[1].skills = []
    assert.throws(() => verify(forged))
  })

  cliTest('a proof file that is not JSON fails through the CLI with exit status 1', () => {
    const run = cli('verify', file('proof.json', 'not a proof'))
    assert.equal(run.status, 1)
    assert.match(run.stderr, /proof\.json is not valid JSON/)
  })
})
