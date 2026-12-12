import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { createRequire } from 'node:module'
import { mkdtemp, readFile, rm, rmdir } from 'node:fs/promises'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const root = new URL('../', import.meta.url)
const artifacts = await mkdtemp(join(tmpdir(), 'rosterdelta-browser-'))
const browser = await chromium.launch(process.env.ROSTERDELTA_CHROME
  ? { headless: true, executablePath: process.env.ROSTERDELTA_CHROME }
  : { headless: true, channel: 'chrome' })

try {
  const context = await browser.newContext({ offline: true, viewport: { width: 1440, height: 960 }, acceptDownloads: true })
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
  await schedule.getByText('Bo Lin', { exact: true }).first().waitFor()
  assert.match(await metrics.innerText(), /Seats changed\s+2/)
  assert.equal(await page.getByRole('region', { name: 'Linked changes in this block' }).getByRole('listitem').count(), 2)
  if (process.env.ROSTERDELTA_SCREENSHOT) await page.screenshot({ path: process.env.ROSTERDELTA_SCREENSHOT, fullPage: true, animations: 'disabled' })

  await page.addScriptTag({ path: require.resolve('axe-core/axe.min.js') })
  const audit = await page.evaluate(async () => (await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa'] } })).violations)
  assert.deepEqual(audit.map(item => [item.id, item.nodes.map(node => node.target)]), [])

  await button(/Chen Wu/).focus()
  await page.keyboard.press('Enter')
  await ready()
  assert.match(await metrics.innerText(), /Seats changed\s+3/)
  assert.match(await schedule.innerText(), /Chen Wu/)
  assert.match(await page.evaluate(() => document.activeElement.textContent), /Chen Wu/)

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

  await button('Scenarios').click()
  await button(/Night Market Crew/).click()
  await page.getByText('Same optimal cost', { exact: true }).waitFor()
  assert.deepEqual(errors, [])
  console.log('Offline Chrome: decisions, keyboard, proof download/verification/tamper, CSV, import, absences, scenario switching, and axe checks passed.')
} finally {
  await browser.close()
  await rm(join(artifacts, 'proof.json'), { force: true })
  await rm(join(artifacts, 'roster.csv'), { force: true })
  await rmdir(artifacts)
}
