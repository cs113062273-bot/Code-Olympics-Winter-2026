import assert from 'node:assert/strict'
import test from 'node:test'
import { WorkerClient } from '../src/web/worker-client.ts'
import type { RequestData } from '../src/web/worker.ts'

class FakePort {
  onmessage: Worker['onmessage'] = null
  onerror: Worker['onerror'] = null
  closed = false
  sent: Array<{ id: number; kind: keyof RequestData }> = []
  postMessage(data: { id: number; kind: keyof RequestData }) { this.sent.push(data) }
  terminate() { this.closed = true }
  reply(index: number, result: unknown, ok = true) {
    this.onmessage?.call(this as unknown as Worker, { data: { id: this.sent[index].id, ok, result, error: 'bad request' } } as MessageEvent)
  }
}

test('worker cancellation retires queued results and recovers the last confirmed roster', async () => {
  const ports: FakePort[] = []
  const client = new WorkerClient(() => { const port = new FakePort(); ports.push(port); return port })
  const first = client.ask('load', { input: { title: 'safe' } })
  ports[0].reply(0, { roster: { title: 'safe' } })
  await first
  const next = client.ask('proof', { condition: null })
  const rejection = assert.rejects(next, /canceled/)
  client.cancel()
  ports[0].reply(1, { proof: 'stale' })
  await rejection
  assert.ok(ports[0].closed)
  const third = client.ask('choices', { seatId: 'audio' })
  assert.equal(ports[1].sent[0].kind, 'load')
  ports[1].reply(0, { roster: { title: 'safe' } })
  await Promise.resolve()
  assert.equal(ports[1].sent[1].kind, 'choices')
  ports[1].reply(1, [])
  assert.deepEqual(await third, [])
})

test('a timed-out worker is terminated and ordinary request errors do not destroy the next worker', async () => {
  const first = new FakePort(), second = new FakePort()
  const ports = [first, second]
  const client = new WorkerClient(() => ports.shift()!, 25)
  await assert.rejects(client.ask('verify', { proof: {} }), /time limit/)
  assert.ok(first.closed)
  const invalid = client.ask('verify', { proof: {} })
  second.reply(0, null, false)
  await assert.rejects(invalid, /bad request/)
  const valid = client.ask('verify', { proof: {} })
  second.reply(1, {})
  assert.deepEqual(await valid, {})
  assert.equal(second.closed, false)
})
