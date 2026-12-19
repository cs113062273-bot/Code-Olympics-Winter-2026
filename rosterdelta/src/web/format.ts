// Text helpers shared by every view. Nothing here reads application state.

const characters: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }

/** Escapes text for HTML. Every name, label and message from a roster passes through here. */
export const escape = (value: string) => value.replace(/[&<>"']/g, character => characters[character])

/** HH:mm of a UTC instant. Block times are stored as canonical UTC, so slicing is exact. */
export const time = (iso: string) => iso.slice(11, 16)

const dayFormat = new Intl.DateTimeFormat('en', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
export const date = (iso: string) => dayFormat.format(new Date(iso))

const plurals: Record<string, string> = { person: 'people' }
export const count = (n: number, noun: string) => `${n} ${n === 1 ? noun : plurals[noun] ?? `${noun}s`}`

const decimal = new Intl.NumberFormat('en', { maximumSignificantDigits: 2 })
export const whole = new Intl.NumberFormat('en')

/** A measured time in the largest unit that keeps two significant digits readable. */
export function duration(ms: number): string {
  if (ms >= 5_400_000) return `${decimal.format(ms / 3_600_000)} h`
  if (ms >= 90_000) return `${whole.format(Math.round(ms / 60_000))} min`
  if (ms >= 1000) return `${decimal.format(ms / 1000)} s`
  return `${ms < 10 ? decimal.format(ms) : whole.format(Math.round(ms))} ms`
}
