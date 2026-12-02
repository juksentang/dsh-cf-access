/**
 * Minimal Cloudflare API v4 client for the setup flow.
 *
 * The token is used only while provisioning and is never persisted: the plugin
 * keeps the tunnel token it receives, not the API credential.
 */

const API = 'https://api.cloudflare.com/client/v4'

export class CloudflareError extends Error {
  /**
   * @param {string} message readable failure.
   * @param {{ status?: number, codes?: number[] }} [meta] HTTP status and API codes.
   */
  constructor(message, meta = {}) {
    super(message)
    this.name = 'CloudflareError'
    this.status = meta.status
    this.codes = meta.codes ?? []
  }
}

/**
 * Wrap the API so every call either returns `result` or throws a readable error.
 * @param {string} token bearer token with the scopes the setup flow needs.
 */
export function createCloudflare(token) {
  const call = async (path, init = {}) => {
    const headers = { authorization: `Bearer ${token}` }
    if (!(init.body instanceof FormData)) headers['content-type'] = 'application/json'
    const response = await fetch(`${API}${path}`, { ...init, headers: { ...headers, ...(init.headers ?? {}) } })
    let body = {}
    try {
      body = await response.json()
    } catch {
      body = {}
    }
    if (body.success !== true) {
      const errors = body.errors ?? []
      const message = errors.map((error) => error.message).filter(Boolean).join('; ')
      throw new CloudflareError(message || `Cloudflare API returned ${response.status}`, {
        status: response.status,
        codes: errors.map((error) => error.code),
      })
    }
    return body.result
  }

  return {
    call,

    async verify() {
      const result = await call('/user/tokens/verify')
      return result?.status ?? 'active'
    },

    async accounts() {
      return call('/accounts')
    },

    async workersSubdomain(accountId) {
      const result = await call(`/accounts/${accountId}/workers/subdomain`)
      return result?.subdomain
    },

    async findTunnel(accountId, name) {
      const tunnels = await call(`/accounts/${accountId}/cfd_tunnel?is_deleted=false`)
      return (tunnels ?? []).find((tunnel) => tunnel.name === name)
    },

    async createTunnel(accountId, name) {
      return call(`/accounts/${accountId}/cfd_tunnel`, {
        method: 'POST',
        body: JSON.stringify({ name, config_src: 'cloudflare' }),
      })
    },

    async tunnelToken(accountId, tunnelId) {
      return call(`/accounts/${accountId}/cfd_tunnel/${tunnelId}/token`)
    },

    async services(accountId) {
      const result = await call(`/accounts/${accountId}/connectivity/directory/services`)
      return result ?? []
    },

    async createService(accountId, { name, port, tunnelId, hostname }) {
      return call(`/accounts/${accountId}/connectivity/directory/services`, {
        method: 'POST',
        body: JSON.stringify({
          type: 'http',
          name,
          http_port: port,
          host: { hostname, resolver_network: { tunnel_id: tunnelId } },
        }),
      })
    },

    async uploadWorker(accountId, workerName, script, serviceId) {
      const form = new FormData()
      form.append('metadata', new Blob([JSON.stringify({
        main_module: 'worker.mjs',
        compatibility_date: '2026-12-01',
        bindings: [{ type: 'vpc_service', name: 'VPC', service_id: serviceId }],
      })], { type: 'application/json' }), 'metadata.json')
      form.append('worker.mjs', new Blob([script], { type: 'application/javascript+module' }), 'worker.mjs')
      return call(`/accounts/${accountId}/workers/scripts/${workerName}`, { method: 'PUT', body: form })
    },

    async identityProviders(accountId) {
      return call(`/accounts/${accountId}/access/identity_providers`)
    },

    async createPasskeyProvider(accountId) {
      return call(`/accounts/${accountId}/access/identity_providers`, {
        method: 'POST',
        body: JSON.stringify({
          name: 'Passkeys',
          type: 'passkeys',
          config: { login_page_auto_prompt: true },
        }),
      })
    },

    async updatePasskeyProvider(accountId, idpId) {
      return call(`/accounts/${accountId}/access/identity_providers/${idpId}`, {
        method: 'PUT',
        body: JSON.stringify({
          name: 'Passkeys',
          type: 'passkeys',
          config: { login_page_auto_prompt: true },
        }),
      })
    },

    async accessApps(accountId) {
      return call(`/accounts/${accountId}/access/apps`)
    },

    async createAccessApp(accountId, { domain, email, idpIds, autoRedirect, sessionDuration }) {
      return call(`/accounts/${accountId}/access/apps`, {
        method: 'POST',
        body: JSON.stringify({
          name: 'DSH',
          domain,
          type: 'self_hosted',
          session_duration: sessionDuration ?? '24h',
          allowed_idps: idpIds,
          auto_redirect_to_identity: autoRedirect === true,
          app_launcher_visible: false,
          policies: [{
            name: 'Owner only',
            decision: 'allow',
            include: [{ email: { email } }],
          }],
        }),
      })
    },

    async updateAccessApp(accountId, appId, body) {
      return call(`/accounts/${accountId}/access/apps/${appId}`, {
        method: 'PUT',
        body: JSON.stringify(body),
      })
    },

    async policies(accountId, appId) {
      return call(`/accounts/${accountId}/access/apps/${appId}/policies`)
    },

    async updatePolicy(accountId, appId, policyId, body) {
      return call(`/accounts/${accountId}/access/apps/${appId}/policies/${policyId}`, {
        method: 'PUT',
        body: JSON.stringify(body),
      })
    },

    async createEmailOtpProvider(accountId) {
      return call(`/accounts/${accountId}/access/identity_providers`, {
        method: 'POST',
        body: JSON.stringify({ name: 'Email one-time PIN', type: 'onetimepin', config: {} }),
      })
    },

    async enableSubdomain(accountId, name) {
      // A script uploaded through the API has no workers.dev route until this is set.
      return call(`/accounts/${accountId}/workers/scripts/${encodeURIComponent(name)}/subdomain`, {
        method: 'POST',
        body: JSON.stringify({ enabled: true, previews_enabled: false }),
      })
    },

    async deleteWorker(accountId, name) {
      return call(`/accounts/${accountId}/workers/scripts/${encodeURIComponent(name)}`, { method: 'DELETE' })
    },

    async deleteService(accountId, serviceId) {
      return call(`/accounts/${accountId}/connectivity/directory/services/${serviceId}`, { method: 'DELETE' })
    },

    async deleteTunnel(accountId, tunnelId) {
      return call(`/accounts/${accountId}/cfd_tunnel/${tunnelId}`, { method: 'DELETE' })
    },

    async deleteAccessApp(accountId, appId) {
      return call(`/accounts/${accountId}/access/apps/${appId}`, { method: 'DELETE' })
    },
  }
}
