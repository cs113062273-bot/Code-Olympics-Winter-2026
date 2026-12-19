// Draws the part of the flow network that a repair or a what-if actually touches.
// The arcs come from the certificate (for a single what-if) or from the plan difference
// (for the base repair and joint scenarios), so the picture cannot disagree with the proof.
import type { Plan, Roster } from '../domain.ts'
import type { ExchangeStep } from '../exchange.ts'

export interface GraphInput {
  roster: Roster
  /** Assignments the picture starts from: the published roster, or the best repair under a what-if. */
  before: Array<string | null>
  after: Plan
  /** Certified exchange steps of a single what-if, in cycle order. Empty for other views. */
  exchange: ExchangeStep[]
  block: string
  seat: string
  /** Cost of the picture in engine units (after minus before), shown against the arc sum. */
  delta: number | null
  title: string
  note: string
}

type Kind = 'option' | 'kept' | 'add' | 'remove'
type Key = string // 'pool', 'p:<staffId>' or 's:<seatId>'
interface Arc { from: Key; to: Key; kind: Kind; cost?: number }

const pool: Key = 'pool'
const personKey = (id: string | null): Key => id === null ? pool : `p:${id}`
const seatKey = (id: string): Key => `s:${id}`

const characters: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
const escape = (value: string) => value.replace(/[&<>"']/g, character => characters[character])

/** Engine cost of one seat arc, mirroring buildGraph: vacancies carry the radix weights, people the change count. */
function seatCost(roster: Roster, seatId: string, staffId: string | null): number {
  const seat = roster.seats.find(item => item.id === seatId)!
  const radix = roster.seats.length + 1
  if (staffId === null) return (seat.critical ? radix ** 2 : radix) + Number(seat.published !== null)
  return Number(seat.published !== staffId)
}

function costLabel(roster: Roster, cost: number): string {
  const radix = roster.seats.length + 1
  const sign = cost > 0 ? '+' : cost < 0 ? '−' : ''
  const size = Math.abs(cost)
  if (size >= radix ** 2) return `${sign}critical`
  if (size >= radix) return `${sign}vacancy`
  return `${sign}${size}`
}

/** Puts arcs in walking order, each starting where the previous one ended, when they form one chain. */
function walk(arcs: Arc[]): Arc[] {
  const rest = arcs.slice(1)
  const ordered = arcs.slice(0, 1)
  while (rest.length) {
    const next = rest.findIndex(arc => arc.from === ordered.at(-1)!.to)
    if (next < 0) return arcs
    ordered.push(...rest.splice(next, 1))
  }
  return ordered
}

/** Arcs of the certified exchange cycle, oriented as the residual arcs are walked. */
function cycleArcs(input: GraphInput): Arc[] {
  return walk(input.exchange.map((step): Arc => {
    const person = personKey(step.staffId)
    // A shift-cap arc joins the source to the person at no cost; a seat arc joins the person to the seat.
    const [tail, head, cost] = 'quota' in step ? [pool, person, 0] : [person, seatKey(step.seatId), seatCost(input.roster, step.seatId, step.staffId)]
    // Adding an arc walks it forwards; releasing one walks it backwards with the opposite cost.
    return step.direction === 'add' ? { from: tail, to: head, kind: 'add', cost } : { from: head, to: tail, kind: 'remove', cost: -cost }
  }))
}

/** Arcs released and added in the open block, for views without a single exchange cycle. */
function differenceArcs(input: GraphInput): Arc[] {
  return input.roster.seats.flatMap((seat, index) => {
    if (seat.blockId !== input.block) return []
    const was = input.before[index]
    const now = input.after.assignments[index]
    if (was === now) return []
    return [
      { from: seatKey(seat.id), to: personKey(was), kind: 'remove' as const, cost: -seatCost(input.roster, seat.id, was) },
      { from: personKey(now), to: seatKey(seat.id), kind: 'add' as const, cost: seatCost(input.roster, seat.id, now) },
    ]
  })
}

function curve(x1: number, y1: number, x2: number, y2: number): string {
  const middle = (x1 + x2) / 2
  return `M${x1} ${y1} C${middle} ${y1}, ${middle} ${y2}, ${x2} ${y2}`
}

export function renderGraph(input: GraphInput): string {
  const { roster, after } = input
  const moving = input.exchange.length ? cycleArcs(input) : differenceArcs(input)

  // Seats: the open block plus every seat the change touches, grouped by block in time order.
  const touched = new Set(moving.flatMap(arc => [arc.from, arc.to]).filter(key => key.startsWith('s:')))
  const blocks = [...roster.blocks].sort((a, b) => a.start.localeCompare(b.start))
  const seats = blocks.flatMap(block => roster.seats.filter(seat => seat.blockId === block.id
    && (seat.blockId === input.block || touched.has(seatKey(seat.id)))))
  const shownSeats = new Set(seats.map(seat => seatKey(seat.id)))

  const arcs: Arc[] = [...moving]
  const movingSeatArcs = new Set(moving.map(arc => [arc.from, arc.to].sort().join('|')))
  seats.forEach(seat => {
    const now = after.assignments[roster.seats.indexOf(seat)]
    const key = [personKey(now), seatKey(seat.id)].sort().join('|')
    if (now !== null && !movingSeatArcs.has(key)) arcs.push({ from: personKey(now), to: seatKey(seat.id), kind: 'kept' })
  })
  // Faint arcs show who else could take the selected seat, so the chosen route has visible alternatives.
  const selected = roster.seats.find(seat => seat.id === input.seat && shownSeats.has(seatKey(seat.id)))
  if (selected && !selected.locked) {
    const absent = new Set(roster.absences.map(item => `${item.staffId}/${item.blockId}`))
    let shown = 0
    for (const person of roster.staff) {
      if (shown >= 10) break
      if (!person.skills.includes(selected.skill) || !person.blocks.includes(selected.blockId) || absent.has(`${person.id}/${selected.blockId}`)) continue
      const key = [personKey(person.id), seatKey(selected.id)].sort().join('|')
      if (!arcs.some(arc => [arc.from, arc.to].sort().join('|') === key)) {
        arcs.push({ from: personKey(person.id), to: seatKey(selected.id), kind: 'option' })
        shown++
      }
    }
  }

  // People: ordered by the average row of the seats they connect to, which keeps most arcs from crossing.
  const seatRow = new Map(seats.map((seat, index) => [seatKey(seat.id), index]))
  const rows = new Map<Key, number[]>()
  for (const arc of arcs) {
    const [person, seat] = arc.from.startsWith('s:') ? [arc.to, arc.from] : [arc.from, arc.to]
    if (person === pool || !person.startsWith('p:')) continue
    rows.set(person, [...(rows.get(person) ?? []), seatRow.get(seat) ?? seats.length])
  }
  const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length
  const people = [...rows.keys()].sort((a, b) => mean(rows.get(a)!) - mean(rows.get(b)!))

  // Layout: pool on the left, people in the middle, seats on the right with a gap before each block.
  const rowHeight = 34
  const top = 28
  const seatY = new Map<Key, number>()
  const headers: Array<{ label: string; y: number }> = []
  let y = top
  let currentBlock = ''
  for (const seat of seats) {
    if (seat.blockId !== currentBlock) {
      currentBlock = seat.blockId
      if (seatY.size) y += 14
      headers.push({ label: roster.blocks.find(block => block.id === seat.blockId)!.label, y: y + 4 })
      y += 22
    }
    seatY.set(seatKey(seat.id), y)
    y += rowHeight
  }
  const height = Math.max(y, top + people.length * rowHeight) + 8
  const spread = people.length > 1 ? (height - 2 * top - rowHeight / 2) / (people.length - 1) : 0
  // The source column only appears when a vacancy or shift-cap arc is in play.
  const usesPool = arcs.some(arc => arc.from === pool || arc.to === pool)
  const [peopleX, seatsX] = usesPool ? [250, 620] : [130, 560]
  const position = new Map<Key, { x: number; y: number }>()
  people.forEach((key, index) => position.set(key, { x: peopleX, y: people.length > 1 ? top + 18 + index * spread : height / 2 }))
  seatY.forEach((value, key) => position.set(key, { x: seatsX, y: value }))
  position.set(pool, { x: 70, y: height / 2 })
  const paths = arcs.map(arc => {
    const a = position.get(arc.from)!
    const b = position.get(arc.to)!
    // Arcs leave from the right edge of a node and arrive at the left edge, or the reverse when walked backwards.
    const forward = a.x < b.x
    const x1 = a.x + (forward ? 12 : -12)
    const x2 = b.x + (forward ? -14 : 14)
    const path = curve(x1, a.y, x2, b.y)
    const marker = arc.kind === 'add' ? 'url(#g-head-add)' : arc.kind === 'remove' ? 'url(#g-head-remove)' : ''
    const pill = arc.cost === undefined ? '' : (() => {
      const text = costLabel(roster, arc.cost)
      const width = 12 + text.length * 7
      // Added arcs run left to right and released arcs right to left, so the same t puts their pills at opposite ends.
      const t = 0.3
      const middle = (x1 + x2) / 2
      const mx = (1 - t) ** 3 * x1 + 3 * (1 - t) ** 2 * t * middle + 3 * (1 - t) * t ** 2 * middle + t ** 3 * x2
      const my = (1 - t) ** 3 * a.y + 3 * (1 - t) ** 2 * t * a.y + 3 * (1 - t) * t ** 2 * b.y + t ** 3 * b.y
      return `<g class="g-cost ${arc.kind}"><rect x="${mx - width / 2}" y="${my - 10}" width="${width}" height="20" rx="10"/><text x="${mx}" y="${my + 4}">${text}</text></g>`
    })()
    return { kind: arc.kind, svg: `<path class="g-arc ${arc.kind}" d="${path}" ${marker ? `marker-end="${marker}"` : ''}/>`, pill, path }
  })
  const layer = (kind: Kind) => paths.filter(item => item.kind === kind).map(item => item.svg).join('')

  // A token travels the certified cycle in order, so the eye follows the exchange the proof describes.
  const token = input.exchange.length
    ? `<circle class="g-token" r="5"><animateMotion dur="${Math.max(2.4, paths.filter(item => item.kind === 'add' || item.kind === 'remove').length * 0.9)}s" repeatCount="indefinite" path="${paths.filter(item => item.kind === 'add' || item.kind === 'remove').map(item => item.path).join(' ')}"/></circle>`
    : ''

  const name = (id: string) => roster.staff.find(person => person.id === id)?.name ?? id
  const initials = (id: string) => name(id).split(/\s+/).slice(0, 2).map(word => [...word][0]).join('').toUpperCase()
  const moverKeys = new Set(moving.flatMap(arc => [arc.from, arc.to]))
  const absentHere = new Set(roster.absences.map(item => item.staffId))
  const personNodes = people.map(key => {
    const id = key.slice(2)
    const { x, y: py } = position.get(key)!
    const absent = absentHere.has(id) && roster.absences.some(item => item.staffId === id && seats.some(seat => seat.blockId === item.blockId))
    return `<g class="g-person ${moverKeys.has(key) ? 'moving' : ''} ${absent ? 'absent' : ''}"><circle cx="${x}" cy="${py}" r="12"/><text class="g-initials" x="${x}" y="${py + 4}">${escape(initials(id))}</text><text class="g-name" x="${x + 15}" y="${py - 12}">${escape(name(id))}${absent ? ' · absent' : ''}</text></g>`
  }).join('')
  const seatNodes = seats.map(seat => {
    const key = seatKey(seat.id)
    const { x, y: sy } = position.get(key)!
    const open = after.assignments[roster.seats.indexOf(seat)] === null
    return `<g class="g-seat ${moverKeys.has(key) ? 'moving' : ''} ${seat.id === input.seat ? 'selected' : ''} ${open ? 'open' : ''}"><rect x="${x - 12}" y="${sy - 12}" width="24" height="24" rx="6"/><text class="g-name" x="${x + 22}" y="${sy + 4}">${escape(seat.label)}${seat.critical ? ' ●' : ''}${open ? ' · unfilled' : ''}</text></g>`
  }).join('')
  const poolNode = usesPool ? `<g class="g-pool ${moverKeys.has(pool) ? 'moving' : ''}"><circle cx="70" cy="${height / 2}" r="15"/><text class="g-name" x="70" y="${height / 2 + 32}">Vacancy</text><text class="g-name" x="70" y="${height / 2 + 47}">and shift caps</text></g>` : ''
  const headerText = headers.map(item => `<text class="g-block" x="${seatsX - 12}" y="${item.y}">${escape(item.label)}</text>`).join('')

  const sum = moving.reduce((total, arc) => total + (arc.cost ?? 0), 0)
  const agrees = input.delta !== null && sum === input.delta
  const ledger = input.delta === null ? '' : `<span class="g-ledger ${agrees ? 'ok' : 'bad'}">Σ arc costs ${sum >= 0 ? '+' : '−'}${Math.abs(sum)} ${agrees ? '=' : '≠'} objective change ${input.delta >= 0 ? '+' : '−'}${Math.abs(input.delta)}</span>`

  return `<section class="panel graph" aria-labelledby="graph-title">
    <div class="graph-head"><div><h3 id="graph-title">${escape(input.title)}</h3><p>${escape(input.note)}</p></div>${ledger}</div>
    <svg viewBox="0 0 860 ${height}" role="img" aria-label="${escape(input.title)}: ${moving.filter(arc => arc.kind === 'add').length} arcs added, ${moving.filter(arc => arc.kind === 'remove').length} released">
      <defs>
        <marker id="g-head-add" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 z" class="g-head add"/></marker>
        <marker id="g-head-remove" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 z" class="g-head remove"/></marker>
      </defs>
      ${headerText}${layer('option')}${layer('kept')}${layer('remove')}${layer('add')}${token}
      ${poolNode}${personNodes}${seatNodes}${paths.map(item => item.pill).join('')}
    </svg>
    <div class="graph-legend"><span class="key add">Arc added</span><span class="key remove">Arc released</span><span class="key kept">Unchanged assignment</span>${selected ? '<span class="key option">Other qualified person</span>' : ''}<span>Cost pills are in changed seats; ● marks a critical post.</span></div>
  </section>`
}
