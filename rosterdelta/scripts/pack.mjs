import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const dist = resolve(root, 'dist')
const file = resolve(dist, 'index.html')
let html = readFileSync(file, 'utf8')

// Keep the regular static build and offer the same app as one offline HTML file.
const script = /<script type="module" crossorigin src="\.\/(assets\/[^"/]+\.js)"><\/script>/
const style = /<link rel="stylesheet" crossorigin href="\.\/(assets\/[^"/]+\.css)">/
if (!script.test(html) || !style.test(html)) throw new Error('The expected Vite entry assets were not built.')
html = html.replace(script, (_tag, asset) => `<script type="module">${readFileSync(resolve(dist, asset), 'utf8').replace(/<\/script/gi, '<\\/script')}</script>`)
html = html.replace(style, (_tag, asset) => {
  const stylesheet = readFileSync(resolve(dist, asset), 'utf8')
  const css = stylesheet.replace(/url\(\.\/([\w-]+\.woff2)\)/g, (_url, font) => {
    const bytes = readFileSync(resolve(dist, 'assets', font)).toString('base64')
    return `url(data:font/woff2;base64,${bytes})`
  })
  return `<style>${css}</style>`
})
const licenses = ['dm-sans', 'space-grotesk'].map(name => readFileSync(resolve(root, 'node_modules', '@fontsource-variable', name, 'LICENSE'), 'utf8'))
const notices = licenses.join('\n\n')
html = html.replace('</body>', () => `<script type="text/plain" id="font-licenses">${notices}</script>\n</body>`)
writeFileSync(resolve(dist, 'RosterDelta.html'), html)
writeFileSync(resolve(dist, 'FONT-LICENSES.txt'), notices)
