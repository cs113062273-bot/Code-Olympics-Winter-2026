import type { Roster } from '../src/domain.ts'

/** The largest roster the input contract accepts: 300 staff, 24 blocks and 500 seats, every person eligible everywhere. */
export function denseRoster(): Roster {
  const day = 86_400_000
  const blocks = Array.from({ length: 24 }, (_, index) => ({ id: `b${index}`, label: `Block ${index + 1}`,
    start: new Date(Date.UTC(2026, 11, 1) + index * day).toISOString().replace('.000Z', 'Z'),
    end: new Date(Date.UTC(2026, 11, 1) + (index + 1) * day).toISOString().replace('.000Z', 'Z') }))
  const staff = Array.from({ length: 300 }, (_, index) => ({ id: `p${index}`, name: `Staff ${index}`, skills: ['general'], maxShifts: 24,
    blocks: blocks.map(block => block.id) }))
  const seats = Array.from({ length: 500 }, (_, index) => ({ id: `s${index}`, label: `Post ${index}`, blockId: blocks[index % blocks.length].id,
    critical: index % 7 === 0, skill: 'general', published: `p${Math.floor(index / blocks.length)}`, locked: false }))
  return { version: 1, title: 'Dense maximum roster', blocks, staff, seats, absences: [] }
}

/** A maximum-size roster with sparse eligibility: five skills, partial availability, shift caps, valid locks and absences. */
export function constrainedRoster(seed = 1): Roster {
  let state = seed >>> 0
  const rng = (n: number): number => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state % n }
  const dense = denseRoster()
  const skills = ['audio', 'light', 'desk', 'medic', 'stage']
  const staff = dense.staff.map((person, index) => {
    const own = [...new Set([skills[index % 5], skills[rng(5)]])]
    const blocks = dense.blocks.filter(() => rng(10) < 6).map(block => block.id)
    return { ...person, skills: own, maxShifts: 1 + rng(5), blocks: blocks.length ? blocks : [dense.blocks[index % 24].id] }
  })
  const absences: Roster['absences'] = []
  for (let index = 0; index < 120; index++) {
    const person = staff[rng(staff.length)], blockId = person.blocks[rng(person.blocks.length)]
    if (!absences.some(item => item.staffId === person.id && item.blockId === blockId)) absences.push({ staffId: person.id, blockId })
  }
  const away = new Set(absences.map(item => `${item.staffId}|${item.blockId}`))
  const lockedShifts = new Map<string, number>(), lockedIn = new Set<string>()
  const seats = dense.seats.map((seat, index) => {
    const skill = skills[rng(5)]
    const eligible = staff.filter(person => person.skills.includes(skill) && person.blocks.includes(seat.blockId))
    const published = eligible.length && rng(10) < 8 ? eligible[rng(eligible.length)].id : staff[rng(staff.length)].id
    const person = staff.find(item => item.id === published)!
    const lockable = rng(100) < 12 && person.skills.includes(skill) && person.blocks.includes(seat.blockId) && !away.has(`${published}|${seat.blockId}`)
      && !lockedIn.has(`${published}|${seat.blockId}`) && (lockedShifts.get(published) ?? 0) < person.maxShifts
    if (lockable) { lockedIn.add(`${published}|${seat.blockId}`); lockedShifts.set(published, (lockedShifts.get(published) ?? 0) + 1) }
    return { ...seat, skill, critical: index % 5 === 0, published: index % 17 === 0 && !lockable ? null : published, locked: lockable }
  })
  return { ...dense, title: 'Constrained maximum roster', staff, seats, absences }
}
