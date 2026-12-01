/**
 * Loopback origin proxy in front of the DSH Web listener.
 *
 * The tunnel connector delivers every public request to this proxy. It rewrites
 * the two authorities the browser-trust fence compares — `Host` and `Origin` —
 * to the listener's own loopback origin, so DSH keeps serving exactly one
 * authority and needs no `trustedHosts` entry. Everything else is forwarded
 * verbatim, including request and response bodies, streaming responses, and
 * WebSocket upgrades.
 *
 * It can also turn the listener's unauthenticated index answer into a redirect
 * to the plugin's own login entry, so a stale session or an Access round-trip
 * never shows the "reopen the printed URL" page.
 */

import http from 'node:http'
import net from 'node:net'

/**
 * Start the rewriting proxy.
 * @param {object} options
 * @param {number} options.listenPort loopback port the tunnel connects to.
 * @param {string} options.targetHost DSH listener host.
 * @param {number} options.targetPort DSH listener port.
 * @param {Record<string, string>} [options.extraHeaders headers added to every forwarded request].
 * @param {number | (() => number)} [options.sessionCookieSeconds] rewrite DSH's
 *   session cookie lifetime on responses (0 or absent leaves the listener's value
 *   untouched); a function is read per response, so a live change applies at once.
 * @param {number} [options.maxUploadBytes] largest request body this proxy forwards;
 *   a larger body is refused with 413 before it reaches the listener.
 * @param {(url: string) => string | undefined} [options.redirectIndexUnauthorized]
 *   returns a location for an unauthorized index request, or undefined to pass
 *   the listener's own answer through.
 * @param {(line: string) => void} [options.onLog] receives one line per failure.
 * @returns {Promise<{ port: number, close: () => Promise<void> }>}
 */
export function startOriginProxy(options) {
  const { listenPort, targetHost, targetPort, onLog, extraHeaders, sessionCookieSeconds, maxUploadBytes, redirectIndexUnauthorized } = options
  const liveCookieSeconds = () => {
    const value = typeof sessionCookieSeconds === 'function' ? sessionCookieSeconds() : sessionCookieSeconds
    return Number.isInteger(value) && value > 0 ? value : undefined
  }
  const uploadLimit = Number.isInteger(maxUploadBytes) && maxUploadBytes > 0 ? maxUploadBytes : undefined
  const targetAuthority = `${targetHost}:${targetPort}`
  const targetOrigin = `http://${targetAuthority}`
  const log = typeof onLog === 'function' ? onLog : () => {}

  /** Copy a header bag, redirecting the authorities the trust fence compares. */
  const rewrite = (headers) => {
    const out = {}
    for (const [key, value] of Object.entries(headers)) {
      if (value === undefined) continue
      out[key] = value
    }
    out.host = targetAuthority
    if (out.origin !== undefined) out.origin = targetOrigin
    for (const [key, value] of Object.entries(extraHeaders ?? {})) out[key.toLowerCase()] = value
    return out
  }

  /**
   * Shorten or extend DSH's browser session cookie on its way to the client.
   * The signature and the payload expiry are unchanged: this bounds how long the
   * browser keeps the cookie, not how long the Host would accept it.
   * @param {Record<string, string | string[]>} headers upstream response headers.
   */
  const rewriteSessionCookie = (headers) => {
    const cookieSeconds = liveCookieSeconds()
    if (cookieSeconds === undefined) return headers
    const raw = headers['set-cookie']
    if (raw === undefined) return headers
    const list = Array.isArray(raw) ? raw : [raw]
    const expires = new Date(Date.now() + cookieSeconds * 1000).toUTCString()
    const next = list.map((cookie) => {
      if (!/^\s*dsh-auth-/u.test(cookie)) return cookie
      let updated = cookie
        .replace(/;\s*max-age=\d+/iu, `; Max-Age=${cookieSeconds}`)
        .replace(/;\s*expires=[^;]+/iu, `; Expires=${expires}`)
      if (!/;\s*max-age=/iu.test(updated)) updated += `; Max-Age=${cookieSeconds}`
      if (!/;\s*expires=/iu.test(updated)) updated += `; Expires=${expires}`
      return updated
    })
    return { ...headers, 'set-cookie': Array.isArray(raw) ? next : next[0] }
  }

  const agent = new http.Agent({ keepAlive: true, maxSockets: 64 })

  const tooLarge = (res, declared) => {
    const size = typeof declared === 'number' ? `${declared} bytes` : 'this body'
    log(`upload refused: ${size} exceeds ${uploadLimit}`)
    res.writeHead(413, {
      'content-type': 'text/plain; charset=utf-8',
      'cache-control': 'no-store',
      connection: 'close',
    })
    res.end(`The remote transfer limit is ${uploadLimit} bytes (${(uploadLimit / 1e6).toFixed(0)} MB). `
      + 'Files at or below that size transfer normally; local access is not limited.\n')
  }

  const server = http.createServer((req, res) => {
    const bodyless = req.method === 'GET' || req.method === 'HEAD'
    if (uploadLimit !== undefined && !bodyless) {
      const declared = Number(req.headers['content-length'])
      if (Number.isFinite(declared) && declared > uploadLimit) {
        req.resume()
        tooLarge(res, declared)
        return
      }
    }
    const upstream = http.request({
      host: targetHost,
      port: targetPort,
      method: req.method,
      path: req.url,
      headers: rewrite(req.headers),
      agent,
    }, (answer) => {
      // One transparent re-login instead of the listener's 401 page: the
      // browser navigated to the GUI without a session it could send.
      if (typeof redirectIndexUnauthorized === 'function' && answer.statusCode === 401) {
        const location = redirectIndexUnauthorized(req.url ?? '/')
        if (location !== undefined) {
          answer.resume()
          res.writeHead(302, {
            location,
            'cache-control': 'no-store',
            'referrer-policy': 'no-referrer',
          })
          res.end()
          return
        }
      }
      res.writeHead(answer.statusCode ?? 502, rewriteSessionCookie(answer.headers))
      answer.pipe(res)
      answer.on('error', () => res.destroy())
    })
    if (uploadLimit !== undefined && !bodyless) {
      const declared = Number(req.headers['content-length'])
      if (!Number.isFinite(declared)) {
        let forwarded = 0
        req.on('data', (chunk) => {
          forwarded += chunk.length
          if (forwarded > uploadLimit && !res.headersSent) {
            upstream.destroy()
            req.unpipe(upstream)
            tooLarge(res, forwarded)
          }
        })
      }
    }
    upstream.on('error', (error) => {
      log(`upstream error: ${error.message}`)
      if (!res.headersSent) res.writeHead(502, { 'content-type': 'text/plain; charset=utf-8' })
      res.end('DSH listener unavailable')
    })
    req.on('error', () => upstream.destroy())
    req.pipe(upstream)
  })

  server.on('upgrade', (req, socket, head) => {
    const headers = rewrite(req.headers)
    const lines = [`${req.method} ${req.url} HTTP/1.1`]
    for (const [key, value] of Object.entries(headers)) {
      if (Array.isArray(value)) for (const item of value) lines.push(`${key}: ${item}`)
      else lines.push(`${key}: ${value}`)
    }
    const raw = `${lines.join('\r\n')}\r\n\r\n`
    const upstream = net.connect(targetPort, targetHost, () => {
      upstream.write(raw)
      if (head !== undefined && head.length > 0) upstream.write(head)
      socket.pipe(upstream).pipe(socket)
    })
    upstream.on('error', () => socket.destroy())
    socket.on('error', () => upstream.destroy())
    socket.setNoDelay?.(true)
    upstream.setNoDelay?.(true)
  })

  server.on('clientError', (_error, socket) => {
    if (socket.writable) socket.end('HTTP/1.1 400 Bad Request\r\n\r\n')
  })

  // Long-lived streams (SSE) and uploads must not be cut by Node's timers.
  server.requestTimeout = 0
  server.headersTimeout = 60_000
  server.keepAliveTimeout = 65_000

  return new Promise((resolve, reject) => {
    const onError = (error) => reject(error)
    server.once('error', onError)
    server.listen(listenPort, '127.0.0.1', () => {
      server.off('error', onError)
      server.on('error', (error) => log(`proxy error: ${error.message}`))
      resolve({
        port: listenPort,
        close: () => new Promise((done) => {
          agent.destroy()
          if (typeof server.closeAllConnections === 'function') server.closeAllConnections()
          server.close(() => done())
        }),
      })
    })
  })
}
