// The panels under the shift board: the flow-network picture and the step-by-step move cards.
import type { Plan, Roster } from '../domain.ts'
import { escape } from './format.ts'
import { renderGraph } from './graph.ts'
import { blockLabel, seatName, staffName, state } from './state.ts'

interface Move { blockId: string; seatId: string; from: string | null; to: string | null }
type Cap = { cap: true; from?: string; to?: string }
type Link = Move | Cap

function moveCard(move: Move, step: number): string {
  const where = `<small>${escape(blockLabel(move.blockId))}</small> ${escape(seatName(move.seatId))}`
  const from = escape(move.from ? staffName(move.from) : 'Empty')
  const to = escape(move.to ? staffName(move.to) : 'Unfilled')
  return `<li class="move"><span class="step" aria-hidden="true">${step}</span><span class="where">${where}</span>
    <span class="swap"><s>${from}</s><span aria-label="to">→</span><mark>${to}</mark></span></li>`
}

function capCard(link: Cap): string {
  const text = link.from && link.to
    ? `${escape(staffName(link.from))} works one shift fewer and ${escape(staffName(link.to))} one more, within their shift caps`
    : link.from ? `${escape(staffName(link.from))} works one shift fewer`
      : `${escape(staffName(link.to ?? null))} works one more shift, within their cap`
  return `<li class="move cap"><span class="step" aria-hidden="true">⇄</span><span class="where"><small>Shift totals</small> ${text}</span></li>`
}

const shownMoves = 12

function chain(label: string, title: string, note: string, links: Link[]): string {
  let step = 0
  const items = links.map(link => 'cap' in link ? capCard(link) : moveCard(link, ++step))
  // Large rosters can change hundreds of seats; the full list stays one click away in Review all changes.
  const more = items.length <= shownMoves ? ''
    : `<li class="move more"><button class="text-button" data-action="all-changes">${items.length - shownMoves} more changes</button></li>`
  return `<section class="moves" aria-label="${label}"><div class="moves-head"><h3>${title}</h3><p>${note}</p></div>`
    + `<ol>${items.slice(0, shownMoves).join('')}${more}</ol></section>`
}

/** Groups the certificate's arcs into seat moves; consecutive shift-cap arcs pair into one card. */
function certifiedLinks(): Link[] {
  const links: Link[] = []
  for (const step of state.exchange) {
    if ('quota' in step) {
      const side = step.direction === 'remove' ? 'from' : 'to'
      const last = links.at(-1)
      if (last && 'cap' in last && !last[side]) last[side] = step.staffId
      else links.push({ cap: true, [side]: step.staffId })
      continue
    }
    let move = links.find((link): link is Move => !('cap' in link) && link.seatId === step.seatId)
    if (!move) {
      move = { blockId: step.blockId, seatId: step.seatId, from: null, to: null }
      links.push(move)
    }
    if (step.direction === 'add') move.to = step.staffId
    else move.from = step.staffId
  }
  return links
}

/** Follows the selected seat's new assignee back to the post they left, while that post is unique. */
function handoffLinks(roster: Roster, plan: Plan): Move[] {
  let index = roster.seats.findIndex(seat => seat.id === state.seat)
  if (index < 0 || roster.seats[index].published === plan.assignments[index]) return []
  const seen = new Set<number>()
  const moves: Move[] = []
  while (index >= 0 && !seen.has(index)) {
    seen.add(index)
    const seat = roster.seats[index]
    const assignee = plan.assignments[index]
    if (assignee === seat.published) break
    moves.push({ blockId: seat.blockId, seatId: seat.id, from: seat.published, to: assignee })
    if (!assignee) break
    const formerPosts = roster.seats.flatMap((item, former) => item.blockId === seat.blockId && item.published === assignee ? [former] : [])
    index = formerPosts.length === 1 ? formerPosts[0] : -1
  }
  return moves.length < 2 ? [] : moves
}

export function graphView(roster: Roster, plan: Plan, base: Plan): string {
  const common = { roster, after: plan, block: state.block, seat: state.seat, exchange: state.exchange }
  if (!state.condition) {
    return renderGraph({
      ...common, exchange: [], before: roster.seats.map(seat => seat.published), delta: null,
      title: 'Repair on the flow network',
      note: 'Each arc is a person taking a post. The repair releases the red arcs and adds the green ones, '
        + 'and the certificate shows that no cheaper set of arcs exists.',
    })
  }
  if (state.exchange.length) {
    return renderGraph({
      ...common, before: base.assignments, delta: plan.cost - base.cost,
      title: 'Certified exchange cycle',
      note: 'The cheapest residual cycle from the best repair to this choice, read from the proof. The moving dot walks it in order.',
    })
  }
  const joint = state.condition.kind === 'joint'
  return renderGraph({
    ...common, exchange: [], before: base.assignments, delta: null,
    title: joint ? 'Joint repair on the flow network' : 'Same as the best repair',
    note: joint ? 'All conditions are applied together and the network is solved again against the published roster.'
      : 'This condition already holds in the best repair, so no arc changes.',
  })
}

export function renderMoves(roster: Roster, plan: Plan, base: Plan): string {
  if (state.exchange.length) {
    return chain('Certified exchange across time blocks', 'Certified exchange',
      'The cheapest chain of moves from the best repair to this choice. It closes into one cycle, and the proof checks that no cheaper cycle exists.',
      certifiedLinks())
  }
  if (state.condition?.kind === 'joint') {
    const moves = roster.seats.flatMap((seat, index) => plan.assignments[index] === base.assignments[index] ? []
      : [{ blockId: seat.blockId, seatId: seat.id, from: base.assignments[index], to: plan.assignments[index] }])
    if (!moves.length) return ''
    return chain('Joint changes across time blocks', 'Joint changes', 'Every seat that differs from the best repair once all conditions hold together.', moves)
  }
  const handoff = handoffLinks(roster, plan)
  const shown = new Set(handoff.map(move => move.seatId))
  const others = roster.seats.flatMap((seat, index) => {
    if (shown.has(seat.id) || seat.blockId === state.block || seat.published === plan.assignments[index]) return []
    return [{ blockId: seat.blockId, seatId: seat.id, from: seat.published, to: plan.assignments[index] }]
  })
  const handoffPanel = handoff.length
    ? chain('Linked changes in this block', 'Handoff sequence', 'Filling one seat moves the next person along until every post is covered.', handoff) : ''
  const othersPanel = others.length
    ? chain('Other blocks affected', 'Other blocks affected', 'Changes in other blocks that belong to the same repair.', others) : ''
  return handoffPanel + othersPanel
}
