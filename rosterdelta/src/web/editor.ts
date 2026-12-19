import type { Roster } from '../domain.ts'
import { escape } from './format.ts'

type Section = 'blocks' | 'staff' | 'seats' | 'absences'
type Field = [name: string, label: string, kind?: 'number' | 'list' | 'boolean' | 'nullable']
const fields: Record<Section, Field[]> = {
  blocks: [['id', 'ID'], ['label', 'Display label'], ['start', 'Start (UTC)'], ['end', 'End (UTC)']],
  staff: [['id', 'ID'], ['name', 'Staff name'], ['skills', 'Skill IDs', 'list'], ['blocks', 'Available block IDs', 'list'], ['maxShifts', 'Shift cap', 'number']],
  seats: [['id', 'ID'], ['label', 'Post name'], ['blockId', 'Block ID'], ['skill', 'Required skill'], ['published', 'Assignee ID', 'nullable'], ['critical', 'Critical', 'boolean'], ['locked', 'Locked', 'boolean']],
  absences: [['staffId', 'Staff ID'], ['blockId', 'Block ID']],
}

function getDraft(roster: Roster): {version: 1; title: string} & Record<Section, Array<Record<string, unknown>>> {
  return structuredClone(roster) as unknown as {version: 1; title: string} & Record<Section, Array<Record<string, unknown>>>
}

export function createEditor(roster: Roster, sections: Section[] = ['blocks', 'staff', 'seats', 'absences']) {
  const draft = getDraft(roster)
  let selected = sections[0]

  function harvest(form: HTMLFormElement) {
    const values = new FormData(form)
    draft.title = String(values.get('roster-title'))
    draft[selected] = draft[selected].map((_, index) => Object.fromEntries(fields[selected].map(([name, , kind]) => {
      const raw = String(values.get(`${index}-${name}`) ?? '')
      const value = kind === 'number' ? (raw.trim() ? Number(raw) : null) : kind === 'boolean' ? raw === 'on'
        : kind === 'list' ? raw.split(',').map(item => item.trim()).filter(Boolean) : kind === 'nullable' && !raw.trim() ? null : raw
      return [name, value]
    })))
  }

  function markup() {
    const rows = draft[selected]
    const inputs = rows.map((row, index) => {
      const cells = fields[selected].map(([name, title, kind]) => {
        const id = `${index}-${name}`
        const value = row[name]
        const text = Array.isArray(value) ? value.join(', ') : value ?? ''
        const control = kind === 'boolean' ? `type="checkbox" ${value ? 'checked' : ''}`
          : `type="${kind === 'number' ? 'number' : 'text'}" value="${escape(String(text))}"`
        return `<td><input ${control} name="${id}" aria-label="${title}, row ${index + 1}"></td>`
      }).join('')
      return `<tr>${cells}<td><button type="button" class="text-button" data-action="editor-remove" data-id="${index}" aria-label="Remove row ${index + 1}">Remove</button></td></tr>`
    }).join('')
    return `<form id="roster-editor" novalidate>
      <div class="dialog-body editor-body">
        <label for="roster-title">Roster title</label><input id="roster-title" name="roster-title" value="${escape(draft.title)}">
        <div class="view-tabs" aria-label="Roster fields">${sections.map(section => `<button type="button" data-action="editor-section" data-id="${section}" aria-pressed="${section === selected}">${section[0].toUpperCase() + section.slice(1)}</button>`).join('')}</div>
        <p>Use the same IDs across tables. Separate multiple skill or block IDs with commas. Times use UTC, for example 2026-12-19T14:00:00Z.</p>
        <div class="editor-grid"><table><thead><tr>${fields[selected].map(([, title]) => `<th scope="col">${title}</th>`).join('')}<th scope="col">Actions</th></tr></thead><tbody>${inputs}</tbody></table></div>
        <button type="button" class="button secondary" data-action="editor-add">Add row</button>
        <p id="editor-error" role="alert"></p>
      </div>
      <div class="dialog-actions"><button type="button" class="button secondary" data-action="template">Download template</button><button type="button" class="button secondary" data-action="schema">JSON Schema</button><button class="button primary" type="submit">Apply roster</button></div>
    </form>`
  }

  return {
    markup,
    change(form: HTMLFormElement, action: string, id: string) {
      harvest(form)
      if (action === 'editor-section' && sections.includes(id as Section)) selected = id as Section
      else if (action === 'editor-add') draft[selected].push({})
      else if (action === 'editor-remove') draft[selected].splice(Number(id), 1)
    },
    input(form: HTMLFormElement) { harvest(form); return draft },
  }
}
