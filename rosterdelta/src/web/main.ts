// Entry point: wires the page's buttons, forms and file inputs to the session and dialogs.
import '@fontsource-variable/dm-sans'
import '@fontsource-variable/space-grotesk'
import './style.css'
import template from '../../cases/template.json' with { type: 'json' }
import schema from '../../cases/roster.schema.json' with { type: 'json' }
import { app, dialog } from './shell.ts'
import { limits, parseCondition, parseRoster } from '../domain.ts'
import type { AtomicCondition } from '../domain.ts'
import { constrainedRoster } from '../stress.ts'
import { createEditor } from './editor.ts'
import { examples } from './examples.ts'
import { download, downloadRepairedCsv } from './files.ts'
import { state } from './state.ts'
import {
  currentStressSeed, jointActions, openDialog, reportAbsence, resetJoint, runStressTest, showChanges, showExport,
  showJoint, showProof, showScenarios, showStress,
} from './dialogs.ts'
import { ask, cancel, choose, clearCondition, load, showError, switchBlock, tamper, updatePanel } from './session.ts'

state.samples = examples.map(({ value, summary }) => ({ title: value.title, summary }))
let editor: ReturnType<typeof createEditor> | undefined

/** Reloads the current roster with a change, keeping the selected seat. */
function reloadWith(change: (roster: NonNullable<typeof state.roster>) => unknown) {
  if (state.roster) void load(change(state.roster), state.origin, true)
}

dialog.addEventListener('change', event => {
  const control = event.target
  if (!(control instanceof HTMLSelectElement) || control.id !== 'joint-kind') return
  dialog.querySelector<HTMLElement>('#joint-seat-field')!.hidden = control.value !== 'assign'
  dialog.querySelector<HTMLElement>('#joint-block-field')!.hidden = control.value !== 'decline'
})

function submitEditor(form: HTMLFormElement) {
  try {
    const roster = parseRoster(editor!.input(form))
    dialog.close()
    void load(roster, 'Edited roster', true)
  } catch (error) {
    dialog.querySelector<HTMLElement>('#editor-error')!.textContent = (error as Error).message
  }
}

function submitJointAction(form: HTMLFormElement) {
  const values = new FormData(form)
  const kind = String(values.get('kind')) as AtomicCondition['kind']
  const staffId = String(values.get('staffId'))
  const candidate = kind === 'assign' ? { kind, staffId, seatId: String(values.get('seatId')) }
    : { kind, staffId, blockId: String(values.get('blockId')) }
  try {
    const action = parseCondition(candidate, state.roster!) as AtomicCondition
    if (jointActions.some(existing => JSON.stringify(existing) === JSON.stringify(action))) {
      throw new Error('This condition is already in the scenario.')
    }
    jointActions.push(action)
    showJoint(kind)
  } catch (error) {
    dialog.querySelector<HTMLElement>('#joint-error')!.textContent = (error as Error).message
  }
}

app.addEventListener('submit', event => {
  const form = event.target
  if (!(form instanceof HTMLFormElement) || !state.roster) return
  event.preventDefault()
  if (form.id === 'roster-editor' && editor) return submitEditor(form)
  if (form.id === 'joint-action') return submitJointAction(form)
  if (form.id !== 'absence-form') return
  const staffId = String(new FormData(form).get('person'))
  dialog.close()
  reloadWith(roster => ({ ...roster, absences: [...roster.absences, { staffId, blockId: state.block }] }))
})

app.addEventListener('click', event => {
  const button = (event.target as HTMLElement).closest<HTMLButtonElement>('button[data-action]')
  if (!button) return
  const action = button.dataset.action
  const id = button.dataset.id ?? ''
  // Navigation is ignored while the worker is busy, so a slow answer cannot land on the wrong question.
  const idle = !state.busy
  switch (action) {
    case 'close': dialog.close(); break

    // Rosters and files
    case 'scenarios': showScenarios(); break
    case 'example': dialog.close(); void load(examples[Number(id)].value, 'Sample scenario'); break
    case 'import': document.querySelector<HTMLInputElement>('#roster-file')!.click(); break
    case 'verify-file': document.querySelector<HTMLInputElement>('#proof-file')!.click(); break
    case 'template': download('roster-template.json', JSON.stringify(template, null, 2)); break
    case 'schema': download('roster.schema.json', JSON.stringify(schema, null, 2)); break
    case 'export': showExport(); break
    case 'get-input': download('rosterdelta-input.json', JSON.stringify(state.roster, null, 2)); break
    case 'get-csv': downloadRepairedCsv(); break
    case 'get-proof': if (state.proof) download('rosterdelta-proof.json', JSON.stringify(state.proof, null, 2)); break

    // Roster editor
    case 'editor':
      if (idle && state.roster) {
        editor = createEditor(state.roster)
        openDialog('Edit roster', editor.markup())
      }
      break
    case 'editor-section': case 'editor-add': case 'editor-remove': {
      const editForm = dialog.querySelector<HTMLFormElement>('#roster-editor')
      if (editor && editForm) {
        editor.change(editForm, action, id)
        openDialog('Edit roster', editor.markup())
      }
      break
    }

    // Navigation
    case 'seat': if (idle) { state.seat = id; state.mode = 'choices'; clearCondition(); void updatePanel() } break
    case 'block': if (idle) { switchBlock(id); void updatePanel() } break
    case 'choices': if (idle) { state.mode = 'choices'; void updatePanel() } break
    case 'backup': if (idle) { state.mode = 'backup'; void updatePanel() } break
    case 'cancel': cancel(); break

    // Questions
    case 'assign': void choose({ kind: 'assign', seatId: state.seat, staffId: id }); break
    case 'decline': void choose({ kind: 'decline', blockId: state.block, staffId: id }, true); break
    case 'reset': void choose(null); break
    case 'joint':
      if (idle && state.roster?.staff.length) {
        resetJoint(state.condition?.kind === 'joint' ? [...state.condition.actions] : [])
        showJoint()
      }
      break
    case 'joint-remove': jointActions.splice(Number(id), 1); showJoint(); break
    case 'joint-apply': dialog.close(); void choose({ kind: 'joint', actions: [...jointActions] }); break

    // Roster changes
    case 'absence': if (idle) reportAbsence(); break
    case 'undo-absence':
      reloadWith(roster => ({ ...roster, absences: roster.absences.filter(item => item.staffId !== id || item.blockId !== state.block) }))
      break
    case 'lock':
      reloadWith(roster => ({ ...roster, seats: roster.seats.map(seat => seat.id === state.seat ? { ...seat, locked: !seat.locked } : seat) }))
      break
    case 'all-changes': showChanges(); break

    // Proofs
    case 'proof': void showProof(); break
    case 'tamper': void tamper(); break

    // Stress test
    case 'stress': showStress(); break
    case 'stress-run': void runStressTest(); break
    case 'stress-open': {
      const seed = currentStressSeed()
      dialog.close()
      void load(constrainedRoster(seed), `Stress roster, seed ${seed}`)
      break
    }
  }
})

async function openFile(kind: 'roster-file' | 'proof-file', file: File) {
  const maximum = kind === 'roster-file' ? limits.inputBytes : limits.proofBytes
  if (file.size > maximum) throw new Error(`File exceeds ${maximum} bytes.`)
  const value: unknown = JSON.parse((await file.text()).replace(/^\uFEFF/, ''))
  if (kind === 'roster-file') return load(value, 'Imported roster')
  const verified = await ask('verify', { proof: value })
  const verdict = verified.outcome.status === 'optimal'
    ? 'This roster is optimal for the rules and condition in the file.' : 'The condition is infeasible for the rules in the file.'
  openDialog('Proof verified', `<div class="dialog-body"><p>${verdict}</p><p>${verified.edgesChecked} flow edges checked.</p></div>`)
}

for (const kind of ['roster-file', 'proof-file'] as const) {
  const input = document.querySelector<HTMLInputElement>(`#${kind}`)!
  input.addEventListener('change', async () => {
    const file = input.files?.[0]
    input.value = ''
    if (!file) return
    try {
      await openFile(kind, file)
    } catch (error) {
      showError(error)
    }
  })
}

void load(examples[0].value, 'Sample scenario')
