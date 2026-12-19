// Renders the workspace from `state`. Each render replaces the markup, then restores keyboard focus.
import type { Plan, Roster } from '../domain.ts'
import { renderCertificate } from './certificate.ts'
import { count, date, duration, escape, time } from './format.ts'
import { graphView, renderMoves } from './moves.ts'
import { renderBackups, renderChoice, renderRow } from './rows.ts'
import { seatName, staffName, state } from './state.ts'

const byStart = (roster: Roster) => [...roster.blocks].sort((a, b) => a.start.localeCompare(b.start))

function scenarioLabel(): string {
  const condition = state.condition
  if (condition?.kind === 'assign') return `${staffName(condition.staffId)} → ${seatName(condition.seatId)}`
  if (condition?.kind === 'decline') return `If ${staffName(condition.staffId)} can’t come`
  if (condition?.kind === 'joint') return `Joint scenario, ${count(condition.actions.length, 'condition')}`
  return 'Best repair'
}

function renderHeading(roster: Roster, plan: Plan, failed: string): string {
  const sample = state.origin === 'Sample scenario'
  const tabs = state.samples.map((item, index) => {
    const pressed = sample && roster.title === item.title
    return `<button data-action="example" data-id="${index}" aria-pressed="${pressed}" title="${escape(item.summary)}">${escape(item.title)}</button>`
  }).join('')
  const own = sample ? '' : `<span class="own" aria-current="true">${escape(state.origin)}</span>`
  const firstDay = byStart(roster)[0]
  const meta = (firstDay ? `<span>${date(firstDay.start)}</span>` : '')
    + `<span>${count(roster.blocks.length, 'block')}, ${count(roster.seats.length, 'post')}, ${count(roster.staff.length, 'person')}</span>`
    + (state.solveMs !== undefined ? `<span>Best repair solved in ${duration(state.solveMs)}</span>` : '')
  const open = plan.objective.critical + plan.objective.regular
  const reset = state.condition ? '<button class="button micro" data-action="reset">Back to best repair</button>' : ''
  return `
    <nav class="samples" aria-label="Rosters">${tabs}${own}</nav>
    <section class="heading">
      <div class="title-block"><h1>${escape(roster.title)}</h1>
        <p class="event-meta">${meta}</p></div>
    <section class="metrics" aria-label="Roster summary">
      <div class="metric"><span>Seats covered</span><strong>${roster.seats.length - open}<em>/${roster.seats.length}</em></strong></div>
      <div class="metric"><span>Seats changed</span><strong>${plan.objective.changed}</strong></div>
      <div class="metric"><span>Critical vacancies</span><strong class="${plan.objective.critical ? 'risk-text' : ''}">${plan.objective.critical}</strong></div>
      <div class="metric scenario ${state.condition ? 'active' : ''}"><span>Viewing</span><strong>${escape(failed ? 'Best repair' : scenarioLabel())}</strong>${reset}</div>
    </section>
    </section>
    ${state.error || failed ? `<div class="alert" role="alert">${escape(state.error ?? failed)}</div>` : ''}`
}

function renderSchedule(roster: Roster, plan: Plan, failed: string): string {
  const changes = new Map(roster.blocks.map(item => [item.id, 0]))
  roster.seats.forEach((seat, index) => {
    if (seat.published !== plan.assignments[index]) changes.set(seat.blockId, (changes.get(seat.blockId) ?? 0) + 1)
  })
  const changedHere = changes.get(state.block) ?? 0
  const block = roster.blocks.find(item => item.id === state.block)
  const targetSeat = roster.seats.find(item => item.id === state.seat)
  const absences = roster.absences.filter(item => item.blockId === state.block)
  const lockAvailable = targetSeat?.published && !absences.some(item => item.staffId === targetSeat.published)

  const actions = (state.busy ? '<button class="button secondary" data-action="cancel">Cancel calculation</button>' : '')
    + `<button class="button secondary" data-action="export" ${failed || state.busy ? 'disabled' : ''}>Export</button>`
    + `<button class="button primary" data-action="absence" ${block ? '' : 'disabled'}>Report absence</button>`
  const tabs = byStart(roster).map(item => {
    const changed = changes.get(item.id)
    const badge = changed ? `<span class="tab-change" title="${count(changed, 'change')}">${changed}</span>` : ''
    return `<button class="block-tab" data-action="block" data-id="${item.id}" aria-pressed="${state.block === item.id}">`
      + `<strong>${escape(item.label)}${badge}</strong><small>${time(item.start)}–${time(item.end)}</small></button>`
  }).join('')
  const chips = absences.map(item => {
    const name = escape(staffName(item.staffId))
    return `<button class="absence-chip" data-action="undo-absence" data-id="${item.staffId}" aria-label="Remove absence for ${name}">${name}<span aria-hidden="true">×</span></button>`
  }).join('')
  const incident = absences.length ? `<div class="incident-bar"><strong>${count(absences.length, 'absence')}</strong><div>${chips}</div></div>` : ''
  const rows = roster.seats.map((seat, index) => seat.blockId === state.block ? renderRow(seat, index, plan, roster) : '').join('')
    || '<tr><td colspan="4" class="empty">No posts in this block.</td></tr>'
  const footActions = (plan.objective.changed ? '<button class="text-button" data-action="all-changes">Review all changes</button>' : '')
    + (targetSeat && lockAvailable
      ? `<button class="text-button" data-action="lock">${targetSeat.locked ? 'Unlock' : 'Lock'} ${escape(targetSeat.label)}</button>` : '')

  return `<section class="panel schedule" aria-labelledby="schedule-title">
          <div class="panel-head"><h2 id="schedule-title">Shift board</h2>${changedHere ? `<span class="pill">${count(changedHere, 'change')} in this block</span>` : ''}
            <div class="page-actions">${actions}</div></div>
          <div class="block-tabs" aria-label="Schedule blocks">${tabs}</div>
          ${incident}
          <div class="table-scroll"><table><thead><tr><th scope="col">Post</th><th scope="col">Published</th><th aria-hidden="true"></th><th scope="col">Repaired</th></tr></thead><tbody>
            ${rows}
          </tbody></table></div>
          <div class="schedule-foot"><span><mark>Name</mark> changed from the published roster</span><span>${footActions}</span></div>
        </section>`
}

function renderAnalysis(roster: Roster, base: Plan, failed: string): string {
  const choices = state.mode === 'choices'
  const targetSeat = roster.seats.find(item => item.id === state.seat)
  const baseReplacement = targetSeat ? base.assignments[roster.seats.indexOf(targetSeat)] : null
  const title = choices ? (targetSeat ? `Who covers ${targetSeat.label}?` : 'Replacements') : 'If someone can’t come'
  const timing = state.query && !state.busy
    ? `<p class="timing">${choices ? `${count(state.query.count, 'person')} ranked by exact cost` : `${count(state.query.count, 'assignee')} checked`}`
      + ` in ${duration(state.query.ms)}, from one solve</p>`
    : `<p class="timing">${state.busy ? 'Calculating…' : choices ? 'Pick a post on the shift board.' : ''}</p>`
  const list = state.busy ? '' : choices
    ? state.choices.map(candidate => renderChoice(candidate, base)).join('') || '<div class="empty">No eligible replacements for this post.</div>'
    : renderBackups(base)
  const decline = choices && targetSeat && !targetSeat.locked && baseReplacement
    ? `<button class="text-button decline" data-action="decline" data-id="${baseReplacement}">What if ${escape(staffName(baseReplacement).split(' ')[0])} can’t come?</button>`
    : ''
  return `<aside class="panel analysis" aria-label="Alternatives and proof">
        <div class="view-tabs" aria-label="Alternatives view"><button data-action="choices" aria-pressed="${choices}">Replacements</button>`
    + `<button data-action="backup" aria-pressed="${!choices}">Backup risk</button><button data-action="joint" aria-haspopup="dialog">Joint scenario</button></div>
        <div class="analysis-content"><h2>${escape(title)}</h2>
        ${timing}
        <div class="choice-list">${list}</div>
        ${decline}
        </div>
        ${renderCertificate(Boolean(failed))}
      </aside>`
}

// Re-rendering replaces every button, so the focused control is remembered by its action and ID and found again.
let pendingFocus: { action: string; id?: string } | undefined

function rememberFocus(workspace: HTMLElement) {
  const active = document.activeElement
  const previous = active instanceof HTMLButtonElement && workspace.contains(active) ? active.dataset : undefined
  if (previous?.action) pendingFocus = { action: previous.action, id: previous.id }
  return previous !== undefined
}

function restoreFocus(workspace: HTMLElement, hadFocus: boolean) {
  const dialog = document.querySelector<HTMLDialogElement>('#dialog')!
  if (pendingFocus && (hadFocus || document.activeElement === document.body) && !dialog.open) {
    const { action, id } = pendingFocus
    const buttons = [...workspace.querySelectorAll<HTMLButtonElement>('button[data-action]')]
    // A decline button disappears once the refusal view opens, so focus moves to the Backup risk tab instead.
    const replacement = buttons.find(button => button.dataset.action === action && button.dataset.id === id && !button.disabled)
      ?? (!state.busy && action === 'decline' ? buttons.find(button => button.dataset.action === 'backup') : undefined)
    replacement?.focus({ preventScroll: true })
  }
  if (!state.busy) pendingFocus = undefined
}

export function render() {
  const workspace = document.querySelector<HTMLElement>('#workspace')!
  const { roster, base, plan } = state
  workspace.setAttribute('aria-busy', String(state.busy))
  if (!roster || !base || !plan) {
    workspace.innerHTML = `<div class="loading">${escape(state.error ?? 'Loading roster…')}</div>`
    return
  }
  const hadFocus = rememberFocus(workspace)
  const failed = state.proof?.outcome.status === 'impossible' ? state.proof.outcome.reason : ''
  workspace.innerHTML = `${renderHeading(roster, plan, failed)}
    <div class="work-grid">
      <div class="board-column">
        ${renderSchedule(roster, plan, failed)}
        ${failed ? '' : graphView(roster, plan, base)}
        ${failed ? '' : renderMoves(roster, plan, base)}
      </div>
      ${renderAnalysis(roster, base, failed)}
    </div>`
  restoreFocus(workspace, hadFocus)
}
