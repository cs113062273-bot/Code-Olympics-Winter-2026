// Every modal dialog: proof details, stress test, absences, change list, joint scenarios and exports.
import type { AtomicCondition } from '../domain.ts'
import { limits } from '../domain.ts'
import type { StressReport } from '../stress.ts'
import { examples } from './examples.ts'
import { duration, escape, time, whole } from './format.ts'
import { ask, session, showError } from './session.ts'
import { dialog, notification } from './shell.ts'
import { seatName, staffName, state } from './state.ts'

export function openDialog(title: string, content: string) {
  session.proofRequest++
  dialog.classList.toggle('editor-dialog', title === 'Edit roster')
  dialog.innerHTML = `<div class="dialog-head"><h2 id="dialog-title">${title}</h2>`
    + `<button class="button icon-button" data-action="close" aria-label="Close">×</button></div>${content}`
  if (!dialog.open) dialog.showModal()
}

let notifyTimer = 0

export function notify(message: string) {
  notification.textContent = message
  notification.classList.add('visible')
  window.clearTimeout(notifyTimer)
  notifyTimer = window.setTimeout(() => notification.classList.remove('visible'), 4500)
}

const witnessNames: Record<string, string> = {
  path: 'Shortest exchange cycle', cut: 'Residual reachability cut', 'joint-cut': 'Joint network capacity cut',
  'joint-flow': 'Joint optimal flow', rule: 'Input constraint', 'joint-rule': 'Input constraint',
}

export async function showProof() {
  if (state.busy) return
  const context = session.context
  const request = ++session.proofRequest
  const stillCurrent = () => context === session.context && request === session.proofRequest
  try {
    const condition = state.condition
    const proof = state.proof ?? (await ask('proof', { condition })).proof
    if (!stillCurrent()) return
    const information = await ask('verify', { proof })
    if (!stillCurrent()) return
    state.proof = proof
    const witness = witnessNames[information.proofKind] ?? 'Optimal base flow'
    const objective = proof.outcome.status === 'optimal' ? proof.outcome.plan.objective : undefined
    const summary = objective
      ? `${objective.critical} critical vacancies, ${objective.regular} standard vacancies, ${objective.changed} seats changed.`
      : proof.outcome.status === 'impossible' ? proof.outcome.reason : ''
    openDialog('Result verified', `<div class="dialog-body"><p>The verifier checked this result without re-running the solver.</p>`
      + `<dl class="proof-data"><dt>Evidence</dt><dd>${witness}</dd><dt>Flow edges checked</dt><dd>${information.edgesChecked}</dd>`
      + `<dt>Conclusion</dt><dd>${escape(summary)}</dd></dl></div>`
      + '<div class="dialog-actions"><button class="button primary" data-action="get-proof">Download proof JSON</button></div>')
  } catch (error) {
    if (stillCurrent()) showError(error)
  }
}

let stressSeed = 0
export const currentStressSeed = () => stressSeed

const stressIntro = '<p>Generate a maximum-size roster with 300 staff, 24 blocks and 500 seats, using sparse skills, '
  + 'partial availability, shift caps, locks and absences. RosterDelta answers every replacement and refusal question '
  + 'from one solve, then re-solves a sample from scratch and verifies its proofs.</p>'

function stressTile(value: string, label: string, detail: string, tone = '') {
  return `<div class="stress-tile ${tone}"><strong>${value}</strong><span>${label}</span><small>${detail}</small></div>`
}

export function showStress(report?: StressReport, running = false) {
  const runLabel = running ? 'Running…' : report ? 'Run on a new roster' : 'Run stress test'
  const controls = '<div class="dialog-actions">'
    + (report ? '<button class="button secondary" data-action="stress-open">Open this roster</button>' : '')
    + `<button class="button primary" data-action="stress-run" ${running ? 'disabled' : ''}>${runLabel}</button></div>`
  if (!report) {
    const status = running ? `<p class="stress-running" role="status">Answering every what-if on seed ${stressSeed}…</p>` : ''
    openDialog('Stress test', `<div class="dialog-body stress-body">${stressIntro}${status}</div>${controls}`)
    return
  }
  // The re-solve figure multiplies a measured per-condition time by the number of conditions.
  const resolveAll = report.freshMs * report.conditions
  const impossible = report.conditions - report.feasible
  const meta = `Seed ${report.seed} · ${whole.format(report.staff)} staff · ${report.blocks} blocks · ${whole.format(report.seats)} seats`
    + ` · ${whole.format(report.edges)} network edges · base solve ${duration(report.solveMs)}`
  const tiles = [
    stressTile(whole.format(report.conditions), 'exact what-ifs answered',
      `${whole.format(report.feasible)} feasible, ${whole.format(impossible)} proved impossible · ${duration(report.queryMs)}`, 'hero'),
    stressTile(duration(resolveAll), 'to re-solve each from scratch',
      `${duration(report.freshMs)} measured per re-solve × ${whole.format(report.conditions)}`),
    stressTile(`${report.agree} / ${report.samples}`, 'sampled answers match a fresh re-solve',
      'Replacements and refusals, evenly spaced', report.agree === report.samples ? 'ok' : 'bad'),
    stressTile(`${report.verified} / ${report.samples}`, 'sampled proofs verified',
      `${duration(report.verifyMs)} each, without the solver`, report.verified === report.samples ? 'ok' : 'bad'),
  ]
  openDialog('Stress test', `<div class="dialog-body stress-body">${stressIntro}
    <p class="stress-meta">${meta}</p>
    <div class="stress-grid">${tiles.join('')}</div>
    <p class="stress-speedup">${whole.format(Math.round(resolveAll / report.queryMs))}× less time than re-solving every condition on this roster and machine.</p>
  </div>${controls}`)
}

export async function runStressTest() {
  stressSeed = 1 + Math.floor(Math.random() * 99_999)
  showStress(undefined, true)
  try {
    const report = await ask('stress', { seed: stressSeed })
    if (dialog.open) showStress(report)
  } catch (error) {
    if (dialog.open) openDialog('Stress test', `<div class="dialog-body"><p role="alert">${escape((error as Error).message)}</p></div>`)
  }
}

export function reportAbsence() {
  const roster = state.roster!
  const alreadyAbsent = (id: string) => roster.absences.some(item => item.staffId === id && item.blockId === state.block)
  const options = roster.staff.filter(person => person.blocks.includes(state.block) && !alreadyAbsent(person.id))
  if (!options.length) {
    notify('Everyone available in this block is already marked.')
    return
  }
  const choices = options.map(person => `<option value="${person.id}">${escape(person.name)}</option>`).join('')
  openDialog('Report absence', `<form id="absence-form"><div class="dialog-body"><label for="person">Who can’t work this block?</label>`
    + `<select id="person" name="person">${choices}</select></div>`
    + '<div class="dialog-actions"><button class="button secondary" type="button" data-action="close">Cancel</button>'
    + '<button class="button primary" type="submit">Apply absence</button></div></form>')
}

export function showChanges() {
  const { roster, plan } = state
  if (!roster || !plan) return
  const changed = roster.blocks.map(block => {
    const entries = roster.seats.flatMap((seat, index) => {
      if (seat.blockId !== block.id || seat.published === plan.assignments[index]) return []
      const swap = `${escape(staffName(seat.published))} <span aria-label="to">→</span> ${escape(staffName(plan.assignments[index]))}`
      return [`<li><strong>${escape(seat.label)}</strong><span>${swap}</span></li>`]
    })
    if (!entries.length) return ''
    return `<h3>${escape(block.label)} <small>${time(block.start)}–${time(block.end)}</small></h3><ul>${entries.join('')}</ul>`
  }).join('')
  openDialog('All proposed changes', `<div class="dialog-body change-list">${changed || '<p>This repair leaves the published roster as it is.</p>'}</div>`)
}

/** Conditions collected in the Joint scenario dialog before they are applied together. */
export let jointActions: AtomicCondition[] = []
export const resetJoint = (actions: AtomicCondition[]) => { jointActions = actions }

export function showJoint(kind: AtomicCondition['kind'] = 'decline') {
  const roster = state.roster!
  const option = (id: string, name: string, selected = false) => `<option value="${id}" ${selected ? 'selected' : ''}>${escape(name)}</option>`
  const blockName = (id: string) => roster.blocks.find(block => block.id === id)?.label
  const items = jointActions.map((action, index) => {
    const place = action.kind === 'assign' ? seatName(action.seatId) : blockName(action.blockId) ?? action.blockId
    return `<li><span>${action.kind === 'assign' ? 'Require' : 'Remove'} ${escape(staffName(action.staffId))} · ${escape(place)}</span>`
      + `<button class="text-button" data-action="joint-remove" data-id="${index}" aria-label="Remove condition ${index + 1}">Remove</button></li>`
  })
  const kinds = `<option value="decline" ${kind === 'decline' ? 'selected' : ''}>Unavailable for a block</option>`
    + `<option value="assign" ${kind === 'assign' ? 'selected' : ''}>Require an assignment</option>`
  const people = roster.staff.map(person => option(person.id, person.name)).join('')
  const blocks = roster.blocks.map(block => option(block.id, block.label, block.id === state.block)).join('')
  const seats = roster.seats.map(seat => option(seat.id, `${blockName(seat.blockId)} · ${seat.label}`, seat.id === state.seat)).join('')
  openDialog('Joint scenario', `<div class="dialog-body joint-body"><p>Test multiple decisions together against the same published roster.</p><form id="joint-action">
    <label for="joint-kind">Condition</label><select id="joint-kind" name="kind">${kinds}</select>
    <label for="joint-person">Staff</label><select id="joint-person" name="staffId">${people}</select>
    <div id="joint-block-field" ${kind === 'assign' ? 'hidden' : ''}><label for="joint-block">Block</label><select id="joint-block" name="blockId">${blocks}</select></div>
    <div id="joint-seat-field" ${kind === 'decline' ? 'hidden' : ''}><label for="joint-seat">Post</label><select id="joint-seat" name="seatId">${seats}</select></div>
    <button class="button secondary" type="submit" ${jointActions.length >= limits.joint ? 'disabled' : ''}>Add condition</button></form>
    ${items.length ? `<ol class="joint-list">${items.join('')}</ol>` : ''}<p id="joint-error" role="alert"></p></div>
    <div class="dialog-actions"><button class="button primary" data-action="joint-apply" ${jointActions.length < 2 ? 'disabled' : ''}>Check joint scenario</button></div>`)
}

export function showScenarios() {
  const cards = examples.map(({ value, summary }, index) => `<button class="example" data-action="example" data-id="${index}">`
    + `<span><strong>${escape(value.title)}</strong><small>${escape(summary)}</small></span><span aria-hidden="true">→</span></button>`)
  openDialog('Open a scenario', `<div class="dialog-body example-list">${cards.join('')}</div>`)
}

export function showExport() {
  openDialog('Export roster', '<div class="dialog-body example-list">'
    + '<button class="example" data-action="get-csv"><span><strong>Repaired roster CSV</strong><small>Share this proposal with your team.</small></span>↓</button>'
    + '<button class="example" data-action="get-input"><span><strong>Roster input JSON</strong><small>Reopen this scenario with its current absences and locks.</small></span>↓</button>'
    + '</div>')
}
