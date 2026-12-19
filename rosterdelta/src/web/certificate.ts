// The green proof panel: what the verifier checked for the answer on screen, and the tamper demo.
import { duration, escape, whole } from './format.ts'
import { state } from './state.ts'

/** What each proof kind establishes, in the order the verifier checks it. */
const checkLists: Record<string, string[]> = {
  base: [
    'Every skill, cap, lock and absence is respected',
    'No cheaper repair exists: every residual edge has a nonnegative reduced cost',
    'Cost recomputed from the roster rules',
  ],
  path: [
    'The best repair is optimal',
    'This change uses the cheapest exchange cycle: every distance label holds',
    'New roster recomputed from the roster rules',
  ],
  cut: ['The best repair is optimal', 'No exchange can make this change: no residual edge leaves the cut'],
  rule: ['A roster rule blocks this change before any search'],
  'joint-flow': [
    'Every condition holds in the joint repair',
    'No cheaper joint repair exists: every residual edge has a nonnegative reduced cost',
    'Cost recomputed from the roster rules',
  ],
  'joint-cut': ['No repair satisfies every condition: the cut has less capacity than the seats it must fill'],
  'joint-rule': ['The conditions conflict with a roster rule'],
}

export function renderCertificate(failed: boolean): string {
  const check = state.check
  if (check.status !== 'verified') {
    const rejected = check.status === 'failed'
    const text = rejected ? `Proof rejected: ${check.message}` : 'Checking the proof…'
    return `<section class="certificate ${rejected ? 'rejected' : 'pending'}" aria-label="Proof" aria-live="polite">`
      + `<div class="cert-head"><span class="seal" aria-hidden="true">${rejected ? '!' : '…'}</span><div><strong>${escape(text)}</strong></div></div></section>`
  }
  const tamper = check.tamper
  const verdict = tamper && !tamper.running && (tamper.accepted ? 'The verifier accepted the change.' : `Rejected: ${escape(tamper.message)}`)
  const tamperText = !tamper ? '' : tamper.running ? '<p class="tamper">Checking the altered proof…</p>'
    : `<p class="tamper ${tamper.accepted ? 'accepted' : ''}"><strong>${escape(tamper.label)}.</strong> ${verdict}</p>`
  const summary = `${whole.format(check.edges)} edges checked in ${duration(check.ms)} by a verifier that never runs the solver`
  const checks = (checkLists[check.kind] ?? checkLists.base).map(item => `<li>${escape(item)}</li>`).join('')
  return `<section class="certificate" aria-label="Proof" aria-live="polite">
    <div class="cert-head"><span class="seal" aria-hidden="true">✓</span><div><strong>${failed ? 'Infeasible' : 'Optimal'}, verified</strong><small>${summary}</small></div></div>
    <ul class="checks">${checks}</ul>
    ${tamperText}
    <div class="cert-actions"><button class="button secondary" data-action="tamper" ${state.busy || tamper?.running ? 'disabled' : ''}>Tamper with proof</button>`
    + `<button class="button quiet" data-action="proof" ${state.busy ? 'disabled' : ''}>View proof</button></div>
  </section>`
}
