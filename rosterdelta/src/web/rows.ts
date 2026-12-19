// Rows of the shift board and the cards in the Replacements and Backup risk lists.
import type { Objective, Plan, Roster, Seat } from '../domain.ts'
import type { Backup, Choice } from '../engine.ts'
import { escape } from './format.ts'
import { staffName, state } from './state.ts'

function initials(id: string) {
  return staffName(id).split(/\s+/).slice(0, 2).map(word => [...word][0]).join('').toUpperCase()
}

export function avatar(id: string): string {
  // A stable tone per ID, so the same person keeps the same colour across views.
  const tone = [...id].reduce((sum, character) => sum + character.charCodeAt(0), 0) % 5
  return `<span class="avatar tone-${tone}" aria-hidden="true">${escape(initials(id))}</span>`
}

/** Describes a plan by its most important difference from the best repair, in objective order. */
export function reference(plan: Objective, base: Objective): string {
  const critical = plan.critical - base.critical
  if (critical) {
    return critical === 1 ? '1 more critical vacancy' : `${Math.abs(critical)} ${critical > 0 ? 'more' : 'fewer'} critical vacancies`
  }
  const regular = plan.regular - base.regular
  if (regular) {
    return regular === 1 ? '1 more standard vacancy' : `${Math.abs(regular)} ${regular > 0 ? 'more' : 'fewer'} standard vacancies`
  }
  const changed = plan.changed - base.changed
  if (!changed) return 'Same optimal cost'
  return `${Math.abs(changed)} ${changed > 0 ? 'additional' : 'fewer'} ${Math.abs(changed) === 1 ? 'change' : 'changes'}`
}

function person(id: string | null, extra = '', marked = false) {
  if (!id) return '<span class="unfilled">Unfilled</span>'
  const name = escape(staffName(id))
  return `<span class="assignment">${avatar(id)}${marked ? `<mark>${name}</mark>` : `<span>${name}</span>`}${extra}</span>`
}

export function renderRow(seat: Seat, index: number, plan: Plan, roster: Roster): string {
  const id = plan.assignments[index]
  const changed = id !== seat.published
  const absent = roster.absences.some(item => item.staffId === seat.published && item.blockId === seat.blockId)
  const tag = absent ? '<span class="tag absence">Absent</span>' : seat.locked ? '<span class="tag">Locked</span>' : ''
  const post = `<span>${escape(seat.label)}</span>${seat.critical ? '<small>Critical post</small>' : ''}`
  return `<tr class="${state.seat === seat.id ? 'selected ' : ''}${changed ? 'changed' : ''}">
      <td><button class="row-button" data-action="seat" data-id="${seat.id}" aria-pressed="${state.seat === seat.id}">${post}</button></td>
      <td class="${changed && seat.published ? 'was' : ''}">${person(seat.published, tag)}</td>
      <td class="arrow" aria-hidden="true">${changed ? '→' : ''}</td>
      <td>${person(id, '', changed)}</td>
    </tr>`
}

export function renderChoice(candidate: Choice, base: Plan): string {
  const condition = state.condition
  const selected = condition?.kind === 'assign' && condition.seatId === state.seat && condition.staffId === candidate.staffId
  const seatIndex = state.roster?.seats.findIndex(seat => seat.id === state.seat) ?? -1
  const recommended = base.assignments[seatIndex] === candidate.staffId
  const objective = candidate.objective
  const detail = objective ? (recommended ? 'Best repair' : reference(objective, base.objective)) : 'No feasible repair'
  const losesCoverage = objective && (objective.critical > base.objective.critical || objective.regular > base.objective.regular)
  const tone = !objective ? 'impossible' : recommended || candidate.delta === 0 ? 'best' : losesCoverage ? 'risk' : ''
  const score = objective
    ? `${objective.changed}<small>${objective.changed === 1 ? 'change' : 'changes'}</small>`
    : '<small>Not possible</small>'
  return `<button class="choice ${tone} ${selected ? 'chosen' : ''}" data-action="assign" data-id="${candidate.staffId}" aria-pressed="${selected}">
    ${avatar(candidate.staffId)}<span class="choice-body"><strong>${escape(staffName(candidate.staffId))}</strong><small>${detail}</small></span>
    <span class="choice-score">${score}</span></button>`
}

function renderBackup(entry: Backup, base: Plan): string {
  const condition = state.condition
  const selected = condition?.kind === 'decline' && condition.blockId === entry.blockId && condition.staffId === entry.staffId
  const addedCritical = entry.objective ? entry.objective.critical - base.objective.critical : 0
  const line = !entry.objective ? 'Blocked by a locked assignment'
    : entry.delta === 0 ? 'Covered at the same cost' : reference(entry.objective, base.objective)
  const tone = entry.blocked ? 'blocked-choice' : addedCritical > 0 ? 'risk' : entry.delta === 0 ? 'best' : ''
  const lineTone = addedCritical > 0 || entry.blocked ? 'risk-text' : ''
  return `<button class="choice backup-choice ${tone} ${selected ? 'chosen' : ''}" data-action="decline" data-id="${entry.staffId}" aria-pressed="${selected}">
    ${avatar(entry.staffId)}<span class="choice-body"><strong>${escape(staffName(entry.staffId))}</strong><small class="${lineTone}">${line}</small></span>`
    + '<span class="go" aria-hidden="true">→</span></button>'
}

/** Locked assignments come first: they cannot be repaired until someone unlocks the seat. */
export function renderBackups(base: Plan) {
  const blocked = state.backups.filter(entry => entry.blocked)
  const viable = state.backups.filter(entry => !entry.blocked)
  const lockedGroup = blocked.length
    ? '<h3 class="risk-group">Locked: needs action</h3>' + blocked.map(entry => renderBackup(entry, base)).join('') : ''
  const otherGroup = viable.length
    ? (blocked.length ? '<h3 class="risk-group">Other assignees</h3>' : '') + viable.map(entry => renderBackup(entry, base)).join('') : ''
  return lockedGroup + otherGroup || '<div class="empty">No active assignments in this block.</div>'
}
