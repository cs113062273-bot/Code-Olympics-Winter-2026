export const limits = { staff: 300, blocks: 24, seats: 500, joint: 32, inputBytes: 2_000_000, proofBytes: 15_000_000 }

export interface Block { id: string; label: string; start: string; end: string }
export interface Staff { id: string; name: string; skills: string[]; blocks: string[]; maxShifts: number }
export interface Seat {
  id: string; label: string; blockId: string; skill: string; critical: boolean
  published: string | null; locked: boolean
}
export interface Absence { staffId: string; blockId: string }
export interface Roster {
  version: 1; title: string; blocks: Block[]; staff: Staff[]; seats: Seat[]; absences: Absence[]
}
export type AtomicCondition = { kind: 'assign'; seatId: string; staffId: string } | ({ kind: 'decline' } & Absence)
export type Condition = AtomicCondition | { kind: 'joint'; actions: AtomicCondition[] }
export interface Objective { critical: number; regular: number; changed: number }
export interface Plan { assignments: Array<string | null>; objective: Objective; cost: number }

export function check(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message)
}

export function record(value: unknown, label: string): Record<string, unknown> {
  check(typeof value === 'object' && value !== null && !Array.isArray(value), `${label} must be an object.`)
  return value as Record<string, unknown>
}

function list(value: unknown, label: string, max: number): unknown[] {
  check(value !== undefined, `${label} is missing.`)
  check(Array.isArray(value) && value.length <= max, `${label} must be an array with at most ${max} entries.`)
  return value
}

// A misspelt optional field such as "lock" would otherwise be ignored and silently change the result.
function known(row: Record<string, unknown>, where: string, allowed: string[]) {
  const extra = Object.keys(row).find(key => !allowed.includes(key))
  check(extra === undefined, `${where} has an unknown field "${extra}". Allowed fields: ${allowed.join(', ')}.`)
}

function label(value: unknown, field: string): string {
  check(typeof value === 'string' && value.trim().length > 0 && value.length <= 120, `${field} must be non-empty text up to 120 characters.`)
  return value.trim()
}

function id(value: unknown, field: string): string {
  check(typeof value === 'string' && /^[A-Za-z0-9_-]{1,48}$/.test(value), `${field} must be an ID using letters, digits, underscores or hyphens.`)
  return value
}

function flag(value: unknown, field: string): boolean {
  check(typeof value === 'boolean', `${field} must be true or false.`)
  return value
}

function iso(value: unknown, field: string): string {
  // Require a canonical UTC instant so invalid calendar dates cannot silently roll over.
  check(typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(value), `${field} must use YYYY-MM-DDTHH:mm:ssZ.`)
  const epoch = Date.parse(value)
  check(Number.isFinite(epoch) && new Date(epoch).toISOString() === value.replace('Z', '.000Z'), `${field} is not a valid UTC instant.`)
  return value
}

function unique(values: string[], field: string) {
  check(new Set(values).size === values.length, `${field} contains duplicate IDs.`)
}

export function pair(first: string, second: string): string { return `${first}/${second}` }

export function parseRoster(value: unknown): Roster {
  const root = record(value, 'Roster')
  known(root, 'Roster', ['$schema', 'version', 'title', 'blocks', 'staff', 'seats', 'absences'])
  check(root.version === 1, 'Roster version must be 1.')
  const blocks = list(root.blocks, 'Blocks', limits.blocks).map((raw, index) => {
    const row = record(raw, `Block ${index + 1}`)
    known(row, `Block ${index + 1}`, ['id', 'label', 'start', 'end'])
    const block = { id: id(row.id, 'Block ID'), label: label(row.label, 'Block label'), start: iso(row.start, 'Block start'), end: iso(row.end, 'Block end') }
    check(block.start < block.end, `Block ${block.id} must end after it starts.`)
    return block
  })
  unique(blocks.map(block => block.id), 'Blocks')
  const sortedBlocks = [...blocks].sort((a, b) => a.start.localeCompare(b.start))
  for (let i = 1; i < sortedBlocks.length; i++) {
    check(sortedBlocks[i - 1].end <= sortedBlocks[i].start, `Blocks ${sortedBlocks[i - 1].id} and ${sortedBlocks[i].id} overlap.`)
  }
  const blockIds = new Set(blocks.map(block => block.id))
  const staff = list(root.staff, 'Staff', limits.staff).map((raw, index) => {
    const row = record(raw, `Staff ${index + 1}`)
    known(row, `Staff ${index + 1}`, ['id', 'name', 'skills', 'blocks', 'maxShifts'])
    const staffId = id(row.id, 'Staff ID')
    const availability = list(row.blocks, `Available blocks for ${staffId}`, limits.blocks).map(item => id(item, 'Available block'))
    unique(availability, `Available blocks for ${staffId}`)
    check(availability.every(blockId => blockIds.has(blockId)), `Staff ${staffId} refers to an unknown block.`)
    const skills = list(row.skills, `Skills for ${staffId}`, 100).map(item => id(item, 'Skill'))
    unique(skills, `Skills for ${staffId}`)
    const maxShifts = row.maxShifts
    check(typeof maxShifts === 'number' && Number.isInteger(maxShifts) && maxShifts >= 0 && maxShifts <= blocks.length, `Staff ${staffId} needs a maxShifts between 0 and ${blocks.length}.`)
    return { id: staffId, name: label(row.name, 'Staff name'), skills, blocks: availability, maxShifts }
  })
  unique(staff.map(person => person.id), 'Staff')
  const staffIds = new Set(staff.map(person => person.id))
  const seats = list(root.seats, 'Seats', limits.seats).map((raw, index) => {
    const row = record(raw, `Seat ${index + 1}`)
    known(row, `Seat ${index + 1}`, ['id', 'label', 'blockId', 'skill', 'critical', 'published', 'locked'])
    const seatId = id(row.id, 'Seat ID')
    const blockId = id(row.blockId, 'Seat block ID')
    const published = row.published === null ? null : id(row.published, 'Published assignment')
    const locked = row.locked === undefined ? false : flag(row.locked, 'Seat locked')
    check(blockIds.has(blockId), `Seat ${seatId} refers to an unknown block.`)
    check(published === null || staffIds.has(published), `Seat ${seatId} refers to an unknown staff member.`)
    check(!locked || published !== null, `Seat ${seatId} has no published assignee to lock.`)
    return { id: seatId, label: label(row.label, 'Seat label'), blockId, skill: id(row.skill, 'Seat skill'), critical: flag(row.critical, 'Seat critical'), published, locked }
  })
  unique(seats.map(seat => seat.id), 'Seats')
  const absences = list(root.absences ?? [], 'Absences', limits.staff * limits.blocks).map((raw, index) => {
    const row = record(raw, `Absence ${index + 1}`)
    known(row, `Absence ${index + 1}`, ['staffId', 'blockId'])
    const absence = { staffId: id(row.staffId, 'Absent staff ID'), blockId: id(row.blockId, 'Absence block ID') }
    check(staffIds.has(absence.staffId) && blockIds.has(absence.blockId), 'An absence refers to unknown staff or block.')
    return absence
  })
  unique(absences.map(absence => pair(absence.staffId, absence.blockId)), 'Absences')
  const roster: Roster = { version: 1, title: label(root.title, 'Roster title'), blocks, staff, seats, absences }
  // Fixed seats alone must be feasible. Editable published assignments can have become invalid.
  audit(roster, seats.map(seat => seat.locked ? seat.published : null))
  return roster
}

function parseAtomic(item: Record<string, unknown>, roster: Roster): AtomicCondition {
  const staffId = id(item.staffId, 'Condition staff ID')
  check(roster.staff.some(person => person.id === staffId), `Unknown staff member ${staffId}.`)
  if (item.kind === 'assign') {
    const seatId = id(item.seatId, 'Condition seat ID')
    check(roster.seats.some(seat => seat.id === seatId), `Unknown seat ${seatId}.`)
    return { kind: 'assign', staffId, seatId }
  }
  check(item.kind === 'decline', 'Condition kind must be assign or decline.')
  const blockId = id(item.blockId, 'Condition block ID')
  check(roster.blocks.some(block => block.id === blockId), `Unknown block ${blockId}.`)
  return { kind: 'decline', staffId, blockId }
}

export function parseCondition(value: unknown, roster: Roster): Condition | null {
  if (value === null) return null
  const item = record(value, 'Condition')
  if (item.kind !== 'joint') return parseAtomic(item, roster)
  const actions = list(item.actions, 'Joint actions', limits.joint).map(raw => parseAtomic(record(raw, 'Joint action'), roster))
  check(actions.length >= 2, 'Joint analysis needs at least two actions.')
  unique(actions.map(action => JSON.stringify(action)), 'Joint actions')
  return { kind: 'joint', actions }
}

export function audit(roster: Roster, assignments: Array<string | null>): Plan {
  check(assignments.length === roster.seats.length, 'Assignments must contain one entry per seat.')
  const staff = new Map(roster.staff.map(person => [person.id, person]))
  const unavailable = new Set(roster.absences.map(item => pair(item.staffId, item.blockId)))
  const occupied = new Set<string>()
  const counts = new Map<string, number>()
  const objective: Objective = { critical: 0, regular: 0, changed: 0 }
  roster.seats.forEach((seat, index) => {
    const assignee = assignments[index]
    check(!seat.locked || seat.published === assignee, `${seat.label} is locked to ${staff.get(seat.published!)?.name}.`)
    if (assignee !== seat.published) objective.changed++
    if (assignee === null) {
      objective[seat.critical ? 'critical' : 'regular']++
      return
    }
    const person = staff.get(assignee)
    check(person, `Unknown staff member in ${seat.label}.`)
    const workBlock = pair(person.id, seat.blockId)
    check(person.skills.includes(seat.skill), `${person.name} lacks the required skill for ${seat.label}.`)
    check(person.blocks.includes(seat.blockId) && !unavailable.has(workBlock), `${person.name} is unavailable in ${seat.label}${seat.locked ? ', which is locked. Unlock the seat first.' : '.'}`)
    check(!occupied.has(workBlock), `${person.name} is assigned twice in the same block.`)
    occupied.add(workBlock)
    const count = (counts.get(person.id) ?? 0) + 1
    check(count <= person.maxShifts, `${person.name} exceeds their shift limit.`)
    counts.set(person.id, count)
  })
  const radix = roster.seats.length + 1
  return { assignments, objective, cost: objective.critical * radix ** 2 + objective.regular * radix + objective.changed }
}
