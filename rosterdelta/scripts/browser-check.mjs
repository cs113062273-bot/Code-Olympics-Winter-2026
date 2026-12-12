import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { createRequire } from 'node:module'
import { mkdtemp, readFile, rm, rmdir } from 'node:fs/promises'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { denseRoster } from './dense-roster.ts'

const require = createRequire(import.meta.url)
const root = new URL('../', import.meta.url)
const artifacts = await mkdtemp(join(tmpdir(), 'rosterdelta-browser-'))
const browser = await chromium.launch(process.env.ROSTERDELTA_CHROME
  ? { headless: true, executablePath: process.env.ROSTERDELTA_CHROME }
  : { headless: true, ...(process.env.ROSTERDELTA_BUNDLED_CHROMIUM === '1' ? {} : { channel: 'chrome' }) })

try {
  const context = await browser.newContext({ offline: true, viewport: { width: 1440, height: 960 }, acceptDownloads: true })
  await context.addInitScript(() => {
    const NativeWorker = window.Worker
    window.Worker = class extends NativeWorker {
      constructor(...args) {
        super(...args)
        this.held = new Set()
        Object.defineProperty(this, 'onmessage', { set: handler => {
          this.addEventListener('message', event => {
            if (!this.held.delete(event.data.id)) { handler(event); return }
            const queue = window.rosterdeltaHeldReplies ??= []
            queue.push(() => handler(event))
            window.rosterdeltaReleaseProof = () => { for (const release of queue.splice(0)) release() }
          })
        } })
      }
      postMessage(message, ...args) {
        if (window.rosterdeltaHoldProof && message.kind === 'verify') this.held.add(message.id)
        return super.postMessage(message, ...args)
      }
    }
  })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  const button = name => page.getByRole('button', { name })
  const schedule = page.getByRole('table')
  const metrics = page.getByRole('region', { name: 'Roster summary' })
  const dialog = page.getByRole('dialog')
  const ready = () => page.locator('main[aria-busy="false"]').waitFor()

  await page.goto(new URL('dist/RosterDelta.html', root).href)
  await ready()
  const certificate = page.getByRole('region', { name: 'Proof' })
  await certificate.getByText('Optimal, verified').waitFor()
  assert.match(await certificate.innerText(), /63 edges checked/)
  for (const expected of [/Gave one seat to a different person\. Rejected: Claimed assignments do not match/, /Claimed one fewer change.*Rejected: Claimed cost or objective/, /Moved one unit of flow.*Rejected: Flow does not balance/]) {
    await button('Tamper with proof').click()
    await certificate.getByText(expected).waitFor()
  }
  await schedule.getByText('Bo Lin', { exact: true }).first().waitFor()
  assert.match(await metrics.innerText(), /Seats changed\s+2/)
  assert.equal(await page.getByRole('region', { name: 'Linked changes in this block' }).getByRole('listitem').count(), 2)
  if (process.env.ROSTERDELTA_SCREENSHOT) await page.screenshot({ path: process.env.ROSTERDELTA_SCREENSHOT, fullPage: true, animations: 'disabled' })

  await page.addScriptTag({ path: require.resolve('axe-core/axe.min.js') })
  const audit = await page.evaluate(async () => (await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa'] } })).violations)
  assert.deepEqual(audit.map(item => [item.id, item.nodes.map(node => node.target)]), [])

  await page.evaluate(() => { window.rosterdeltaHoldProof = true })
  await button('View proof').click()
  await page.waitForFunction(() => typeof window.rosterdeltaReleaseProof === 'function')

  await button(/Chen Wu/).focus()
  await page.keyboard.press('Enter')
  await ready()
  assert.match(await metrics.innerText(), /Seats changed\s+3/)
  assert.match(await schedule.innerText(), /Chen Wu/)
  assert.match(await page.evaluate(() => document.activeElement.textContent), /Chen Wu/)
  await page.evaluate(() => { window.rosterdeltaHoldProof = false; window.rosterdeltaReleaseProof() })
  assert.equal(await dialog.isVisible(), false, 'A delayed base certificate must not replace the selected scenario.')

  await button(/What if Bo can/).click()
  await page.getByRole('heading', { name: 'If someone can’t come' }).waitFor()
  await ready()
  assert.match(await metrics.innerText(), /Seats changed\s+4/)
  await button('Review all changes').click()
  assert.equal(await dialog.locator('li').count(), 4)
  await button('Close').click()

  await button('View proof').click()
  await dialog.getByRole('heading', { name: 'Result verified' }).waitFor()
  const proofDownload = page.waitForEvent('download')
  await button('Download proof JSON').click()
  const proofPath = join(artifacts, 'proof.json')
  await (await proofDownload).saveAs(proofPath)
  const proof = JSON.parse(await readFile(proofPath, 'utf8'))
  assert.equal(proof.outcome.plan.objective.changed, 4)
  const verification = spawnSync(process.execPath, ['src/cli.ts', 'verify', proofPath], { cwd: fileURLToPath(root), encoding: 'utf8' })
  assert.equal(verification.status, 0, verification.stderr)
  await button('Close').click()

  await page.locator('#proof-file').setInputFiles(proofPath)
  await dialog.getByRole('heading', { name: 'Proof verified' }).waitFor()
  await button('Close').click()
  proof.outcome.plan.cost--
  await page.locator('#proof-file').setInputFiles({ name: 'wrong.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(proof)) })
  await page.getByRole('alert').getByText(/Claimed cost/).waitFor()

  await button('Export', { exact: true }).click()
  const csvDownload = page.waitForEvent('download')
  await button(/Repaired roster CSV/).click()
  const csvPath = join(artifacts, 'roster.csv')
  await (await csvDownload).saveAs(csvPath)
  const csv = await readFile(csvPath, 'utf8')
  assert.match(csv, /"audio-lead","Audio lead","doors","critical","Alex Morgan","Chen Wu"/)
  await button('Close').click()

  await page.locator('#roster-file').setInputFiles(fileURLToPath(new URL('cases/bottleneck.json', root)))
  await page.getByText('Museum Open House', { exact: false }).first().waitFor()
  await ready()
  await button('Backup risk').click()
  await ready()
  await button(/Ari Shah.*critical vacancy/).click()
  await ready()
  assert.match(await metrics.innerText(), /Critical vacancies\s+1/)

  await button('Report absence').click()
  await page.getByLabel('Who can’t work this block?').selectOption('ari')
  await button('Apply absence').click()
  await ready()
  await button('Remove absence for Ari Shah').waitFor()
  assert.match(await metrics.innerText(), /Critical vacancies\s+1/)
  await button('Remove absence for Ari Shah').click()
  await ready()
  assert.match(await metrics.innerText(), /Critical vacancies\s+0/)

  await button(/Night Market Crew/).click()
  await page.getByText('Same optimal cost', { exact: true }).waitFor()
  await button('Edit roster').click()
  await page.getByLabel('Roster title').fill('Edited night market')
  await button('Seats', { exact: true }).click()
  await page.getByLabel('Post name, row 1').fill('Radio control')
  const templateDownload = page.waitForEvent('download')
  await button('Download template').click()
  assert.equal((await templateDownload).suggestedFilename(), 'roster-template.json')
  const schemaDownload = page.waitForEvent('download')
  await button('JSON Schema').click()
  assert.equal((await schemaDownload).suggestedFilename(), 'roster.schema.json')
  await button('Apply roster').click()
  await ready()
  await page.getByText('Edited night market', { exact: false }).first().waitFor()
  await page.getByRole('heading', { name: 'Radio control' }).waitFor()

  await button(/Two-block production crew/).click()
  await ready()
  await button(/Ari Shah/).click()
  await ready()
  const exchange = page.getByRole('region', { name: 'Certified exchange across time blocks' })
  await exchange.getByText(/Morning.*Audio lead/).first().waitFor()
  await exchange.getByText(/Evening.*Support desk/).first().waitFor()

  await button(/Winter Showcase/).click()
  await ready()
  await button('Backup risk').click()
  await page.getByRole('heading', { name: /Locked.*needs action/ }).waitFor()
  assert.match(await page.locator('.blocked-choice').first().innerText(), /Liv Hassan/)
  await button('Joint scenario').click()
  await page.getByLabel('Staff', { exact: true }).selectOption('bo')
  await button('Add condition').click()
  await page.getByLabel('Staff', { exact: true }).selectOption('chen')
  await button('Add condition').click()
  await button('Check joint scenario').click()
  await ready()
  assert.match(await metrics.innerText(), /Critical vacancies\s+1/)
  await button('View proof').click()
  await dialog.getByText('Joint optimal flow').waitFor()
  await button('Close').click()
  const dense = { name: 'dense.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(denseRoster())) }
  await page.locator('#roster-file').setInputFiles(dense)
  await button('Cancel calculation').click()
  await ready()
  await page.getByText('Calculation canceled', { exact: false }).waitFor()
  await page.getByText('Winter Showcase', { exact: false }).first().waitFor()
  const denseStart = Date.now()
  await page.locator('#roster-file').setInputFiles(dense)
  await page.getByText('Dense maximum roster', { exact: false }).first().waitFor({ timeout: 20_000 })
  await ready()
  const denseLoad = Date.now() - denseStart
  await button('Backup risk').click()
  await ready()
  assert.equal(await page.getByText('time limit', { exact: false }).count(), 0)
  console.log(`Offline Chromium: 300 staff, 24 blocks and 500 seats loaded in ${denseLoad} ms after one canceled load; backup risk completed.`)
  assert.deepEqual(errors, [])
  console.log('Offline Chromium: decisions, keyboard, proof race and verification, CSV, editor, schema, cross-block exchange, joint conditions, maximum-size cancel and load, and axe checks passed.')
} finally {
  await browser.close()
  await rm(join(artifacts, 'proof.json'), { force: true })
  await rm(join(artifacts, 'roster.csv'), { force: true })
  await rmdir(artifacts)
}
