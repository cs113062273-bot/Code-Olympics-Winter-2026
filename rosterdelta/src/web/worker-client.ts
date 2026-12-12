import type { Roster } from '../domain.ts'
import type { RequestData, ResultData } from './worker.ts'

interface WorkerReply { id: number; ok: boolean; result?: unknown; error?: string; ms?: number }
export interface Timed<Value> { value: Value; ms: number }
type WorkerPort = Pick<Worker, 'onmessage' | 'onerror' | 'postMessage' | 'terminate'>

export class WorkerClient {
  private create: () => WorkerPort
  private deadlineMs: number
  private port?: WorkerPort
  private roster?: Roster
  private loaded = false
  private restore?: Promise<unknown>
  private nextId = 0
  private pending = new Map<number, { timer: ReturnType<typeof setTimeout>; resolve: (value: Timed<unknown>) => void; reject: (reason: Error) => void }>()

  constructor(create: () => WorkerPort, deadlineMs = 20_000) {
    this.create = create
    this.deadlineMs = deadlineMs
  }

  private open() {
    if (this.port) return this.port
    const port = this.create()
    this.port = port
    port.onmessage = ({ data }: MessageEvent<WorkerReply>) => {
      if (port !== this.port) return
      const request = this.pending.get(data.id)
      if (!request) return
      clearTimeout(request.timer)
      this.pending.delete(data.id)
      if (data.ok) request.resolve({ value: data.result, ms: data.ms ?? 0 })
      else request.reject(new Error(data.error ?? 'The calculation failed.'))
    }
    port.onerror = () => {
      if (port === this.port) this.cancel('The calculation worker stopped. Try the operation again.')
    }
    return port
  }

  private send<Key extends keyof RequestData>(kind: Key, data: RequestData[Key]): Promise<Timed<ResultData[Key]>> {
    return new Promise((resolve, reject) => {
      const port = this.open()
      const id = ++this.nextId
      const timer = setTimeout(() => this.cancel('The calculation reached its time limit. The last roster is available to retry.'), this.deadlineMs)
      this.pending.set(id, { timer, resolve: value => resolve(value as Timed<ResultData[Key]>), reject })
      try {
        port.postMessage({ kind, id, ...data })
      } catch (error) {
        clearTimeout(timer)
        this.pending.delete(id)
        reject(error)
      }
    })
  }

  async ask<Key extends keyof RequestData>(kind: Key, data: RequestData[Key]): Promise<ResultData[Key]> {
    return (await this.timed(kind, data)).value
  }

  /** Like ask, but also returns the computation time measured inside the worker. */
  async timed<Key extends keyof RequestData>(kind: Key, data: RequestData[Key]): Promise<Timed<ResultData[Key]>> {
    if (kind !== 'load' && kind !== 'verify' && this.roster && !this.loaded) {
      const recovery = this.restore ?? this.send('load', { input: this.roster })
      this.restore = recovery
      try {
        await recovery
        this.loaded = true
      } finally {
        if (this.restore === recovery) this.restore = undefined
      }
    }
    const result = await this.send(kind, data)
    if (kind === 'load') {
      this.roster = (result.value as ResultData['load']).roster
      this.loaded = true
    }
    return result
  }

  cancel(message = 'Calculation canceled. The last roster is still available.') {
    this.port?.terminate()
    this.port = undefined
    this.loaded = false
    this.restore = undefined
    for (const request of this.pending.values()) {
      clearTimeout(request.timer)
      request.reject(new Error(message))
    }
    this.pending.clear()
  }
}
