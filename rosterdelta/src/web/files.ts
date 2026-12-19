// Downloads: proof and roster JSON, and the repaired roster as CSV for sharing.
import { staffName, state } from './state.ts'

export function download(filename: string, data: string, type = 'application/json') {
  const url = URL.createObjectURL(new Blob([data], { type }))
  const anchor = Object.assign(document.createElement('a'), { href: url, download: filename })
  anchor.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 5000)
}

function csvValue(value: string) {
  // Spreadsheet apps interpret these prefixes as formulas even in quoted cells.
  return `"${(/^[\s]*[=+\-@]/.test(value) ? `'${value}` : value).replaceAll('"', '""')}"`
}

export function downloadRepairedCsv() {
  const { roster, plan } = state
  const rows = roster?.seats.map((seat, index) => [
    seat.id, seat.label, seat.blockId, seat.critical ? 'critical' : 'standard',
    seat.published ? staffName(seat.published) : '',
    plan?.assignments[index] ? staffName(plan.assignments[index]) : '',
  ]) ?? []
  const lines = ['seat_id,post,block_id,priority,published,repaired', ...rows.map(row => row.map(csvValue).join(','))]
  download('rosterdelta-repaired.csv', lines.join('\r\n'), 'text/csv;charset=UTF-8')
}
