import type { Objective, Plan, Roster, Seat, Condition } from '../domain.ts'
import type { Backup, Choice, Proof } from '../engine.ts'
import type { ExchangeStep } from '../exchange.ts'


export const state: {
  roster?: Roster; base?: Plan; plan?: Plan; block: string; seat: string; choices: Choice[]; backups: Backup[]
  proof?: Proof; exchange: ExchangeStep[]; mode: 'choices' | 'backup'; origin: string; condition: Condition | null; error?: string; busy: boolean
} = { block: '', seat: '', choices: [], backups: [], mode: 'choices', origin: 'Sample scenario', exchange: [], condition: null, busy: true }

const characters: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
export const escape = (value: string) => value.replace(/[&<>"']/g, character => characters[character])
export const staffName = (id: string | null) => state.roster?.staff.find(person => person.id === id)?.name ?? 'Unfilled'
export const seatName = (id: string) => state.roster?.seats.find(seat => seat.id === id)?.label ?? 'Seat'
export const time = (iso: string) => iso.slice(11, 16)
const date = (iso: string) => new Intl.DateTimeFormat('en', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(iso))
const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`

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

function assignment(id: string | null, extra: string) {
  return id ? `<span class="assignment">${avatar(id)}<span>${escape(staffName(id))}</span>${extra}</span>` : '<span class="unfilled">Unfilled</span>'
}

function renderRow(seat: Seat, index: number, plan: Plan, roster: Roster): string {
  const id = plan.assignments[index]
  const changed = id !== seat.published
  const absent = roster.absences.some(item => item.staffId === seat.published && item.blockId === seat.blockId)
  const tag = absent ? '<span class="inline-tag absence">Absent</span>' : seat.locked ? '<span class="inline-tag">Locked</span>' : ''
  return `<tr class="${state.seat === seat.id ? 'selected ' : ''}${changed ? 'changed' : ''}">
      <td><button class="row-button" data-action="seat" data-id="${seat.id}" aria-pressed="${state.seat === seat.id}"><span>${escape(seat.label)}</span>${seat.critical ? '<small>Critical post</small>' : ''}</button></td>
      <td>${assignment(seat.published, tag)}</td>
      <td class="arrow" aria-hidden="true">${changed ? '→' : '·'}</td>
      <td>${assignment(id, '')}</td>
    </tr>`
}

function renderChoice(candidate: Choice, base: Plan): string {
  const selected = state.condition?.kind === 'assign' && state.condition.seatId === state.seat && state.condition.staffId === candidate.staffId
  const basePerson = state.roster?.seats.findIndex(seat => seat.id === state.seat) ?? -1
  const recommended = base.assignments[basePerson] === candidate.staffId
  const objective = candidate.objective
  const detail = objective ? (recommended ? 'Best repair' : reference(objective, base.objective)) : 'No feasible repair'
  return `<button class="choice ${selected ? 'chosen' : ''}" data-action="assign" data-id="${candidate.staffId}" aria-pressed="${selected}">
    ${avatar(candidate.staffId)}<span class="choice-body"><strong>${escape(staffName(candidate.staffId))}</strong><small>${detail}</small></span>
    <span class="choice-score">${objective ? `${objective.changed}<small>changed</small>` : '—'}</span></button>`
}

function renderBackup(entry: Backup, base: Plan): string {
  const selected = state.condition?.kind === 'decline' && state.condition.blockId === entry.blockId && state.condition.staffId === entry.staffId
  const addedCritical = entry.objective ? entry.objective.critical - base.objective.critical : 0
  const line = entry.objective ? (entry.delta === 0 ? 'Covered at the same cost' : reference(entry.objective, base.objective)) : 'Blocked by a locked assignment'
  return `<button class="choice backup-choice ${entry.blocked ? 'blocked-choice' : ''} ${selected ? 'chosen' : ''}" data-action="decline" data-id="${entry.staffId}" aria-pressed="${selected}">
    ${avatar(entry.staffId)}<span class="choice-body"><strong>${escape(staffName(entry.staffId))}</strong><small class="${addedCritical > 0 ? 'risk-text' : ''}">${line}</small></span><span aria-hidden="true">→</span></button>`
}

function renderHandoff(roster: Roster, plan: Plan): string {
  let index = roster.seats.findIndex(seat => seat.id === state.seat)
  if (index < 0 || roster.seats[index].published === plan.assignments[index]) return ''
  const seen = new Set<number>()
  const steps: string[] = []
  while (index >= 0 && !seen.has(index)) {
    seen.add(index)
    const seat = roster.seats[index]
    const person = plan.assignments[index]
    if (person === seat.published) break
    steps.push(`<li><span>${escape(seat.label)}</span><strong class="${person ? '' : 'risk-text'}">${escape(staffName(person))}</strong></li>`)
    if (!person) break
    const formerPosts = roster.seats.flatMap((item, former) => item.blockId === seat.blockId && item.published === person ? [former] : [])
    index = formerPosts.length === 1 ? formerPosts[0] : -1
  }
  if (steps.length < 2) return ''
  return `<section class="handoff" aria-label="Linked changes in this block"><h3>Handoff sequence</h3><ol>${steps.join('')}</ol></section>`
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
      : state.condition?.kind === 'joint' ? `Joint scenario · ${count(state.condition.actions.length, 'condition')}` : 'Minimum-disruption repair'
  const failed = state.proof?.outcome.status === 'impossible' ? state.proof.outcome.reason : ''
  workspace.setAttribute('aria-busy', String(state.busy))
  workspace.innerHTML = `
    <section class="heading"><div>
      <p class="overline">${escape(state.origin)}</p><h1>Roster repair</h1>
      <p class="event-name">${escape(roster.title)}${block ? `<span aria-hidden="true">/</span>${date(block.start)}` : ''}</p>
    </div><div class="page-actions">
      <button class="button secondary" data-action="export" ${failed || state.busy ? 'disabled' : ''}><span aria-hidden="true">↓</span> Export</button>
      ${state.busy ? '<button class="button secondary" data-action="cancel">Cancel calculation</button>' : ''}<button class="button primary" data-action="absence" ${block ? '' : 'disabled'}><span aria-hidden="true">＋</span> Report absence</button>
    </div></section>
    <section class="metrics" aria-label="Roster summary">
      <div class="metric"><span class="metric-icon coverage" aria-hidden="true">✓</span><div><span>Seats covered</span><strong>${roster.seats.length - open}<em> / ${roster.seats.length}</em></strong></div></div>
      <div class="metric"><span class="metric-icon moves" aria-hidden="true">⇄</span><div><span>Seats changed</span><strong>${plan.objective.changed}</strong></div></div>
      <div class="metric"><span class="metric-icon critical" aria-hidden="true">!</span><div><span>Critical vacancies</span><strong class="${plan.objective.critical ? 'risk-text' : ''}">${plan.objective.critical}</strong></div></div>
      <div class="metric scenario"><span class="scenario-dot ${failed ? 'warning' : ''}" aria-hidden="true"></span><div><span>Viewing</span><strong>${escape(failed ? 'Base repair' : scenario)}</strong></div>${state.condition ? '<button class="button micro" data-action="reset">Reset</button>' : ''}</div>
    </section>
    ${state.error || failed ? `<div class="alert" role="alert">${escape(state.error ?? failed)}</div>` : ''}
    <div class="work-grid">
      <section class="panel schedule" aria-labelledby="schedule-title">
        <div class="panel-head"><div><h2 id="schedule-title">Shift board</h2><p>Published assignments and proposed changes</p></div>${changedInBlock ? `<span class="pill changed-pill">${count(changedInBlock, 'change')} in block</span>` : ''}</div>
        <div class="block-tabs" aria-label="Schedule blocks">${[...roster.blocks].sort((a, b) => a.start.localeCompare(b.start)).map(item => `<button class="block-tab" data-action="block" data-id="${item.id}" aria-pressed="${state.block === item.id}"><strong>${escape(item.label)}${byBlock.get(item.id) ? `<span class="tab-change" title="${count(byBlock.get(item.id)!, 'change')}">${byBlock.get(item.id)}</span>` : ''}</strong><small>${time(item.start)}–${time(item.end)}</small></button>`).join('')}</div>
        ${absences.length ? `<div class="incident-bar"><span class="incident-dot"></span><strong>${count(absences.length, 'absence')}</strong><div>${absences.map(item => `<button class="absence-chip" data-action="undo-absence" data-id="${item.staffId}" aria-label="Remove absence for ${escape(staffName(item.staffId))}">${escape(staffName(item.staffId))}<span aria-hidden="true">×</span></button>`).join('')}</div></div>` : ''}
        <div class="table-scroll"><table><thead><tr><th scope="col">Post</th><th scope="col">Published</th><th aria-hidden="true"></th><th scope="col">Repaired</th></tr></thead><tbody>
          ${roster.seats.map((seat, index) => seat.blockId === state.block ? renderRow(seat, index, plan, roster) : '').join('') || '<tr><td colspan="4" class="empty">No posts in this block.</td></tr>'}
        </tbody></table></div>
        <div class="schedule-foot"><span><i></i> Changed assignment</span><span>${plan.objective.changed ? '<button class="text-button" data-action="all-changes">Review all changes</button>' : ''}${targetSeat && lockAvailable ? `<button class="text-button" data-action="lock">${targetSeat.locked ? 'Unlock' : 'Lock'} ${escape(targetSeat.label)}</button>` : ''}</span></div>
      </section>
      <aside class="panel analysis" aria-label="Alternatives and proof">
        <div class="view-tabs" aria-label="Alternatives view"><button data-action="choices" aria-pressed="${state.mode === 'choices'}">Replacements</button><button data-action="backup" aria-pressed="${state.mode === 'backup'}">Backup risk</button><button data-action="joint" aria-haspopup="dialog">Joint scenario</button></div>
        <div class="analysis-content"><h2>${escape(state.mode === 'choices' ? (targetSeat?.label ?? 'Replacements') : 'If someone can’t come')}</h2>
        <p>${escape(state.mode === 'choices' ? 'Compare the best repair for each person.' : 'Check each current assignee’s impact on coverage.')}</p>
        <div class="choice-list">${state.busy ? '<div class="empty">Calculating…</div>' : state.mode === 'choices' ? state.choices.map(candidate => renderChoice(candidate, base)).join('') || '<div class="empty">No eligible replacements for this post.</div>' : renderBackups(base)}</div>
        ${state.mode === 'choices' && targetSeat && !targetSeat.locked && baseReplacement ? `<button class="text-button decline" data-action="decline" data-id="${baseReplacement}">What if ${escape(staffName(baseReplacement).split(' ')[0])} can’t come? <span aria-hidden="true">→</span></button>` : ''}
        </div>
        ${failed ? '' : renderExchange(roster, plan, base)}
        <div class="proof-box"><span class="proof-icon" aria-hidden="true">◇</span><div><strong>${failed ? 'Infeasibility proof' : 'Optimality proof'}</strong><small>Check the result independently</small></div><button class="button proof-button" data-action="proof" ${state.busy ? 'disabled' : ''}>View proof <span aria-hidden="true">↗</span></button></div>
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


function renderBackups(base: Plan) {
  const blocked = state.backups.filter(entry => entry.blocked)
  const viable = state.backups.filter(entry => !entry.blocked)
  return [
    blocked.length ? '<h3 class="risk-group">Locked · needs action</h3>' + blocked.map(entry => renderBackup(entry, base)).join('') : '',
    viable.length ? (blocked.length ? '<h3 class="risk-group">Other assignees</h3>' : '') + viable.map(entry => renderBackup(entry, base)).join('') : '',
  ].join('') || '<div class="empty">No active assignments in this block.</div>'
}

function renderExchange(roster: Roster, plan: Plan, base: Plan): string {
  if (state.exchange.length) {
    const blockNames = new Map(roster.blocks.map(block => [block.id, block.label]))
    const names = state.exchange.map(step => {
      if ('quota' in step) {
        return `<li><span>${step.direction === 'add' ? 'Use' : 'Release'} one shift from the cap</span><strong>${escape(staffName(step.staffId))}</strong></li>`
      }
      const label = step.staffId ? (step.direction === 'add' ? 'Assign' : 'Release') : (step.direction === 'add' ? 'Leave unfilled' : 'Fill vacancy')
      return `<li><span>${escape(blockNames.get(step.blockId) ?? step.blockId)} · ${escape(seatName(step.seatId))}</span><strong>${label}${step.staffId ? ' ' + escape(staffName(step.staffId)) : ''}</strong></li>`
    })
    return `<section class="handoff" aria-label="Certified exchange across time blocks"><h3>Certified exchange across time blocks</h3><p>Changes from the base repair, in certificate order.</p><ol>${names.join('')}</ol></section>`
  }
  if (state.condition?.kind === 'joint') {
    const entries = roster.seats.flatMap((seat, index) => plan.assignments[index] === base.assignments[index] ? [] :
      [`<li><span>${escape(roster.blocks.find(block => block.id === seat.blockId)?.label ?? seat.blockId)} · ${escape(seat.label)}</span><strong>${escape(staffName(base.assignments[index]))} → ${escape(staffName(plan.assignments[index]))}</strong></li>`])
    return entries.length ? `<section class="handoff" aria-label="Joint changes across time blocks"><h3>Joint changes across time blocks</h3><ol>${entries.join('')}</ol></section>` : ''
  }
  const handoff = renderHandoff(roster, plan)
  const otherBlocks = roster.seats.flatMap((seat, index) => {
    if (seat.blockId === state.block || seat.published === plan.assignments[index]) return []
    const block = roster.blocks.find(item => item.id === seat.blockId)
    return [`<li><span>${escape(block?.label ?? seat.blockId)} · ${escape(seat.label)}</span><strong>${escape(staffName(seat.published))} → ${escape(staffName(plan.assignments[index]))}</strong></li>`]
  })
  return handoff + (otherBlocks.length ? `<section class="handoff" aria-label="Other blocks affected"><h3>Other blocks affected</h3><ol>${otherBlocks.join('')}</ol></section>` : '')
}
