import '@fontsource-variable/dm-sans'
import '@fontsource-variable/space-grotesk'
import './style.css'
import showcase from '../../cases/showcase.json' with { type: 'json' }
import bottleneck from '../../cases/bottleneck.json' with { type: 'json' }
import tie from '../../cases/tie.json' with { type: 'json' }
import crossBlock from '../../cases/cross-block.json' with { type: 'json' }
import template from '../../cases/template.json' with { type: 'json' }
import schema from '../../cases/roster.schema.json' with { type: 'json' }
import SolverWorker from './worker.ts?worker&inline'
import { limits, parseCondition, parseRoster } from '../domain.ts'
import type { AtomicCondition, Condition, Roster, Seat } from '../domain.ts'
import type { Proof } from '../engine.ts'
import { WorkerClient } from './worker-client.ts'
import { duration, escape, render, seatName, staffName, state, time } from './view.ts'
import { constrainedRoster } from '../stress.ts'
import type { StressReport } from '../stress.ts'
import { createEditor } from './editor.ts'

const examples = [
  { value: showcase, summary: 'Compare two audio leads and see the moves each choice requires.' },
  { value: bottleneck, summary: 'Find the only person who can keep a critical post covered.' },
  { value: tie, summary: 'See two replacements with exactly the same cost.' },
  { value: crossBlock, summary: 'Trace how a morning assignment changes the evening crew.' },
]
const app = document.querySelector<HTMLDivElement>('#app')!
app.innerHTML = `
  <header class="topbar">
    <div class="wrap top-inner">
      <div class="brand"><div class="brand-mark" aria-hidden="true"><i></i><i></i><i></i></div><span>RosterDelta</span><small>Certified roster repair</small></div>
      <div class="toolbar">
        <button class="button ghost stress-button" data-action="stress">Stress test</button>
        <button class="button ghost" data-action="import">Import roster</button>
        <button class="button ghost" data-action="editor">Edit roster</button>
        <button class="button ghost" data-action="verify-file">Verify a proof file</button>
      </div>
    </div>
  </header>
  <main class="wrap" id="workspace" aria-label="Roster repair" aria-busy="true"><div class="loading">Loading roster…</div></main>
  <footer class="wrap footer"><span>Times in UTC. Rosters and proofs stay on this device.</span></footer>
  <dialog id="dialog" aria-labelledby="dialog-title"></dialog>
  <input type="file" id="roster-file" accept="application/json,.json" hidden>
  <input type="file" id="proof-file" accept="application/json,.json" hidden>
  <div id="notification" class="notification" role="status" aria-live="polite"></div>`

const dialog = document.querySelector<HTMLDialogElement>('#dialog')!
const notification = document.querySelector<HTMLElement>('#notification')!
const worker = new WorkerClient(() => new SolverWorker())
const ask = worker.ask.bind(worker)
const timed = worker.timed.bind(worker)
state.samples = examples.map(({ value, summary }) => ({ title: value.title, summary }))
let contextVersion = 0
let proofRequest = 0

function defaultSeat(roster: Roster, preferred: string): Seat | undefined {
  return roster.seats.find(seat => seat.id === preferred)
    ?? roster.seats.find(seat => roster.absences.some(absence => absence.staffId === seat.published && absence.blockId === seat.blockId))
    ?? roster.seats[0]
}

function showError(error: unknown) {
  state.error = error instanceof Error ? error.message : String(error)
  render()
}

let refreshId = 0
async function load(input: unknown, origin: string, preserveSeat = false) {
  if (state.busy && state.roster) return
  contextVersion++
  state.busy = true
  state.error = undefined
  render()
  try {
    const { value: { roster, plan }, ms } = await timed('load', { input })
    const seat = defaultSeat(roster, preserveSeat ? state.seat : '')
    Object.assign(state, { roster, base: plan, plan, origin, mode: 'choices', condition: null, proof: undefined, exchange: [],
      block: seat?.blockId ?? roster.blocks[0]?.id ?? '', seat: seat?.id ?? '', choices: [], backups: [], solveMs: ms, query: undefined, check: { status: 'idle' } })
    state.busy = false
    await updatePanel()
    void certify()
  } catch (error) {
    state.busy = false
    showError(error)
  }
}

async function updatePanel() {
  const current = ++refreshId
  state.error = undefined
  state.busy = true
  render()
  try {
    if (state.mode === 'backup' && state.block) {
      const { value: backups, ms } = await timed('backup', { blockId: state.block })
      if (current === refreshId) { state.backups = backups; state.query = { count: backups.length, ms } }
    } else if (state.seat) {
      const { value: choices, ms } = await timed('choices', { seatId: state.seat })
      if (current === refreshId) { state.choices = choices; state.query = { count: choices.length, ms } }
    } else { state.choices = []; state.query = undefined }
  } catch (error) {
    if (current === refreshId) showError(error)
  } finally {
    if (current === refreshId) { state.busy = false; render() }
  }
}

async function choose(condition: Condition | null, switchToBackup = false) {
  if (state.busy) return
  contextVersion++
  state.error = undefined
  state.busy = true
  render()
  try {
    const { proof, exchange } = await ask('proof', { condition })
    state.proof = proof
    state.exchange = exchange
    state.condition = condition
    state.plan = proof.outcome.status === 'optimal' ? proof.outcome.plan : state.base
    state.check = { status: 'idle' }
    state.busy = false
    void certify()
    if (switchToBackup) { state.mode = 'backup'; await updatePanel() }
  } catch (error) { showError(error) }
  finally { state.busy = false; render() }
}

/** Checks the proof for the current view in the worker, as an outside reviewer would, and shows the result. */
let certifyId = 0
async function certify() {
  const id = ++certifyId
  const condition = state.condition
  const current = () => id === certifyId && state.condition === condition
  state.check = { status: 'checking' }
  render()
  try {
    const proof = state.proof ?? (await ask('proof', { condition })).proof
    if (!current()) return
    state.proof = proof
    const { value, ms } = await timed('verify', { proof })
    if (!current()) return
    state.check = { status: 'verified', kind: value.proofKind, edges: value.edgesChecked, ms }
  } catch (error) {
    if (!current()) return
    state.check = { status: 'failed', message: error instanceof Error ? error.message : String(error) }
  }
  render()
}

const tampering: Array<{ label: string; apply: (proof: Proof) => void }> = [
  { label: 'Gave one seat to a different person', apply: proof => {
    if (proof.outcome.status !== 'optimal') { proof.outcome.reason = 'This condition is feasible.'; return }
    const assignments = proof.outcome.plan.assignments
    const index = Math.max(0, assignments.findIndex(person => person !== null))
    assignments[index] = proof.roster.staff.find(person => person.id !== assignments[index])?.id ?? null
  } },
  { label: 'Claimed one fewer change than the proof supports', apply: proof => {
    if (proof.outcome.status !== 'optimal') { proof.outcome = { status: 'optimal', plan: state.base!, delta: 0 }; return }
    proof.outcome.plan.objective.changed -= 1
    proof.outcome.plan.cost -= 1
    proof.outcome.delta -= 1
  } },
  { label: 'Moved one unit of flow in the certificate', apply: proof => {
    const index = proof.base.flow.findIndex(value => value > 0)
    proof.base.flow[index] -= 1
  } },
]
let tamperIndex = 0

async function tamper() {
  const check = state.check
  if (check.status !== 'verified' || !state.proof || state.busy) return
  const { label, apply } = tampering[tamperIndex++ % tampering.length]
  const forged = structuredClone(state.proof)
  apply(forged)
  check.tamper = { running: true }
  render()
  let result: { label: string; message: string; accepted: boolean }
  try {
    await ask('verify', { proof: forged })
    result = { label, message: '', accepted: true }
  } catch (error) {
    result = { label, message: error instanceof Error ? error.message : String(error), accepted: false }
  }
  if (state.check !== check) return
  check.tamper = { running: false, ...result }
  render()
}

function openDialog(title: string, content: string) {
  proofRequest++
  dialog.classList.toggle('editor-dialog', title === 'Edit roster')
  dialog.innerHTML = `<div class="dialog-head"><h2 id="dialog-title">${title}</h2><button class="button icon-button" data-action="close" aria-label="Close">×</button></div>${content}`
  if (!dialog.open) dialog.showModal()
}

function notify(message: string) {
  notification.textContent = message
  notification.classList.add('visible')
  window.clearTimeout(notifyTimer)
  notifyTimer = window.setTimeout(() => notification.classList.remove('visible'), 4500)
}
let notifyTimer = 0

function download(filename: string, data: string, type = 'application/json') {
  const url = URL.createObjectURL(new Blob([data], { type }))
  const anchor = Object.assign(document.createElement('a'), { href: url, download: filename })
  anchor.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 5000)
}

function csvValue(value: string) {
  // Spreadsheet apps interpret these prefixes as formulas even in quoted cells.
  return `"${(/^[\s]*[=+\-@]/.test(value) ? `'${value}` : value).replaceAll('"', '""')}"`
}

async function showProof() {
  if (state.busy) return
  const version = contextVersion
  const request = ++proofRequest
  const stillCurrent = () => version === contextVersion && request === proofRequest
  try {
    const condition = state.condition
    const proof = state.proof ?? (await ask('proof', { condition })).proof
    if (!stillCurrent()) return
    const information = await ask('verify', { proof })
    if (!stillCurrent()) return
    state.proof = proof
    const witness = information.proofKind === 'path' ? 'Shortest exchange cycle'
      : information.proofKind === 'cut' ? 'Residual reachability cut' : information.proofKind === 'joint-cut' ? 'Joint network capacity cut'
        : information.proofKind === 'joint-flow' ? 'Joint optimal flow' : ['rule', 'joint-rule'].includes(information.proofKind) ? 'Input constraint' : 'Optimal base flow'
    const summary = proof.outcome.status === 'optimal'
      ? `${proof.outcome.plan.objective.critical} critical vacancies, ${proof.outcome.plan.objective.regular} standard vacancies, ${proof.outcome.plan.objective.changed} seats changed.`
      : proof.outcome.reason
    openDialog('Result verified', `<div class="dialog-body"><p>The verifier checked this result without re-running the solver.</p><dl class="proof-data"><dt>Evidence</dt><dd>${witness}</dd><dt>Flow edges checked</dt><dd>${information.edgesChecked}</dd><dt>Conclusion</dt><dd>${escape(summary)}</dd></dl></div><div class="dialog-actions"><button class="button primary" data-action="get-proof">Download proof JSON</button></div>`)
  } catch (error) { if (stillCurrent()) showError(error) }
}

const whole = new Intl.NumberFormat('en')
let stressSeed = 0

function showStress(report?: StressReport, running = false) {
  const intro = `<p>Generate a maximum-size roster with 300 staff, 24 blocks and 500 seats, using sparse skills, partial availability, shift caps, locks and absences. RosterDelta answers every replacement and refusal question from one solve, then re-solves a sample from scratch and verifies its proofs.</p>`
  const controls = `<div class="dialog-actions">${report ? '<button class="button secondary" data-action="stress-open">Open this roster</button>' : ''}<button class="button primary" data-action="stress-run" ${running ? 'disabled' : ''}>${running ? 'Running…' : report ? 'Run on a new roster' : 'Run stress test'}</button></div>`
  if (!report) {
    openDialog('Stress test', `<div class="dialog-body stress-body">${intro}${running ? `<p class="stress-running" role="status">Answering every what-if on seed ${stressSeed}…</p>` : ''}</div>${controls}`)
    return
  }
  // The re-solve figure multiplies a measured per-condition time by the number of conditions.
  const resolveAll = report.freshMs * report.conditions
  const tile = (value: string, label: string, detail: string, tone = '') => `<div class="stress-tile ${tone}"><strong>${value}</strong><span>${label}</span><small>${detail}</small></div>`
  openDialog('Stress test', `<div class="dialog-body stress-body">${intro}
    <p class="stress-meta">Seed ${report.seed} · ${whole.format(report.staff)} staff · ${report.blocks} blocks · ${whole.format(report.seats)} seats · ${whole.format(report.edges)} network edges · base solve ${duration(report.solveMs)}</p>
    <div class="stress-grid">
      ${tile(whole.format(report.conditions), 'exact what-ifs answered', `${whole.format(report.feasible)} feasible, ${whole.format(report.conditions - report.feasible)} proved impossible · ${duration(report.queryMs)}`, 'hero')}
      ${tile(duration(resolveAll), 'to re-solve each from scratch', `${duration(report.freshMs)} measured per re-solve × ${whole.format(report.conditions)}`)}
      ${tile(`${report.agree} / ${report.samples}`, 'sampled answers match a fresh re-solve', 'Replacements and refusals, evenly spaced', report.agree === report.samples ? 'ok' : 'bad')}
      ${tile(`${report.verified} / ${report.samples}`, 'sampled proofs verified', `${duration(report.verifyMs)} each, without the solver`, report.verified === report.samples ? 'ok' : 'bad')}
    </div>
    <p class="stress-speedup">${whole.format(Math.round(resolveAll / report.queryMs))}× less time than re-solving every condition on this roster and machine.</p>
  </div>${controls}`)
}

async function runStressTest() {
  stressSeed = 1 + Math.floor(Math.random() * 99_999)
  showStress(undefined, true)
  try {
    const report = await ask('stress', { seed: stressSeed })
    if (dialog.open) showStress(report)
  } catch (error) {
    if (dialog.open) openDialog('Stress test', `<div class="dialog-body"><p role="alert">${escape((error as Error).message)}</p></div>`)
  }
}

function switchBlock(blockId: string) {
  contextVersion++
  state.block = blockId
  state.seat = state.roster?.seats.find(seat => seat.blockId === blockId)?.id ?? ''
}

function clearCondition() {
  contextVersion++
  if (state.condition === null) return
  state.exchange = []
  state.condition = null
  state.plan = state.base
  state.proof = undefined
  void certify()
}

function reportAbsence() {
  const roster = state.roster!
  const options = roster.staff.filter(person => person.blocks.includes(state.block) && !roster.absences.some(item => item.staffId === person.id && item.blockId === state.block))
  if (!options.length) { notify('Everyone available in this block is already marked.'); return }
  openDialog('Report absence', `<form id="absence-form"><div class="dialog-body"><label for="person">Who can’t work this block?</label><select id="person" name="person">${options.map(person => `<option value="${person.id}">${escape(person.name)}</option>`).join('')}</select></div><div class="dialog-actions"><button class="button secondary" type="button" data-action="close">Cancel</button><button class="button primary" type="submit">Apply absence</button></div></form>`)
}

function showChanges() {
  const { roster, plan } = state
  if (!roster || !plan) return
  const changed = roster.blocks.map(block => {
    const entries = roster.seats.flatMap((seat, index) => {
      if (seat.blockId !== block.id || seat.published === plan.assignments[index]) return []
      return [`<li><strong>${escape(seat.label)}</strong><span>${escape(staffName(seat.published))} <span aria-label="to">→</span> ${escape(staffName(plan.assignments[index]))}</span></li>`]
    })
    return entries.length ? `<h3>${escape(block.label)} <small>${time(block.start)}–${time(block.end)}</small></h3><ul>${entries.join('')}</ul>` : ''
  }).join('')
  openDialog('All proposed changes', `<div class="dialog-body change-list">${changed || '<p>This repair leaves the published roster as it is.</p>'}</div>`)
}

let editor: ReturnType<typeof createEditor> | undefined
let jointActions: AtomicCondition[] = []

function showJoint(kind: AtomicCondition['kind'] = 'decline') {
  const roster = state.roster!
  const opt = (id: string, name: string, selected = false) => `<option value="${id}" ${selected ? 'selected' : ''}>${escape(name)}</option>`
  const items = jointActions.map((action, index) => {
    const place = action.kind === 'assign' ? seatName(action.seatId) : roster.blocks.find(block => block.id === action.blockId)?.label ?? action.blockId
    return `<li><span>${action.kind === 'assign' ? 'Require' : 'Remove'} ${escape(staffName(action.staffId))} · ${escape(place)}</span><button class="text-button" data-action="joint-remove" data-id="${index}" aria-label="Remove condition ${index + 1}">Remove</button></li>`
  })
  openDialog('Joint scenario', `<div class="dialog-body joint-body"><p>Test multiple decisions together against the same published roster.</p><form id="joint-action">
    <label for="joint-kind">Condition</label><select id="joint-kind" name="kind"><option value="decline" ${kind === 'decline' ? 'selected' : ''}>Unavailable for a block</option><option value="assign" ${kind === 'assign' ? 'selected' : ''}>Require an assignment</option></select>
    <label for="joint-person">Staff</label><select id="joint-person" name="staffId">${roster.staff.map(person => opt(person.id, person.name)).join('')}</select>
    <div id="joint-block-field" ${kind === 'assign' ? 'hidden' : ''}><label for="joint-block">Block</label><select id="joint-block" name="blockId">${roster.blocks.map(block => opt(block.id, block.label, block.id === state.block)).join('')}</select></div>
    <div id="joint-seat-field" ${kind === 'decline' ? 'hidden' : ''}><label for="joint-seat">Post</label><select id="joint-seat" name="seatId">${roster.seats.map(seat => opt(seat.id, `${roster.blocks.find(block => block.id === seat.blockId)?.label} · ${seat.label}`, seat.id === state.seat)).join('')}</select></div>
    <button class="button secondary" type="submit" ${jointActions.length >= limits.joint ? 'disabled' : ''}>Add condition</button></form>
    ${items.length ? `<ol class="joint-list">${items.join('')}</ol>` : ''}<p id="joint-error" role="alert"></p></div>
    <div class="dialog-actions"><button class="button primary" data-action="joint-apply" ${jointActions.length < 2 ? 'disabled' : ''}>Check joint scenario</button></div>`)
}

dialog.addEventListener('change', event => {
  const control = event.target
  if (!(control instanceof HTMLSelectElement) || control.id !== 'joint-kind') return
  dialog.querySelector<HTMLElement>('#joint-seat-field')!.hidden = control.value !== 'assign'
  dialog.querySelector<HTMLElement>('#joint-block-field')!.hidden = control.value !== 'decline'
})

app.addEventListener('submit', event => {
  const form = event.target
  if (!(form instanceof HTMLFormElement) || !state.roster) return
  event.preventDefault()
  if (form.id === 'roster-editor' && editor) {
    try {
      const roster = parseRoster(editor.input(form))
      dialog.close()
      void load(roster, 'Edited roster', true)
    } catch (error) { dialog.querySelector<HTMLElement>('#editor-error')!.textContent = (error as Error).message }
    return
  }
  if (form.id === 'joint-action') {
    const values = new FormData(form)
    const kind = String(values.get('kind')) as AtomicCondition['kind']
    const staffId = String(values.get('staffId'))
    const candidate = kind === 'assign' ? { kind, staffId, seatId: String(values.get('seatId')) }
      : { kind, staffId, blockId: String(values.get('blockId')) }
    try {
      const action = parseCondition(candidate, state.roster) as AtomicCondition
      if (jointActions.some(existing => JSON.stringify(existing) === JSON.stringify(action))) throw new Error('This condition is already in the scenario.')
      jointActions.push(action)
      showJoint(kind)
    } catch (error) { dialog.querySelector<HTMLElement>('#joint-error')!.textContent = (error as Error).message }
    return
  }
  if (form.id !== 'absence-form') return
  const staffId = String(new FormData(form).get('person'))
  dialog.close()
  void load({ ...state.roster, absences: [...state.roster.absences, { staffId, blockId: state.block }] }, state.origin, true)
})

app.addEventListener('click', event => {
  const button = (event.target as HTMLElement).closest<HTMLButtonElement>('button[data-action]')
  if (!button) return
  const action = button.dataset.action
  const id = button.dataset.id ?? ''
  switch (action) {
    case 'close': dialog.close(); break
    case 'stress': showStress(); break
    case 'stress-run': void runStressTest(); break
    case 'stress-open': dialog.close(); void load(constrainedRoster(stressSeed), `Stress roster, seed ${stressSeed}`); break
    case 'scenarios':
      openDialog('Open a scenario', `<div class="dialog-body example-list">${examples.map(({ value, summary }, index) => `<button class="example" data-action="example" data-id="${index}"><span><strong>${escape(value.title)}</strong><small>${escape(summary)}</small></span><span aria-hidden="true">→</span></button>`).join('')}</div>`)
      break
    case 'example': dialog.close(); void load(examples[Number(id)].value, 'Sample scenario'); break
    case 'import': document.querySelector<HTMLInputElement>('#roster-file')!.click(); break
    case 'editor':
      if (!state.busy && state.roster) { editor = createEditor(state.roster); openDialog('Edit roster', editor.markup()) }
      break
    case 'editor-section': case 'editor-add': case 'editor-remove': {
      const editForm = dialog.querySelector<HTMLFormElement>('#roster-editor')
      if (editor && editForm) { editor.change(editForm, action, id); openDialog('Edit roster', editor.markup()) }
      break
    }
    case 'template': download('roster-template.json', JSON.stringify(template, null, 2)); break
    case 'schema': download('roster.schema.json', JSON.stringify(schema, null, 2)); break
    case 'verify-file': document.querySelector<HTMLInputElement>('#proof-file')!.click(); break
    case 'seat': if (state.busy) break; state.seat = id; state.mode = 'choices'; clearCondition(); void updatePanel(); break
    case 'block': if (state.busy) break; switchBlock(id); void updatePanel(); break
    case 'choices': if (state.busy) break; state.mode = 'choices'; void updatePanel(); break
    case 'backup': if (state.busy) break; state.mode = 'backup'; void updatePanel(); break
    case 'joint':
      if (!state.busy && state.roster?.staff.length) {
        jointActions = state.condition?.kind === 'joint' ? [...state.condition.actions] : []
        showJoint()
      }
      break
    case 'joint-remove': jointActions.splice(Number(id), 1); showJoint(); break
    case 'joint-apply': dialog.close(); void choose({ kind: 'joint', actions: [...jointActions] }); break
    case 'assign': void choose({ kind: 'assign', seatId: state.seat, staffId: id }); break
    case 'decline': void choose({ kind: 'decline', blockId: state.block, staffId: id }, true); break
    case 'reset': void choose(null); break
    case 'absence': if (!state.busy) reportAbsence(); break
    case 'undo-absence':
      if (state.roster) void load({ ...state.roster, absences: state.roster.absences.filter(item => item.staffId !== id || item.blockId !== state.block) }, state.origin, true)
      break
    case 'lock':
      if (state.roster) void load({ ...state.roster, seats: state.roster.seats.map(seat => seat.id === state.seat ? { ...seat, locked: !seat.locked } : seat) }, state.origin, true)
      break
    case 'cancel': contextVersion++; worker.cancel(); break
    case 'proof': void showProof(); break
    case 'tamper': void tamper(); break
    case 'all-changes': showChanges(); break
    case 'get-proof': if (state.proof) download('rosterdelta-proof.json', JSON.stringify(state.proof, null, 2)); break
    case 'export':
      openDialog('Export roster', `<div class="dialog-body example-list"><button class="example" data-action="get-csv"><span><strong>Repaired roster CSV</strong><small>Share this proposal with your team.</small></span>↓</button><button class="example" data-action="get-input"><span><strong>Roster input JSON</strong><small>Reopen this scenario with its current absences and locks.</small></span>↓</button></div>`)
      break
    case 'get-input': download('rosterdelta-input.json', JSON.stringify(state.roster, null, 2)); break
    case 'get-csv': {
      const rows = state.roster?.seats.map((seat, index) => [seat.id, seat.label, seat.blockId, seat.critical ? 'critical' : 'standard', seat.published ? staffName(seat.published) : '', state.plan?.assignments[index] ? staffName(state.plan.assignments[index]) : '']) ?? []
      download('rosterdelta-repaired.csv', ['seat_id,post,block_id,priority,published,repaired', ...rows.map(row => row.map(csvValue).join(','))].join('\r\n'), 'text/csv;charset=UTF-8')
      break
    }
  }
})

for (const id of ['roster-file', 'proof-file']) {
  const input = document.querySelector<HTMLInputElement>(`#${id}`)!
  input.addEventListener('change', async () => {
    const file = input.files?.[0]
    input.value = ''
    if (!file) return
    try {
      const maximum = id === 'roster-file' ? limits.inputBytes : limits.proofBytes
      if (file.size > maximum) throw new Error(`File exceeds ${maximum} bytes.`)
      const value: unknown = JSON.parse((await file.text()).replace(/^\uFEFF/, ''))
      if (id === 'roster-file') await load(value, 'Imported roster')
      else {
        const verified = await ask('verify', { proof: value })
        openDialog('Proof verified', `<div class="dialog-body"><p>${verified.outcome.status === 'optimal' ? 'This roster is optimal for the rules and condition in the file.' : 'The condition is infeasible for the rules in the file.'}</p><p>${verified.edgesChecked} flow edges checked.</p></div>`)
      }
    } catch (error) { showError(error) }
  })
}

void load(showcase, 'Sample scenario')
