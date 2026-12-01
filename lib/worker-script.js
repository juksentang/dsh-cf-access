/**
 * Source of the Worker that fronts the GUI on `<worker>.<account>.workers.dev`.
 *
 * It is uploaded through the Workers API during setup, so it must stay a
 * self-contained ES module string: no imports, no build step, and the binding
 * name `VPC` must match what the upload declares, and `__DSH_PORT__` is
 * replaced with the plugin's proxy port before upload.
 */
export const WORKER_SCRIPT = `/**
 * dsh-gateway: forward every request to the DSH origin through a Workers VPC
 * Service backed by a named Cloudflare Tunnel on the DSH host. The local
 * host-rewriting proxy (127.0.0.1:3090) keeps DSH on its loopback origin.
 */

// Routing ignores this host: the VPC Service's configured host and port win.
const ORIGIN = 'http://localhost:__DSH_PORT__'

// Headers the edge owns; forwarding them confuses the origin or double-counts.
const EDGE_HEADERS = [
  'accept-encoding',
  'cf-connecting-ip',
  'cf-connecting-ipv6',
  'cf-ipcountry',
  'cf-ray',
  'cf-visitor',
  'cdn-loop',
]

export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    const target = new URL(ORIGIN)
    target.pathname = url.pathname
    target.search = url.search

    const headers = new Headers(request.headers)
    for (const name of EDGE_HEADERS) headers.delete(name)

    const bodyless = request.method === 'GET' || request.method === 'HEAD'
    const upstream = new Request(target, {
      method: request.method,
      headers,
      // DSH answers the launch-token exchange with 303 + Set-Cookie; following
      // that redirect here would consume it and the browser would stay logged out.
      redirect: 'manual',
      ...(bodyless ? {} : { body: request.body }),
    })

    // Verbatim: 101 upgrades, 303s, streams and 401s keep their framing.
    return env.VPC.fetch(upstream)
  },
}
`
