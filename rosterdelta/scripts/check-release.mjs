// Confirms that the built workbench, the committed release copy and (with --live) the public demo are the same file.
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'

const demo = 'https://cs113062273-bot.github.io/rosterdelta/'
const normalize = text => text.replaceAll('\r\n', '\n')
const digest = text => createHash('sha256').update(text).digest('hex')
const sources = {
  build: normalize(await readFile(new URL('../dist/RosterDelta.html', import.meta.url), 'utf8')),
  release: normalize(await readFile(new URL('../../release/RosterDelta.html', import.meta.url), 'utf8')),
}
if (process.argv.includes('--live')) {
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(`${demo}?check=${Date.now()}`, { cache: 'no-store' })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      sources.live = normalize(await response.text())
      break
    } catch (error) {
      if (attempt === 3) throw new Error(`Could not fetch ${demo}: ${error.message}`)
      await new Promise(resolve => setTimeout(resolve, 5000 * attempt))
    }
  }
}
const hashes = Object.fromEntries(Object.entries(sources).map(([name, text]) => [name, digest(text)]))
for (const [name, hash] of Object.entries(hashes)) console.log(`${name.padEnd(7)} ${hash}`)
if (new Set(Object.values(hashes)).size !== 1) {
  console.error('The workbench copies differ. Rebuild, copy dist/RosterDelta.html to release/ and redeploy the demo.')
  process.exit(1)
}
console.log('All workbench copies are identical.')
