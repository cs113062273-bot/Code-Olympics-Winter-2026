import '@fontsource-variable/dm-sans'
import '@fontsource-variable/space-grotesk'
import './style.css'
import showcase from '../../cases/showcase.json' with { type: 'json' }
import bottleneck from '../../cases/bottleneck.json' with { type: 'json' }
import tie from '../../cases/tie.json' with { type: 'json' }
import SolverWorker from './worker.ts?worker&inline'
import { limits } from '../domain.ts'
import type { Condition, Objective, Plan, Roster, Seat } from '../domain.ts'
import type { Backup, Choice, Proof } from '../engine.ts'
import type { RequestData, ResultData } from './worker.ts'

const examples = [
  { value: showcase, summary: 'Compare two audio leads and see the moves each choice requires.' },
  { value: bottleneck, summary: 'Find the only person who can keep a critical post covered.' },
  { value: tie, summary: 'See two replacements with exactly the same cost.' },
]
const app = document.querySelector<HTMLDivElement>('#app')!
app.innerHTML = `
  <header class="topbar">
    <div class="wrap top-inner">
      <div class="brand"><div class="brand-mark" aria-hidden="true"><i></i><i></i><i></i></div><span>Roster<span class="brand-accent">Delta</span></span></div>
      <div class="toolbar">
        <button class="button ghost" data-action="scenarios"><span aria-hidden="true">▤</span> Scenarios</button>
        <button class="button ghost" data-action="import"><span aria-hidden="true">↑</span> Import roster</button>
        <button class="button ghost top-proof" data-action="verify-file">Verify proof</button>
      </div>
    </div>
  </header>
  <main class="wrap" id="workspace" aria-label="Roster repair" aria-busy="true"><div class="loading">Loading roster…</div></main>
  <footer class="wrap footer"><span>RosterDelta</span><span>Times in UTC · Files are processed locally</span></footer>
  <dialog id="dialog" aria-labelledby="dialog-title"></dialog>
  <input type="file" id="roster-file" accept="application/json,.json" hidden>
  <input type="file" id="proof-file" accept="application/json,.json" hidden>
  <div id="notification" class="notification" role="status" aria-live="polite"></div>`

const workspace = document.querySelector<HTMLElement>('#workspace')!
const dialog = document.querySelector<HTMLDialogElement>('#dialog')!
const notification = document.querySelector<HTMLElement>('#notification')!
const worker = new SolverWorker()
let lastRequest = 0
const pending = new Map<number, { resolve: (value: unknown) => void; reject: (reason: Error) => void }>()
worker.onmessage = ({ data }) => {
  const request = pending.get(data.id)
  if (!request) return
  pending.delete(data.id)
  if (data.ok) request.resolve(data.result)
  else request.reject(new Error(data.error))
}
worker.onerror = () => {
  const error = new Error('The local calculation could not start. Reload the page and try again.')
  for (const request of pending.values()) request.reject(error)
  pending.clear()
}

function ask<Key extends keyof RequestData>(kind: Key, data: RequestData[Key]): Promise<ResultData[Key]> {
  return new Promise((resolve, reject) => {
    const id = ++lastRequest
    pending.set(id, { resolve: value => resolve(value as ResultData[Key]), reject })
    worker.postMessage({ kind, id, ...data })
  })
}

const state: {
  roster?: Roster; base?: Plan; plan?: Plan; block: string; seat: string; choices: Choice[]; backups: Backup[]
  proof?: Proof; mode: 'choices' | 'backup'; origin: string; condition: Condition | null; error?: string; busy: boolean
} = { block: '', seat: '', choices: [], backups: [], mode: 'choices', origin: 'Sample scenario', condition: null, busy: true }

const characters: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
const escape = (value: string) => value.replace(/[&<>"']/g, character => characters[character])
const staffName = (id: string | null) => state.roster?.staff.find(person => person.id === id)?.name ?? 'Unfilled'
const seatName = (id: string) => state.roster?.seats.find(seat => seat.id === id)?.label ?? 'Seat'
const time = (iso: string) => iso.slice(11, 16)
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
  const line = entry.objective ? (entry.delta === 0 ? 'Covered at the same cost' : reference(entry.objective, base.objective)) : 'Locked assignment'
  return `<button class="choice backup-choice ${selected ? 'chosen' : ''}" data-action="decline" data-id="${entry.staffId}" aria-pressed="${selected}">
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

function render() {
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
    : state.condition?.kind === 'decline' ? `If ${staffName(state.condition.staffId)} can’t come` : 'Minimum-disruption repair'
  const failed = state.proof?.outcome.status === 'impossible' ? state.proof.outcome.reason : ''
  workspace.setAttribute('aria-busy', String(state.busy))
  workspace.innerHTML = `
    <section class="heading"><div>
      <p class="overline">${escape(state.origin)}</p><h1>Roster repair</h1>
      <p class="event-name">${escape(roster.title)}${block ? `<span aria-hidden="true">/</span>${date(block.start)}` : ''}</p>
    </div><div class="page-actions">
      <button class="button secondary" data-action="export" ${failed || state.busy ? 'disabled' : ''}><span aria-hidden="true">↓</span> Export</button>
      <button class="button primary" data-action="absence" ${block ? '' : 'disabled'}><span aria-hidden="true">＋</span> Report absence</button>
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
        <div class="view-tabs" aria-label="Alternatives view"><button data-action="choices" aria-pressed="${state.mode === 'choices'}">Replacements</button><button data-action="backup" aria-pressed="${state.mode === 'backup'}">Backup risk</button></div>
        <div class="analysis-content"><h2>${escape(state.mode === 'choices' ? (targetSeat?.label ?? 'Replacements') : 'If someone can’t come')}</h2>
        <p>${escape(state.mode === 'choices' ? 'Compare the best repair for each person.' : 'Check each current assignee’s impact on coverage.')}</p>
        <div class="choice-list">${state.busy ? '<div class="empty">Calculating…</div>' : state.mode === 'choices' ? state.choices.map(candidate => renderChoice(candidate, base)).join('') || '<div class="empty">No eligible replacements for this post.</div>' : state.backups.map(entry => renderBackup(entry, base)).join('') || '<div class="empty">No active assignments in this block.</div>'}</div>
        ${state.mode === 'choices' && targetSeat && !targetSeat.locked && baseReplacement ? `<button class="text-button decline" data-action="decline" data-id="${baseReplacement}">What if ${escape(staffName(baseReplacement).split(' ')[0])} can’t come? <span aria-hidden="true">→</span></button>` : ''}
        </div>
        ${failed ? '' : renderHandoff(roster, plan)}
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
  state.busy = true
  state.error = undefined
  render()
  try {
    const { roster, plan } = await ask('load', { input })
    const seat = defaultSeat(roster, preserveSeat ? state.seat : '')
    Object.assign(state, { roster, base: plan, plan, origin, mode: 'choices', condition: null, proof: undefined,
      block: seat?.blockId ?? roster.blocks[0]?.id ?? '', seat: seat?.id ?? '', choices: [], backups: [] })
    state.busy = false
    await updatePanel()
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
      const backups = await ask('backup', { blockId: state.block })
      if (current === refreshId) state.backups = backups
    } else if (state.seat) {
      const choices = await ask('choices', { seatId: state.seat })
      if (current === refreshId) state.choices = choices
    } else state.choices = []
  } catch (error) {
    if (current === refreshId) showError(error)
  } finally {
    if (current === refreshId) { state.busy = false; render() }
  }
}

async function choose(condition: Condition | null, switchToBackup = false) {
  if (state.busy) return
  state.error = undefined
  state.busy = true
  render()
  try {
    const proof = await ask('proof', { condition })
    state.proof = proof
    state.condition = condition
    state.plan = proof.outcome.status === 'optimal' ? proof.outcome.plan : state.base
    state.busy = false
    if (switchToBackup) { state.mode = 'backup'; await updatePanel() }
  } catch (error) { showError(error) }
  finally { state.busy = false; render() }
}

function openDialog(title: string, content: string) {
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
  try {
    const proof = state.proof ?? await ask('proof', { condition: state.condition })
    const information = await ask('verify', { proof })
    state.proof = proof
    const witness = information.proofKind === 'path' ? 'Shortest exchange cycle'
      : information.proofKind === 'cut' ? 'Residual reachability cut' : information.proofKind === 'rule' ? 'Input constraint' : 'Optimal base flow'
    const summary = proof.outcome.status === 'optimal'
      ? `${proof.outcome.plan.objective.critical} critical vacancies, ${proof.outcome.plan.objective.regular} standard vacancies, ${proof.outcome.plan.objective.changed} seats changed.`
      : proof.outcome.reason
    openDialog('Result verified', `<div class="dialog-body"><p>The verifier checked this result without re-running the solver.</p><dl class="proof-data"><dt>Evidence</dt><dd>${witness}</dd><dt>Flow edges checked</dt><dd>${information.edgesChecked}</dd><dt>Conclusion</dt><dd>${escape(summary)}</dd></dl></div><div class="dialog-actions"><button class="button primary" data-action="get-proof">Download proof JSON</button></div>`)
  } catch (error) { showError(error) }
}

function switchBlock(blockId: string) {
  state.block = blockId
  state.seat = state.roster?.seats.find(seat => seat.blockId === blockId)?.id ?? ''
}

function clearCondition() {
  state.condition = null
  state.plan = state.base
  state.proof = undefined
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

app.addEventListener('submit', event => {
  if (!(event.target instanceof HTMLFormElement) || event.target.id !== 'absence-form' || !state.roster) return
  event.preventDefault()
  const staffId = String(new FormData(event.target).get('person'))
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
    case 'scenarios':
      openDialog('Open a scenario', `<div class="dialog-body example-list">${examples.map(({ value, summary }, index) => `<button class="example" data-action="example" data-id="${index}"><span><strong>${escape(value.title)}</strong><small>${escape(summary)}</small></span><span aria-hidden="true">→</span></button>`).join('')}</div>`)
      break
    case 'example': dialog.close(); void load(examples[Number(id)].value, 'Sample scenario'); break
    case 'import': document.querySelector<HTMLInputElement>('#roster-file')!.click(); break
    case 'verify-file': document.querySelector<HTMLInputElement>('#proof-file')!.click(); break
    case 'seat': if (state.busy) break; state.seat = id; state.mode = 'choices'; clearCondition(); void updatePanel(); break
    case 'block': if (state.busy) break; switchBlock(id); void updatePanel(); break
    case 'choices': if (state.busy) break; state.mode = 'choices'; void updatePanel(); break
    case 'backup': if (state.busy) break; state.mode = 'backup'; void updatePanel(); break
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
    case 'proof': void showProof(); break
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
