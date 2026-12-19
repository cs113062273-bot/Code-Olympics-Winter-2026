import type { Objective, Plan, Roster, Seat, Condition } from '../domain.ts'
import type { Backup, Choice, Proof } from '../engine.ts'
import type { ExchangeStep } from '../exchange.ts'
import { renderGraph } from './graph.ts'

export type Tamper = { running: true } | { running: false; label: string; message: string; accepted: boolean }
export type Check =
  | { status: 'idle' | 'checking' }
  | { status: 'verified'; kind: string; edges: number; ms: number; tamper?: Tamper }
  | { status: 'failed'; message: string }

export const state: {
  roster?: Roster; base?: Plan; plan?: Plan; block: string; seat: string; choices: Choice[]; backups: Backup[]
  proof?: Proof; exchange: ExchangeStep[]; mode: 'choices' | 'backup'; origin: string; condition: Condition | null; error?: string; busy: boolean
  samples: Array<{ title: string; summary: string }>; solveMs?: number; query?: { count: number; ms: number }; check: Check
} = { block: '', seat: '', choices: [], backups: [], mode: 'choices', origin: 'Sample scenario', exchange: [], condition: null, busy: true, samples: [], check: { status: 'idle' } }

const characters: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
export const escape = (value: string) => value.replace(/[&<>"']/g, character => characters[character])
export const staffName = (id: string | null) => state.roster?.staff.find(person => person.id === id)?.name ?? 'Unfilled'
export const seatName = (id: string) => state.roster?.seats.find(seat => seat.id === id)?.label ?? 'Seat'
export const time = (iso: string) => iso.slice(11, 16)
const date = (iso: string) => new Intl.DateTimeFormat('en', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(iso))
const plurals: Record<string, string> = { person: 'people' }
const count = (n: number, noun: string) => `${n} ${n === 1 ? noun : plurals[noun] ?? `${noun}s`}`
const decimal = new Intl.NumberFormat('en', { maximumSignificantDigits: 2 })
const whole = new Intl.NumberFormat('en')
export const duration = (ms: number) => ms >= 5_400_000 ? `${decimal.format(ms / 3_600_000)} h` : ms >= 90_000 ? `${whole.format(Math.round(ms / 60_000))} min` : ms >= 1000 ? `${decimal.format(ms / 1000)} s` : `${ms < 10 ? decimal.format(ms) : whole.format(Math.round(ms))} ms`
const blockLabel = (id: string) => state.roster?.blocks.find(block => block.id === id)?.label ?? id

function initials(id: string) {
  return staffName(id).split(/\s+/).slice(0, 2).map(word => [...word][0]).join('').toUpperCase()
}

function avatar(id: string): string {
  const tone = [...id].reduce((sum, character) => sum + character.charCodeAt(0), 0) % 5
  return `<span class="avatar tone-${tone}" aria-hidden="true">${escape(initials(id))}</span>`
}

function reference(plan: Objective, base: Objective): string {
  const critical = plan.critical - base.critical
  if (critical) return critical === 1 ? '1 more critical vacancy' : `${Math.abs(critical)} ${critical > 0 ? 'more' : 'fewer'} critical vacancies`
  const regular = plan.regular - base.regular
  if (regular) return regular === 1 ? '1 more standard vacancy' : `${Math.abs(regular)} ${regular > 0 ? 'more' : 'fewer'} standard vacancies`
  const changed = plan.changed - base.changed
  return changed ? `${Math.abs(changed)} ${changed > 0 ? 'additional' : 'fewer'} ${Math.abs(changed) === 1 ? 'change' : 'changes'}` : 'Same optimal cost'
}

function person(id: string | null, extra = '', marked = false) {
  if (!id) return '<span class="unfilled">Unfilled</span>'
  const name = escape(staffName(id))
  return `<span class="assignment">${avatar(id)}${marked ? `<mark>${name}</mark>` : `<span>${name}</span>`}${extra}</span>`
}

function renderRow(seat: Seat, index: number, plan: Plan, roster: Roster): string {
  const id = plan.assignments[index]
  const changed = id !== seat.published
  const absent = roster.absences.some(item => item.staffId === seat.published && item.blockId === seat.blockId)
  const tag = absent ? '<span class="tag absence">Absent</span>' : seat.locked ? '<span class="tag">Locked</span>' : ''
  return `<tr class="${state.seat === seat.id ? 'selected ' : ''}${changed ? 'changed' : ''}">
      <td><button class="row-button" data-action="seat" data-id="${seat.id}" aria-pressed="${state.seat === seat.id}"><span>${escape(seat.label)}</span>${seat.critical ? '<small>Critical post</small>' : ''}</button></td>
      <td class="${changed && seat.published ? 'was' : ''}">${person(seat.published, tag)}</td>
      <td class="arrow" aria-hidden="true">${changed ? '→' : ''}</td>
      <td>${person(id, '', changed)}</td>
    </tr>`
}

function renderChoice(candidate: Choice, base: Plan): string {
  const selected = state.condition?.kind === 'assign' && state.condition.seatId === state.seat && state.condition.staffId === candidate.staffId
  const basePerson = state.roster?.seats.findIndex(seat => seat.id === state.seat) ?? -1
  const recommended = base.assignments[basePerson] === candidate.staffId
  const objective = candidate.objective
  const detail = objective ? (recommended ? 'Best repair' : reference(objective, base.objective)) : 'No feasible repair'
  const tone = !objective ? 'impossible' : recommended || candidate.delta === 0 ? 'best' : objective.critical > base.objective.critical || objective.regular > base.objective.regular ? 'risk' : ''
  return `<button class="choice ${tone} ${selected ? 'chosen' : ''}" data-action="assign" data-id="${candidate.staffId}" aria-pressed="${selected}">
    ${avatar(candidate.staffId)}<span class="choice-body"><strong>${escape(staffName(candidate.staffId))}</strong><small>${detail}</small></span>
    <span class="choice-score">${objective ? `${objective.changed}<small>${objective.changed === 1 ? 'change' : 'changes'}</small>` : '<small>Not possible</small>'}</span></button>`
}

function renderBackup(entry: Backup, base: Plan): string {
  const selected = state.condition?.kind === 'decline' && state.condition.blockId === entry.blockId && state.condition.staffId === entry.staffId
  const addedCritical = entry.objective ? entry.objective.critical - base.objective.critical : 0
  const line = entry.objective ? (entry.delta === 0 ? 'Covered at the same cost' : reference(entry.objective, base.objective)) : 'Blocked by a locked assignment'
  return `<button class="choice backup-choice ${entry.blocked ? 'blocked-choice' : addedCritical > 0 ? 'risk' : entry.delta === 0 ? 'best' : ''} ${selected ? 'chosen' : ''}" data-action="decline" data-id="${entry.staffId}" aria-pressed="${selected}">
    ${avatar(entry.staffId)}<span class="choice-body"><strong>${escape(staffName(entry.staffId))}</strong><small class="${addedCritical > 0 || entry.blocked ? 'risk-text' : ''}">${line}</small></span><span class="go" aria-hidden="true">→</span></button>`
}

function renderBackups(base: Plan) {
  const blocked = state.backups.filter(entry => entry.blocked)
  const viable = state.backups.filter(entry => !entry.blocked)
  return [
    blocked.length ? '<h3 class="risk-group">Locked: needs action</h3>' + blocked.map(entry => renderBackup(entry, base)).join('') : '',
    viable.length ? (blocked.length ? '<h3 class="risk-group">Other assignees</h3>' : '') + viable.map(entry => renderBackup(entry, base)).join('') : '',
  ].join('') || '<div class="empty">No active assignments in this block.</div>'
}

interface Move { blockId: string; seatId: string; from: string | null; to: string | null }
type Link = Move | { cap: true; from?: string; to?: string }

function moveCard(move: Move, step: number): string {
  return `<li class="move"><span class="step" aria-hidden="true">${step}</span><span class="where"><small>${escape(blockLabel(move.blockId))}</small> ${escape(seatName(move.seatId))}</span>
    <span class="swap"><s>${escape(move.from ? staffName(move.from) : 'Empty')}</s><span aria-label="to">→</span><mark>${escape(move.to ? staffName(move.to) : 'Unfilled')}</mark></span></li>`
}

function capCard(link: { from?: string; to?: string }): string {
  const text = link.from && link.to ? `${escape(staffName(link.from))} works one shift fewer and ${escape(staffName(link.to))} one more, within their shift caps`
    : link.from ? `${escape(staffName(link.from))} works one shift fewer` : `${escape(staffName(link.to ?? null))} works one more shift, within their cap`
  return `<li class="move cap"><span class="step" aria-hidden="true">⇄</span><span class="where"><small>Shift totals</small> ${text}</span></li>`
}

const shownMoves = 12

function chain(label: string, title: string, note: string, links: Link[]): string {
  let step = 0
  const items = links.map(link => 'cap' in link ? capCard(link) : moveCard(link, ++step))
  // Large rosters can change hundreds of seats; the full list stays one click away in Review all changes.
  const more = items.length > shownMoves ? `<li class="move more"><button class="text-button" data-action="all-changes">${items.length - shownMoves} more changes</button></li>` : ''
  return `<section class="moves" aria-label="${label}"><div class="moves-head"><h3>${title}</h3><p>${note}</p></div><ol>${items.slice(0, shownMoves).join('')}${more}</ol></section>`
}

function certifiedLinks(): Link[] {
  const links: Link[] = []
  for (const step of state.exchange) {
    if ('quota' in step) {
      const last = links.at(-1)
      if (last && 'cap' in last && !(step.direction === 'remove' ? last.from : last.to)) last[step.direction === 'remove' ? 'from' : 'to'] = step.staffId
      else links.push(step.direction === 'remove' ? { cap: true, from: step.staffId } : { cap: true, to: step.staffId })
      continue
    }
    let move = links.find((link): link is Move => !('cap' in link) && link.seatId === step.seatId)
    if (!move) { move = { blockId: step.blockId, seatId: step.seatId, from: null, to: null }; links.push(move) }
    if (step.direction === 'add') move.to = step.staffId
    else move.from = step.staffId
  }
  return links
}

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

function graphView(roster: Roster, plan: Plan, base: Plan): string {
  const common = { roster, after: plan, block: state.block, seat: state.seat, exchange: state.exchange }
  if (!state.condition) {
    return renderGraph({ ...common, exchange: [], before: roster.seats.map(seat => seat.published), delta: null, title: 'Repair on the flow network',
      note: 'Each arc is a person taking a post. The repair releases the red arcs and adds the green ones, and the certificate shows that no cheaper set of arcs exists.' })
  }
  if (state.exchange.length) {
    return renderGraph({ ...common, before: base.assignments, delta: plan.cost - base.cost, title: 'Certified exchange cycle',
      note: 'The cheapest residual cycle from the best repair to this choice, read from the proof. The moving dot walks it in order.' })
  }
  return renderGraph({ ...common, exchange: [], before: base.assignments, delta: null,
    title: state.condition.kind === 'joint' ? 'Joint repair on the flow network' : 'Same as the best repair',
    note: state.condition.kind === 'joint' ? 'All conditions are applied together and the network is solved again against the published roster.' : 'This condition already holds in the best repair, so no arc changes.' })
}

function renderMoves(roster: Roster, plan: Plan, base: Plan): string {
  if (state.exchange.length) {
    return chain('Certified exchange across time blocks', 'Certified exchange', 'The cheapest chain of moves from the best repair to this choice. It closes into one cycle, and the proof checks that no cheaper cycle exists.', certifiedLinks())
  }
  if (state.condition?.kind === 'joint') {
    const moves = roster.seats.flatMap((seat, index) => plan.assignments[index] === base.assignments[index] ? [] : [{ blockId: seat.blockId, seatId: seat.id, from: base.assignments[index], to: plan.assignments[index] }])
    return moves.length ? chain('Joint changes across time blocks', 'Joint changes', 'Every seat that differs from the best repair once all conditions hold together.', moves) : ''
  }
  const handoff = handoffLinks(roster, plan)
  const shown = new Set(handoff.map(move => move.seatId))
  const others = roster.seats.flatMap((seat, index) => shown.has(seat.id) || seat.blockId === state.block || seat.published === plan.assignments[index] ? []
    : [{ blockId: seat.blockId, seatId: seat.id, from: seat.published, to: plan.assignments[index] }])
  return (handoff.length ? chain('Linked changes in this block', 'Handoff sequence', 'Filling one seat moves the next person along until every post is covered.', handoff) : '')
    + (others.length ? chain('Other blocks affected', 'Other blocks affected', 'Changes in other blocks that belong to the same repair.', others) : '')
}

const checkLists: Record<string, string[]> = {
  base: ['Every skill, cap, lock and absence is respected', 'No cheaper repair exists: every residual edge has a nonnegative reduced cost', 'Cost recomputed from the roster rules'],
  path: ['The best repair is optimal', 'This change uses the cheapest exchange cycle: every distance label holds', 'New roster recomputed from the roster rules'],
  cut: ['The best repair is optimal', 'No exchange can make this change: no residual edge leaves the cut'],
  rule: ['A roster rule blocks this change before any search'],
  'joint-flow': ['Every condition holds in the joint repair', 'No cheaper joint repair exists: every residual edge has a nonnegative reduced cost', 'Cost recomputed from the roster rules'],
  'joint-cut': ['No repair satisfies every condition: the cut has less capacity than the seats it must fill'],
  'joint-rule': ['The conditions conflict with a roster rule'],
}

function renderCertificate(failed: boolean): string {
  const check = state.check
  const title = failed ? 'Infeasible' : 'Optimal'
  if (check.status !== 'verified') {
    const text = check.status === 'failed' ? `Proof rejected: ${check.message}` : 'Checking the proof…'
    return `<section class="certificate ${check.status === 'failed' ? 'rejected' : 'pending'}" aria-label="Proof" aria-live="polite"><div class="cert-head"><span class="seal" aria-hidden="true">${check.status === 'failed' ? '!' : '…'}</span><div><strong>${escape(text)}</strong></div></div></section>`
  }
  const tamper = check.tamper
  const tamperText = !tamper ? '' : tamper.running ? '<p class="tamper">Checking the altered proof…</p>'
    : `<p class="tamper ${tamper.accepted ? 'accepted' : ''}"><strong>${escape(tamper.label)}.</strong> ${tamper.accepted ? 'The verifier accepted the change.' : `Rejected: ${escape(tamper.message)}`}</p>`
  return `<section class="certificate" aria-label="Proof" aria-live="polite">
    <div class="cert-head"><span class="seal" aria-hidden="true">✓</span><div><strong>${title}, verified</strong><small>${whole.format(check.edges)} edges checked in ${duration(check.ms)} by a verifier that never runs the solver</small></div></div>
    <ul class="checks">${(checkLists[check.kind] ?? checkLists.base).map(item => `<li>${escape(item)}</li>`).join('')}</ul>
    ${tamperText}
    <div class="cert-actions"><button class="button secondary" data-action="tamper" ${state.busy || tamper?.running ? 'disabled' : ''}>Tamper with proof</button><button class="button quiet" data-action="proof" ${state.busy ? 'disabled' : ''}>View proof</button></div>
  </section>`
}

let pendingFocus: { action: string; id?: string } | undefined

export function render() {
  const workspace = document.querySelector<HTMLElement>('#workspace')!
  const dialog = document.querySelector<HTMLDialogElement>('#dialog')!
  const { roster, base, plan } = state
  if (!roster || !base || !plan) {
    workspace.innerHTML = `<div class="loading">${escape(state.error ?? 'Loading roster…')}</div>`
    workspace.setAttribute('aria-busy', String(state.busy))
    return
  }
  const active = document.activeElement
  const previousFocus = active instanceof HTMLButtonElement && workspace.contains(active) ? active.dataset : undefined
  if (previousFocus?.action) pendingFocus = { action: previousFocus.action, id: previousFocus.id }
  const block = roster.blocks.find(item => item.id === state.block)
  const targetSeat = roster.seats.find(item => item.id === state.seat)
  const baseReplacement = targetSeat ? base.assignments[roster.seats.indexOf(targetSeat)] : null
  const changedInBlock = roster.seats.filter((seat, index) => seat.blockId === state.block && seat.published !== plan.assignments[index]).length
  const byBlock = new Map(roster.blocks.map(item => [item.id, 0]))
  roster.seats.forEach((seat, index) => {
    if (seat.published !== plan.assignments[index]) byBlock.set(seat.blockId, (byBlock.get(seat.blockId) ?? 0) + 1)
  })
  const open = plan.objective.critical + plan.objective.regular
  const absences = roster.absences.filter(item => item.blockId === state.block)
  const lockAvailable = targetSeat?.published && !absences.some(item => item.staffId === targetSeat.published)
  const scenario = state.condition?.kind === 'assign' ? `${staffName(state.condition.staffId)} → ${seatName(state.condition.seatId)}`
    : state.condition?.kind === 'decline' ? `If ${staffName(state.condition.staffId)} can’t come`
      : state.condition?.kind === 'joint' ? `Joint scenario, ${count(state.condition.actions.length, 'condition')}` : 'Best repair'
  const failed = state.proof?.outcome.status === 'impossible' ? state.proof.outcome.reason : ''
  const firstDay = [...roster.blocks].sort((a, b) => a.start.localeCompare(b.start))[0]
  const sample = state.origin === 'Sample scenario'
  const query = state.query && !state.busy ? `<p class="timing">${state.mode === 'choices' ? `${count(state.query.count, 'person')} ranked by exact cost` : `${count(state.query.count, 'assignee')} checked`} in ${duration(state.query.ms)}, from one solve</p>` : ''
  workspace.setAttribute('aria-busy', String(state.busy))
  workspace.innerHTML = `
    <nav class="samples" aria-label="Rosters">${state.samples.map((item, index) => `<button data-action="example" data-id="${index}" aria-pressed="${sample && roster.title === item.title}" title="${escape(item.summary)}">${escape(item.title)}</button>`).join('')}${sample ? '' : `<span class="own" aria-current="true">${escape(state.origin)}</span>`}</nav>
    <section class="heading">
      <div class="title-block"><h1>${escape(roster.title)}</h1>
        <p class="event-meta">${firstDay ? `<span>${date(firstDay.start)}</span>` : ''}<span>${count(roster.blocks.length, 'block')}, ${count(roster.seats.length, 'post')}, ${count(roster.staff.length, 'person')}</span>${state.solveMs !== undefined ? `<span>Best repair solved in ${duration(state.solveMs)}</span>` : ''}</p></div>
    <section class="metrics" aria-label="Roster summary">
      <div class="metric"><span>Seats covered</span><strong>${roster.seats.length - open}<em>/${roster.seats.length}</em></strong></div>
      <div class="metric"><span>Seats changed</span><strong>${plan.objective.changed}</strong></div>
      <div class="metric"><span>Critical vacancies</span><strong class="${plan.objective.critical ? 'risk-text' : ''}">${plan.objective.critical}</strong></div>
      <div class="metric scenario ${state.condition ? 'active' : ''}"><span>Viewing</span><strong>${escape(failed ? 'Best repair' : scenario)}</strong>${state.condition ? '<button class="button micro" data-action="reset">Back to best repair</button>' : ''}</div>
    </section>
    </section>
    ${state.error || failed ? `<div class="alert" role="alert">${escape(state.error ?? failed)}</div>` : ''}
    <div class="work-grid">
      <div class="board-column">
        <section class="panel schedule" aria-labelledby="schedule-title">
          <div class="panel-head"><h2 id="schedule-title">Shift board</h2>${changedInBlock ? `<span class="pill">${count(changedInBlock, 'change')} in this block</span>` : ''}
            <div class="page-actions">${state.busy ? '<button class="button secondary" data-action="cancel">Cancel calculation</button>' : ''}<button class="button secondary" data-action="export" ${failed || state.busy ? 'disabled' : ''}>Export</button><button class="button primary" data-action="absence" ${block ? '' : 'disabled'}>Report absence</button></div></div>
          <div class="block-tabs" aria-label="Schedule blocks">${[...roster.blocks].sort((a, b) => a.start.localeCompare(b.start)).map(item => `<button class="block-tab" data-action="block" data-id="${item.id}" aria-pressed="${state.block === item.id}"><strong>${escape(item.label)}${byBlock.get(item.id) ? `<span class="tab-change" title="${count(byBlock.get(item.id)!, 'change')}">${byBlock.get(item.id)}</span>` : ''}</strong><small>${time(item.start)}–${time(item.end)}</small></button>`).join('')}</div>
          ${absences.length ? `<div class="incident-bar"><strong>${count(absences.length, 'absence')}</strong><div>${absences.map(item => `<button class="absence-chip" data-action="undo-absence" data-id="${item.staffId}" aria-label="Remove absence for ${escape(staffName(item.staffId))}">${escape(staffName(item.staffId))}<span aria-hidden="true">×</span></button>`).join('')}</div></div>` : ''}
          <div class="table-scroll"><table><thead><tr><th scope="col">Post</th><th scope="col">Published</th><th aria-hidden="true"></th><th scope="col">Repaired</th></tr></thead><tbody>
            ${roster.seats.map((seat, index) => seat.blockId === state.block ? renderRow(seat, index, plan, roster) : '').join('') || '<tr><td colspan="4" class="empty">No posts in this block.</td></tr>'}
          </tbody></table></div>
          <div class="schedule-foot"><span><mark>Name</mark> changed from the published roster</span><span>${plan.objective.changed ? '<button class="text-button" data-action="all-changes">Review all changes</button>' : ''}${targetSeat && lockAvailable ? `<button class="text-button" data-action="lock">${targetSeat.locked ? 'Unlock' : 'Lock'} ${escape(targetSeat.label)}</button>` : ''}</span></div>
        </section>
        ${failed ? '' : graphView(roster, plan, base)}
        ${failed ? '' : renderMoves(roster, plan, base)}
      </div>
      <aside class="panel analysis" aria-label="Alternatives and proof">
        <div class="view-tabs" aria-label="Alternatives view"><button data-action="choices" aria-pressed="${state.mode === 'choices'}">Replacements</button><button data-action="backup" aria-pressed="${state.mode === 'backup'}">Backup risk</button><button data-action="joint" aria-haspopup="dialog">Joint scenario</button></div>
        <div class="analysis-content"><h2>${escape(state.mode === 'choices' ? (targetSeat ? `Who covers ${targetSeat.label}?` : 'Replacements') : 'If someone can’t come')}</h2>
        ${query || `<p class="timing">${state.busy ? 'Calculating…' : state.mode === 'choices' ? 'Pick a post on the shift board.' : ''}</p>`}
        <div class="choice-list">${state.busy ? '' : state.mode === 'choices' ? state.choices.map(candidate => renderChoice(candidate, base)).join('') || '<div class="empty">No eligible replacements for this post.</div>' : renderBackups(base)}</div>
        ${state.mode === 'choices' && targetSeat && !targetSeat.locked && baseReplacement ? `<button class="text-button decline" data-action="decline" data-id="${baseReplacement}">What if ${escape(staffName(baseReplacement).split(' ')[0])} can’t come?</button>` : ''}
        </div>
        ${renderCertificate(Boolean(failed))}
      </aside>
    </div>`
  if (pendingFocus && (previousFocus || document.activeElement === document.body) && !dialog.open) {
    const { action, id } = pendingFocus
    const buttons = [...workspace.querySelectorAll<HTMLButtonElement>('button[data-action]')]
    const replacement = buttons.find(button => button.dataset.action === action && button.dataset.id === id && !button.disabled)
      ?? (!state.busy && action === 'decline' ? buttons.find(button => button.dataset.action === 'backup') : undefined)
    replacement?.focus({ preventScroll: true })
  }
  if (!state.busy) pendingFocus = undefined
}
