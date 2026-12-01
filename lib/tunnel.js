/**
 * cloudflared supervisor: one tunnel process, a bounded log ring, state
 * transitions, and a small restart budget. It never prints; the owning plugin
 * exposes the snapshot over its Remote route.
 */

import { spawn } from 'node:child_process'

const QUICK_URL = /https:\/\/[a-z0-9][a-z0-9-]*\.trycloudflare\.com/iu
const MAX_LINES = 200
const MAX_RESTARTS = 5
const STOP_GRACE_MS = 4_000

/** Supervisor states: idle, spawning, awaiting connector, connected, failed. */
const STATES = Object.freeze({
  stopped: 'stopped',
  starting: 'starting',
  running: 'running',
  error: 'error',
})

export class TunnelSupervisor {
  /**
   * @param {object} options
   * @param {'quick' | 'named'} options.mode
   * @param {string} options.binary
   * @param {'auto' | 'http2' | 'quic'} options.protocol
   * @param {number} options.localPort port the connector must reach.
   * @param {string | undefined} options.token named-tunnel token.
   * @param {() => void} options.onChange called on every observable change.
   */
  constructor(options) {
    this.mode = options.mode
    this.binary = options.binary
    this.protocol = options.protocol
    this.localPort = options.localPort
    this.token = options.token
    this.onChange = options.onChange

    this.state = STATES.stopped
    this.url = undefined
    this.pid = undefined
    this.startedAt = undefined
    this.restarts = 0
    this.lastError = undefined
    this.lines = []
    this.child = undefined
    this.stopping = false
    this.restartTimer = undefined
    this.killTimer = undefined
  }

  snapshot() {
    return {
      state: this.state,
      mode: this.mode,
      url: this.url,
      pid: this.pid,
      startedAt: this.startedAt,
      restarts: this.restarts,
      lastError: this.lastError,
      log: this.lines.slice(-60),
    }
  }

  args() {
    const common = ['--no-autoupdate']
    if (this.protocol !== 'auto') common.push('--protocol', this.protocol)
    if (this.mode === 'quick') {
      return ['tunnel', '--url', `http://127.0.0.1:${this.localPort}`, ...common]
    }
    // `run` has its own flag set: the shared flags must precede the subcommand.
    return ['tunnel', ...common, 'run']
  }

  remember(line) {
    const text = line.trimEnd()
    if (text === '') return
    this.lines.push(text)
    if (this.lines.length > MAX_LINES) this.lines.splice(0, this.lines.length - MAX_LINES)
    if (this.mode === 'quick' && this.url === undefined) {
      const match = QUICK_URL.exec(text)
      if (match !== null) {
        this.url = match[0].toLowerCase()
        if (this.state === STATES.starting) this.state = STATES.running
      }
    }
    if (this.mode === 'named' && this.state === STATES.starting && /Registered tunnel connection/u.test(text)) {
      this.state = STATES.running
    }
    this.onChange()
  }

  start() {
    if (this.child !== undefined) return
    this.stopping = false
    this.clearRestart()
    this.state = STATES.starting
    this.url = undefined
    this.lastError = undefined
    this.startedAt = new Date().toISOString()
    this.onChange()

    const env = { ...process.env }
    if (this.mode === 'named' && this.token !== undefined) env.TUNNEL_TOKEN = this.token

    let child
    try {
      child = spawn(this.binary, this.args(), { env, stdio: ['ignore', 'pipe', 'pipe'] })
    } catch (error) {
      this.fail(`cannot start ${this.binary}: ${error.message}`)
      return
    }
    this.child = child
    this.pid = child.pid

    const pump = (chunk) => {
      for (const line of String(chunk).split('\n')) this.remember(line)
    }
    child.stdout?.on('data', pump)
    child.stderr?.on('data', pump)

    child.on('error', (error) => {
      this.fail(error.code === 'ENOENT'
        ? `cloudflared not found at ${this.binary}`
        : `cloudflared error: ${error.message}`)
    })

    child.on('exit', (code, signal) => {
      this.child = undefined
      this.pid = undefined
      this.clearKill()
      if (this.stopping) {
        this.state = STATES.stopped
        this.onChange()
        return
      }
      const reason = signal !== null ? `signal ${signal}` : `exit code ${String(code)}`
      this.lastError = `cloudflared stopped (${reason})`
      this.state = STATES.error
      this.onChange()
      this.scheduleRestart()
    })
  }

  scheduleRestart() {
    if (this.stopping || this.restartTimer !== undefined || this.restarts >= MAX_RESTARTS) return
    this.restarts += 1
    const delay = Math.min(2_000 * this.restarts, 30_000)
    this.restartTimer = setTimeout(() => {
      this.restartTimer = undefined
      if (!this.stopping) this.start()
    }, delay)
    this.restartTimer.unref?.()
  }

  clearRestart() {
    if (this.restartTimer !== undefined) {
      clearTimeout(this.restartTimer)
      this.restartTimer = undefined
    }
  }

  clearKill() {
    if (this.killTimer !== undefined) {
      clearTimeout(this.killTimer)
      this.killTimer = undefined
    }
  }

  /** Record a configuration-level failure without spawning anything. */
  noteError(message) {
    this.lastError = message
    this.state = STATES.error
    this.onChange()
  }

  fail(message) {
    this.lastError = message
    this.state = STATES.error
    this.child = undefined
    this.pid = undefined
    this.onChange()
  }

  stop() {
    this.stopping = true
    this.clearRestart()
    this.restarts = 0
    const child = this.child
    if (child === undefined) {
      this.state = STATES.stopped
      this.onChange()
      return Promise.resolve()
    }
    return new Promise((resolve) => {
      this.killTimer = setTimeout(() => {
        child.kill('SIGKILL')
        resolve()
      }, STOP_GRACE_MS)
      this.killTimer.unref?.()
      child.once('exit', () => {
        this.clearKill()
        resolve()
      })
      child.kill('SIGTERM')
    })
  }

  restart() {
    return this.stop().then(() => {
      this.restarts = 0
      this.start()
    })
  }
}

export { STATES }
