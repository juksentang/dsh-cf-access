/**
 * Cloudflare Tunnel remote access for the DSH Web GUI.
 *
 * The Host half owns the whole external leg, so DSH itself keeps listening on
 * loopback and needs no `trustedHosts` or `publicUrl` change: a loopback origin
 * proxy rewrites the browser-facing authority to the listener's own origin, and
 * a supervised cloudflared connector publishes that proxy. The setup route
 * provisions the Cloudflare side — named tunnel, VPC Service, Worker, and
 * optionally Access with passkeys — from an API token the user pastes into the
 * panel; that token is used once and never stored.
 */

import { accessSync, constants as fsConstants, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, hostname } from 'node:os'
import { join } from 'node:path'

import { startOriginProxy } from './lib/proxy.js'
import { TunnelSupervisor } from './lib/tunnel.js'
import { WORKER_SCRIPT } from './lib/worker-script.js'
import { instanceSlug, provision, teardown } from './lib/provision.js'

/** Stable Cordis plugin name. */
export const name = 'cf-access'

/** Services this plugin reads: the Web carrier and the browser-trust fence. */
export const inject = ['webServer', 'connection']

const STATUS_PATH = '/api/cf-access.status'
const CONTROL_PATH = '/api/cf-access.control'
const SETUP_PATH = '/api/cf-access.setup'
const TEARDOWN_PATH = '/api/cf-access.teardown'
const LOGIN_PATH = '/login'
const TUNNEL_MARKER = 'x-dsh-cf-tunnel'
const DOWNLOAD_PATH = '/__cf-access/download'
const MAX_DOWNLOAD_BYTES = 256 * 1024 * 1024
const DEFAULT_TOKEN_ENV = 'CLOUDFLARE_TUNNEL_TOKEN'
const MAX_NOTES = 40

const DSH_HOME = process.env.DSH_HOME ?? join(homedir(), '.dsh')
const STATE_DIR = join(DSH_HOME, 'cf-access')
const STATE_PATH = join(STATE_DIR, 'state.json')
const PROVISIONED_TOKEN_PATH = join(STATE_DIR, 'tunnel-token')

const DEFAULTS = Object.freeze({
  mode: 'quick',
  binary: 'cloudflared',
  protocol: 'http2',
  localPort: 3090,
  hostname: undefined,
  publicUrl: undefined,
  tokenEnv: DEFAULT_TOKEN_ENV,
  tokenFile: undefined,
  remoteMaxBytes: 100_000_000,
  sessionCookieMinutes: 0,
  accessSession: '24h',
  autoStart: true,
})

/**
 * Normalize and validate the row config.
 * @param {Record<string, unknown> | undefined} raw row config.
 * @returns {typeof DEFAULTS & { hostname?: string }} validated config.
 * @throws when a field has an unusable value.
 */
function normalizeConfig(raw) {
  const config = { ...DEFAULTS, ...(raw ?? {}) }
  if (config.mode !== 'quick' && config.mode !== 'named') {
    throw new Error(`cf-access: mode must be "quick" or "named", received ${JSON.stringify(config.mode)}`)
  }
  if (config.protocol !== 'auto' && config.protocol !== 'http2' && config.protocol !== 'quic') {
    throw new Error(`cf-access: protocol must be "auto", "http2", or "quic", received ${JSON.stringify(config.protocol)}`)
  }
  if (!Number.isInteger(config.localPort) || config.localPort < 1 || config.localPort > 65_535) {
    throw new Error(`cf-access: localPort must be an integer port, received ${JSON.stringify(config.localPort)}`)
  }
  if (config.publicUrl !== undefined && config.publicUrl !== null) {
    let parsed
    try {
      parsed = new URL(String(config.publicUrl))
    } catch {
      throw new Error(`cf-access: publicUrl must be an absolute http(s) URL, received ${JSON.stringify(config.publicUrl)}`)
    }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      throw new Error(`cf-access: publicUrl must use http or https, received ${JSON.stringify(config.publicUrl)}`)
    }
    config.publicUrl = parsed.href
  } else {
    config.publicUrl = undefined
  }
  if (config.hostname !== undefined && config.hostname !== null && config.hostname !== '') {
    if (/\s|\//u.test(config.hostname)) {
      throw new Error(`cf-access: hostname must be a bare host, received ${JSON.stringify(config.hostname)}`)
    }
  } else {
    config.hostname = undefined
  }
  if (config.mode === 'named' && config.hostname === undefined && config.publicUrl === undefined) {
    throw new Error('cf-access: named mode requires hostname (published host) or publicUrl (the browser-facing root)')
  }
  if (typeof config.binary !== 'string' || config.binary === '') {
    throw new Error('cf-access: binary must name the cloudflared executable')
  }
  if (typeof config.tokenEnv !== 'string' || config.tokenEnv === '') {
    throw new Error('cf-access: tokenEnv must name the environment variable holding the tunnel token')
  }
  if (config.tokenFile !== undefined && config.tokenFile !== null && config.tokenFile !== '' && typeof config.tokenFile !== 'string') {
    throw new Error('cf-access: tokenFile must be a path')
  }
  if (config.tokenFile === '') config.tokenFile = undefined
  if (typeof config.accessSession !== 'string' || !/^[1-9]\d*(m|h|d|w)$/u.test(config.accessSession)) {
    throw new Error(`cf-access: accessSession must look like 30m, 12h, 7d, or 4w, received ${JSON.stringify(config.accessSession)}`)
  }
  if (!Number.isInteger(config.sessionCookieMinutes) || config.sessionCookieMinutes < 0) {
    throw new Error(`cf-access: sessionCookieMinutes must be a non-negative integer, received ${JSON.stringify(config.sessionCookieMinutes)}`)
  }
  if (!Number.isInteger(config.remoteMaxBytes) || config.remoteMaxBytes < 0) {
    throw new Error(`cf-access: remoteMaxBytes must be a non-negative integer, received ${JSON.stringify(config.remoteMaxBytes)}`)
  }
  return config
}

const DOWNLOAD_TYPES = {
  '.pdf': 'application/pdf',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif',
  '.svg': 'image/svg+xml', '.csv': 'text/csv', '.json': 'application/json', '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8', '.zip': 'application/zip', '.gz': 'application/gzip', '.tar': 'application/x-tar',
  '.mp4': 'video/mp4', '.mp3': 'audio/mpeg', '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
}

/** One download response's media type, from the name or the path's extension. */
function downloadType(name, path) {
  const source = (name || path || '').toLowerCase()
  const dot = source.lastIndexOf('.')
  return (dot === -1 ? undefined : DOWNLOAD_TYPES[source.slice(dot)]) ?? 'application/octet-stream'
}

/** A filename safe for a `Content-Disposition` quoted string. */
function dispositionName(name) {
  const fallback = name.replace(/[^\x20-\x7e]/gu, '_').replace(/["\\]/gu, '_').slice(0, 120) || 'download'
  return { fallback, encoded: encodeURIComponent(name) }
}

/** Read the persisted provisioning state, if any. */
function readState() {
  try {
    return JSON.parse(readFileSync(STATE_PATH, 'utf8'))
  } catch {
    return undefined
  }
}

/** Persist the provisioning state (0600; it names Cloudflare resources, not secrets). */
function writeState(state) {
  mkdirSync(STATE_DIR, { recursive: true, mode: 0o700 })
  writeFileSync(STATE_PATH, `${JSON.stringify(state, null, 2)}\n`, { mode: 0o600 })
}

/** Persist the tunnel token (0600) so a restart reconnects without the API token. */
function writeTunnelToken(token) {
  mkdirSync(STATE_DIR, { recursive: true, mode: 0o700 })
  writeFileSync(PROVISIONED_TOKEN_PATH, token, { mode: 0o600 })
}

/**
 * Mount the tunnel supervisor, the origin proxy, the status routes, and the
 * one-shot setup route.
 * @param {import('@deepseek-ai/cordis').Context} ctx owning Context.
 * @param {Record<string, unknown> | undefined} raw row config.
 */
export function apply(ctx, raw) {
  const config = normalizeConfig(raw)
  const notes = []

  /** Effective login lifetime in minutes: provisioned state first, then the row. */
  const sessionMinutes = () => {
    const stored = state?.sessionMinutes
    return Number.isInteger(stored) && stored >= 0 ? stored : config.sessionCookieMinutes
  }

  /** Cloudflare duration string for a minute count (30m / 8h / 720h). */
  const durationFromMinutes = (minutes) => {
    if (minutes === 0) return config.accessSession
    const hours = Math.floor(minutes / 60)
    const rest = minutes % 60
    if (hours === 0) return `${rest}m`
    return rest === 0 ? `${hours}h` : `${hours}h${rest}m`
  }

  /** Size cap for a remote transfer: the configured limit, otherwise the safety bound. */
  const remoteCap = () => (config.remoteMaxBytes > 0 ? config.remoteMaxBytes : MAX_DOWNLOAD_BYTES)

  /** Record one operational line the status page can show. */
  const note = (line) => {
    notes.push(line)
    if (notes.length > MAX_NOTES) notes.splice(0, notes.length - MAX_NOTES)
  }

  let state = readState()
  /** Last setup run: steps stay visible until the page reloads them. */
  let provisioning

  /** Effective deployment: a provisioned state outranks the row config. */
  const runtime = () => {
    if (state !== undefined) {
      return {
        mode: 'named',
        publicUrl: state.publicUrl,
        hostname: state.hostname,
        tokenFile: PROVISIONED_TOKEN_PATH,
        zeroTrust: state.zeroTrust === true,
      }
    }
    return {
      mode: config.mode,
      publicUrl: config.publicUrl,
      hostname: config.hostname,
      tokenFile: config.tokenFile,
      zeroTrust: false,
    }
  }

  /** Whether one proxied URL is the GUI document (never an asset or an API call). */
  /** Absolute path in either the POSIX or the Windows spelling. */
  const isAbsoluteHostPath = (value) => value.startsWith('/')
    || /^[A-Za-z]:[\\/]/u.test(value)
    || value.startsWith('\\\\')

  const isIndexPath = (url) => {
    const path = (url.split('?')[0] ?? '/')
    return path === '/' || path === '/index.html'
  }

  /** A navigation that already came back from the login entry once must not loop. */
  const alreadyReentered = (url) => {
    try {
      return new URL(url, 'http://dsh.invalid').searchParams.has('_relogin')
    } catch {
      return false
    }
  }

  /** Tunnel token: environment, a state file the setup wrote, or a configured file. */
  const readTunnelToken = (tokenFile) => {
    const fromEnv = process.env[config.tokenEnv]
    if (typeof fromEnv === 'string' && fromEnv !== '') return fromEnv
    if (tokenFile === undefined) return undefined
    try {
      const value = readFileSync(tokenFile, 'utf8').trim()
      return value === '' ? undefined : value
    } catch {
      return undefined
    }
  }

  /**
   * Resolve the connector executable: an explicit path wins, otherwise
   * `cloudflared` prefers the copy under this Harness home and falls back to PATH.
   */
  const resolveBinary = (configured) => {
    if (configured !== 'cloudflared') return configured
    const managed = join(DSH_HOME, 'bin', 'cloudflared')
    try {
      accessSync(managed, fsConstants.X_OK)
      return managed
    } catch {
      return configured
    }
  }

  let supervisor
  const mountSupervisor = () => {
    const current = runtime()
    const created = new TunnelSupervisor({
      mode: current.mode,
      binary: resolveBinary(config.binary),
      protocol: config.protocol,
      localPort: config.localPort,
      token: current.mode === 'named' ? readTunnelToken(current.tokenFile) : undefined,
      onChange: () => {},
    })
    if (current.mode === 'named' && created.token === undefined) {
      created.noteError(`named mode needs a tunnel token in ${current.tokenFile ?? config.tokenEnv}`)
      return created
    }
    return created
  }

  supervisor = mountSupervisor()

  /** Advertised external root of the GUI, with a trailing slash. */
  const publicBase = () => {
    const current = runtime()
    if (current.publicUrl !== undefined) return current.publicUrl
    if (current.mode === 'named') return current.hostname === undefined ? undefined : `https://${current.hostname}/`
    return supervisor.url === undefined ? undefined : `${supervisor.url}/`
  }

  const loginUrl = () => {
    const base = publicBase()
    if (base === undefined) return undefined
    try {
      return ctx.connection.authenticatedUrl(base)
    } catch (error) {
      note(`login link unavailable: ${error.message}`)
      return undefined
    }
  }

  const status = () => {
    let origin
    try {
      origin = ctx.webServer.getOrigin()
    } catch {
      origin = undefined
    }
    const current = runtime()
    return {
      configured: {
        mode: current.mode,
        protocol: config.protocol,
        binary: config.binary,
        localPort: config.localPort,
        hostname: current.hostname ?? null,
        publicUrl: current.publicUrl ?? null,
        autoStart: config.autoStart,
        tokenEnv: config.tokenEnv,
        hasToken: readTunnelToken(current.tokenFile) !== undefined,
      },
      listener: origin ?? null,
      publicUrl: publicBase() ?? null,
      loginUrl: loginUrl() ?? null,
      tunnel: supervisor.snapshot(),
      notes: notes.slice(),
      limits: { remoteMaxBytes: config.remoteMaxBytes, sessionCookieMinutes: sessionMinutes() },
      setup: {
        provisioned: state !== undefined,
        state: state === undefined ? null : {
          accountId: state.accountId,
          instance: state.instance ?? null,
          hostname: state.hostname,
          publicUrl: state.publicUrl,
          zeroTrust: state.zeroTrust === true,
          loginMethod: state.loginMethod ?? null,
          accessSession: state.accessSession ?? null,
          sessionMinutes: state.sessionMinutes ?? null,
          email: state.email ?? null,
          tunnelName: state.tunnelName,
          workerName: state.workerName,
          provisionedAt: state.provisionedAt,
        },
        provisioning: provisioning ?? null,
        defaults: { suggestedInstance: instanceSlug(hostname()) },
      },
    }
  }

  const json = (value, init = {}) => Response.json(value, {
    ...init,
    headers: { 'cache-control': 'no-store', ...(init.headers ?? {}) },
  })

  ctx.effect(() => {
    if (config.autoStart && supervisor.state !== 'error') supervisor.start()
    return () => {
      void supervisor.stop()
    }
  })

  ctx.effect(() => {
    let disposed = false
    let instance
    const pending = (async () => {
      const origin = new URL(ctx.webServer.getOrigin())
      const created = await startOriginProxy({
        listenPort: config.localPort,
        targetHost: origin.hostname,
        targetPort: Number(origin.port),
        onLog: note,
        // Remote transfer cap: the edge rejects an oversize request body anyway,
        // so answer it here with an explanation instead of a bare Cloudflare 413.
        maxUploadBytes: config.remoteMaxBytes,
        // 0 leaves DSH's own cookie lifetime; a positive value bounds the browser copy.
        sessionCookieSeconds: () => sessionMinutes() * 60,
        // Mark tunnel traffic so the login entry can tell it from loopback.
        extraHeaders: { [TUNNEL_MARKER]: '1' },
        // A browser that arrives without a usable session gets one transparent
        // re-login instead of the listener's "reopen the printed URL" page.
        redirectIndexUnauthorized: (url) => {
          if (!runtime().zeroTrust) return undefined
          if (!isIndexPath(url)) return undefined
          if (alreadyReentered(url)) return undefined
          return LOGIN_PATH
        },
      })
      if (disposed) {
        await created.close()
        return
      }
      instance = created
    })()
    pending.catch((error) => {
      supervisor.noteError(`cannot bind the loopback proxy on port ${config.localPort}: ${error.message}`)
      note(`proxy bind failed: ${error.message}`)
    })
    return () => {
      disposed = true
      void pending.then(() => instance?.close()).catch(() => {})
    }
  })

  ctx.effect(() => ctx.connection.fetch.register({
    path: STATUS_PATH,
    methods: ['GET'],
    requestBody: 'buffered',
    fetch: () => Promise.resolve(json(status())),
  }))

  ctx.effect(() => ctx.connection.fetch.register({
    path: CONTROL_PATH,
    methods: ['POST'],
    requestBody: 'buffered',
    fetch: async (request) => {
      let body
      try {
        body = await request.json()
      } catch {
        return json({ error: 'invalid JSON body' }, { status: 400 })
      }
      const action = typeof body?.action === 'string' ? body.action : ''
      if (action === 'start') supervisor.start()
      else if (action === 'stop') await supervisor.stop()
      else if (action === 'restart') await supervisor.restart()
      else return json({ error: `unknown action ${JSON.stringify(action)}` }, { status: 400 })
      return json(status())
    },
  }))

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: DOWNLOAD_PATH,
    handler: async (req, res) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.writeHead(405, { allow: 'GET, HEAD', 'cache-control': 'no-store' })
        res.end()
        return
      }
      const admission = ctx.connection.admit({ headers: req.headers })
      if ('rejection' in admission) {
        res.writeHead(admission.rejection, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' })
        res.end('dsh web authentication required\n')
        return
      }
      const fs = ctx.get('fs')
      if (fs === undefined) {
        res.writeHead(503, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' })
        res.end('filesystem provider unavailable\n')
        return
      }
      const url = new URL(req.url ?? '/', 'http://dsh.invalid')
      const target = url.searchParams.get('path')
      const name = url.searchParams.get('name') ?? ''
      if (target === null || target === '' || !isAbsoluteHostPath(target) || target.includes('\0')) {
        res.writeHead(400, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' })
        res.end('absolute path required\n')
        return
      }
      try {
        const resolved = await fs.resolve(target, {})
        const info = await fs.stat(resolved)
        if (info === undefined) {
          res.writeHead(404, { 'cache-control': 'no-store' })
          res.end()
          return
        }
        if (info.type !== 'file') {
          res.writeHead(403, { 'cache-control': 'no-store' })
          res.end()
          return
        }
        if (info.size !== undefined && info.size > remoteCap()) {
          res.writeHead(413, { 'cache-control': 'no-store' })
          res.end()
          return
        }
        const bytes = await fs.readBytes(resolved, undefined, remoteCap())
        const filename = name === '' ? target.split('/').pop() ?? 'download' : name
        const { fallback, encoded } = dispositionName(filename)
        res.writeHead(200, {
          'content-type': downloadType(filename, target),
          'content-length': String(bytes.byteLength),
          'content-disposition': `attachment; filename="${fallback}"; filename*=UTF-8''${encoded}`,
          'cache-control': 'no-store',
          'x-content-type-options': 'nosniff',
        })
        res.end(req.method === 'HEAD'
          ? undefined
          : Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength))
      } catch (error) {
        res.writeHead(404, { 'cache-control': 'no-store' })
        res.end(String(error?.message ?? 'unavailable'))
      }
    },
  }))

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: LOGIN_PATH,
    handler: (req, res) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.writeHead(405, { allow: 'GET, HEAD', 'cache-control': 'no-store' })
        res.end()
        return
      }
      const tunneled = req.headers[TUNNEL_MARKER] !== undefined
      const current = runtime()
      // Without an Access gate an internet caller must never receive a session.
      if (tunneled && !current.zeroTrust) {
        res.writeHead(404, { 'cache-control': 'no-store' })
        res.end()
        return
      }
      // On a protected host the edge injects the assertion on every request; its
      // absence means the Access application was removed or bypassed.
      if (tunneled && req.headers['cf-access-jwt-assertion'] === undefined) {
        res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' })
        res.end('cloudflare access assertion missing\n')
        return
      }
      let token
      try {
        token = new URL(ctx.connection.authenticatedUrl('https://dsh.invalid/')).searchParams.get('token')
      } catch (error) {
        note(`login token unavailable: ${error.message}`)
        token = null
      }
      if (token === null || token === '') {
        res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' })
        res.end('login token unavailable\n')
        return
      }
      // Relative target: the browser keeps whatever hostname it used, so this
      // works on the tunnel and on loopback alike.
      res.writeHead(303, {
        location: `/?token=${encodeURIComponent(token)}&_relogin=1`,
        'cache-control': 'no-store',
        'referrer-policy': 'no-referrer',
      })
      res.end()
    },
  }))

  ctx.effect(() => ctx.connection.fetch.register({
    path: TEARDOWN_PATH,
    methods: ['POST'],
    requestBody: 'buffered',
    fetch: async (request) => {
      let body
      try {
        body = await request.json()
      } catch {
        return json({ error: 'invalid JSON body' }, { status: 400 })
      }
      if (state === undefined) return json({ error: 'nothing is provisioned' }, { status: 400 })
      const token = typeof body?.token === 'string' ? body.token.trim() : ''
      if (token === '') return json({ error: 'missing API token' }, { status: 400 })
      provisioning = { running: true, steps: [], error: null, finishedAt: null }
      const run = async () => {
        try {
          // A tunnel cannot be deleted while its connector is attached.
          await supervisor.stop()
          const steps = await teardown({
            token,
            state,
            onStep: (next) => { provisioning = { ...provisioning, steps: next.map((step) => ({ ...step })) } },
          })
          void steps
          await supervisor.stop()
          rmSync(STATE_PATH, { force: true })
          rmSync(PROVISIONED_TOKEN_PATH, { force: true })
          state = undefined
          provisioning = { ...provisioning, running: false, finishedAt: new Date().toISOString() }
          note('remote access removed')
        } catch (error) {
          provisioning = {
            ...provisioning,
            running: false,
            error: error instanceof Error ? error.message : String(error),
            finishedAt: new Date().toISOString(),
          }
        }
      }
      void run()
      return json({ started: true }, { status: 202 })
    },
  }))

  ctx.effect(() => ctx.connection.fetch.register({
    path: SETUP_PATH,
    methods: ['POST'],
    requestBody: 'buffered',
    fetch: async (request) => {
      let body
      try {
        body = await request.json()
      } catch {
        return json({ error: 'invalid JSON body' }, { status: 400 })
      }
      if (provisioning?.running === true) return json({ error: 'setup already running' }, { status: 409 })

      const token = typeof body?.token === 'string' ? body.token.trim() : ''
      if (token === '') return json({ error: 'missing API token' }, { status: 400 })
      const zeroTrust = body?.zeroTrust === true
      const loginMethod = body?.loginMethod === 'email' || body?.loginMethod === 'both'
        ? body.loginMethod
        : 'passkey'
      const requestedMinutes = Number(body?.sessionMinutes)
      const minutes = Number.isInteger(requestedMinutes) && requestedMinutes >= 0
        ? requestedMinutes
        : sessionMinutes()
      if (zeroTrust && minutes !== 0 && minutes < 30) {
        return json({ error: 'Access sessions are at least 30 minutes' }, { status: 400 })
      }
      const email = typeof body?.email === 'string' ? body.email.trim() : ''
      if (zeroTrust && (email === '' || !email.includes('@'))) {
        return json({ error: 'enabling Zero Trust needs an owner email' }, { status: 400 })
      }
      const accountId = typeof body?.accountId === 'string' && body.accountId.trim() !== ''
        ? body.accountId.trim()
        : undefined
      const instance = instanceSlug(
        typeof body?.instance === 'string' && body.instance.trim() !== '' ? body.instance.trim() : hostname(),
      )

      provisioning = { running: true, steps: [], error: null, finishedAt: null }
      const run = async () => {
        try {
          const next = await provision({
            token,
            accountId,
            email: zeroTrust ? email : undefined,
            zeroTrust,
            loginMethod,
            accessSession: durationFromMinutes(minutes),
            instance,
            localPort: config.localPort,
            workerScript: WORKER_SCRIPT,
            onStep: (steps) => {
              provisioning = { ...provisioning, steps: steps.map((step) => ({ ...step })) }
            },
          })
          writeTunnelToken(next.tunnelToken)
          const { tunnelToken, ...persisted } = next
          void tunnelToken
          persisted.sessionMinutes = minutes
          writeState(persisted)
          state = persisted
          note(`provisioned ${persisted.publicUrl}`)
          // Reconnect on the provisioned tunnel with the new token.
          await supervisor.stop()
          supervisor = mountSupervisor()
          supervisor.start()
          provisioning = { ...provisioning, running: false, finishedAt: new Date().toISOString() }
        } catch (error) {
          provisioning = {
            ...provisioning,
            running: false,
            error: error instanceof Error ? error.message : String(error),
            finishedAt: new Date().toISOString(),
          }
        }
      }
      void run()
      return json({ started: true }, { status: 202 })
    },
  }))
}
