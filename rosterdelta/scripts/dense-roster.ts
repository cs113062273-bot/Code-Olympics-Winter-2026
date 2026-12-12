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
