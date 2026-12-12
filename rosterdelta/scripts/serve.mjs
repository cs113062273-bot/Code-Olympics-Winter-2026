import { createServer } from 'node:http'
import { createReadStream, existsSync } from 'node:fs'
import { stat } from 'node:fs/promises'
import { extname, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../dist', import.meta.url))
const port = Number(process.env.PORT ?? 4173)
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2', '.woff': 'font/woff' }

if (!existsSync(resolve(root, 'index.html'))) {
  console.error('Build missing. Run npm ci and npm run build first.')
  process.exit(1)
}

createServer(async (request, response) => {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.writeHead(405, { Allow: 'GET, HEAD' }).end()
    return
  }
  try {
    const url = new URL(request.url ?? '/', 'http://localhost')
    const path = url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname)
    const file = resolve(root, `.${path}`)
    if (!file.startsWith(`${root}${sep}`)) throw new Error('Outside build directory')
    const type = types[extname(file)]
    if (!type || !(await stat(file)).isFile()) throw new Error('Asset unavailable')
    response.writeHead(200, { 'Content-Type': type, 'X-Content-Type-Options': 'nosniff' })
    if (request.method === 'HEAD') response.end()
    else createReadStream(file).on('error', () => response.destroy()).pipe(response)
  } catch {
    response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Not found')
  }
}).listen(port, '127.0.0.1', () => console.log(`RosterDelta is ready at http://127.0.0.1:${port}`))
