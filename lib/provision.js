/**
 * One-shot Cloudflare provisioning for the setup panel.
 *
 * Creates (or reuses) the named tunnel, its VPC Service, the Worker that fronts
 * the GUI, and — when the user opts in — the Access application with passkeys.
 * Every step reports its own status so the panel can show progress; a failure
 * stops the run at that step and keeps the message.
 */

import { createCloudflare } from './cloudflare.js'

/**
 * Sanitize an instance label so every generated resource name stays DNS-safe.
 * Two DSH hosts in one Cloudflare account must not share these names.
 * @param {string} value raw label, usually the machine hostname.
 */
export function instanceSlug(value) {
  const slug = String(value ?? '').toLowerCase().replace(/[^a-z0-9]+/gu, '-').replace(/^-+|-+$/gu, '').slice(0, 24)
  return slug === '' ? 'dsh' : slug
}

/**
 * Cloudflare resource names for one instance.
 * @param {string} instance sanitized instance label.
 */
export function resourceNames(instance) {
  return {
    worker: `dsh-gateway-${instance}`,
    tunnel: `dsh-vpc-${instance}`,
    service: `dsh-origin-${instance}`,
  }
}

/**
 * Provision the Cloudflare side of the deployment.
 * @param {object} options setup input and step observer.
 * @param {string} options.token Cloudflare API token, used only during this run.
 * @param {string | undefined} options.accountId optional account override.
 * @param {string | undefined} options.email owner email for the Access policy.
 * @param {boolean} options.zeroTrust create the Access application.
 * @param {'passkey' | 'email' | 'both'} [options.loginMethod] Access login method.
 * @param {number} options.localPort port the tunnel forwards to.
 * @param {string} options.workerScript Worker module source.
 * @param {(steps: object[]) => void} options.onStep live progress observer.
 * @returns {Promise<object>} the persisted state record.
 */
export async function provision(options) {
  const { token, accountId: requestedAccount, email, zeroTrust, localPort, workerScript, onStep } = options
  const instance = instanceSlug(options.instance)
  const names = resourceNames(instance)
  const script = String(workerScript).replaceAll('__DSH_PORT__', String(localPort))
  const accessSession = typeof options.accessSession === 'string' && options.accessSession !== ''
    ? options.accessSession
    : '24h'
  const loginMethod = options.loginMethod === 'email' || options.loginMethod === 'both'
    ? options.loginMethod
    : 'passkey'
  const steps = []
  const report = () => onStep?.(steps)

  const run = async (id, label, task) => {
    const step = { id, label, status: 'running', detail: '' }
    steps.push(step)
    report()
    try {
      const detail = await task()
      step.status = 'ok'
      if (typeof detail === 'string') step.detail = detail
      report()
      return detail
    } catch (error) {
      step.status = 'fail'
      step.detail = error instanceof Error ? error.message : String(error)
      report()
      throw error
    }
  }

  const cf = createCloudflare(token)

  await run('token', '验证 API token', async () => {
    const status = await cf.verify()
    return `token ${status}`
  })

  const accountId = await run('account', '确定账号', async () => {
    if (typeof requestedAccount === 'string' && requestedAccount !== '') return requestedAccount
    const accounts = await cf.accounts()
    if (!Array.isArray(accounts) || accounts.length === 0) throw new Error('这个 token 看不到任何账号')
    if (accounts.length > 1) throw new Error(`token 可访问 ${accounts.length} 个账号，请填写 Account ID`)
    return accounts[0].id
  })

  const subdomain = await run('subdomain', '读取 workers.dev 子域名', async () => {
    const value = await cf.workersSubdomain(accountId)
    if (typeof value !== 'string' || value === '') {
      throw new Error('该账号还没注册 workers.dev 子域名：先到 Workers & Pages 首页注册一次再重试')
    }
    return value
  })

  const tunnel = await run('tunnel', '创建/复用命名隧道', async () => {
    const existing = await cf.findTunnel(accountId, names.tunnel)
    if (existing !== undefined) return existing
    return cf.createTunnel(accountId, names.tunnel)
  })

  let tunnelToken
  await run('tunnel-token', '获取隧道 token', async () => {
    const value = await cf.tunnelToken(accountId, tunnel.id)
    if (typeof value !== 'string' || value === '') throw new Error('Cloudflare 没有返回隧道 token')
    tunnelToken = value
    // Never echo the token itself: this detail travels to the page and the logs.
    return `已获取（${value.length} 字符）`
  })

  const service = await run('service', '创建/复用 VPC Service', async () => {
    const existing = (await cf.services(accountId)).find((item) => item.name === names.service)
    if (existing !== undefined) return existing
    return cf.createService(accountId, {
      name: names.service,
      port: localPort,
      tunnelId: tunnel.id,
      hostname: 'localhost',
    })
  })

  const serviceId = service.service_id ?? service.id

  await run('worker', '部署 Worker', async () => {
    if (typeof serviceId !== 'string' || serviceId === '') throw new Error('VPC Service 没有返回 id')
    await cf.uploadWorker(accountId, names.worker, script, serviceId)
    await cf.enableSubdomain(accountId, names.worker)
    return `${names.worker}.${subdomain}.workers.dev`
  })

  const hostname = `${names.worker}.${subdomain}.workers.dev`
  let accessAppId

  if (zeroTrust) {
    if (typeof email !== 'string' || !email.includes('@')) throw new Error('启用 Zero Trust 需要填写放行邮箱')

    const idpIds = []
    if (loginMethod !== 'email') {
      const idp = await run('idp-passkey', '启用 Passkeys 登录方式', async () => {
        const providers = await cf.identityProviders(accountId)
        const existing = (providers ?? []).find((provider) => provider.type === 'passkeys')
        if (existing === undefined) return cf.createPasskeyProvider(accountId)
        // The browser prompt belongs on the IdP: auto-redirecting the login page
        // itself bounces between Access and the app when the prompt is dismissed.
        await cf.updatePasskeyProvider(accountId, existing.id).catch(() => existing)
        return existing
      })
      idpIds.push(idp.id)
    }
    if (loginMethod !== 'passkey') {
      const idp = await run('idp-email', '启用邮箱验证码登录', async () => {
        const providers = await cf.identityProviders(accountId)
        const existing = (providers ?? []).find(
          (provider) => provider.type === 'cloudflare' || provider.type === 'onetimepin',
        )
        return existing ?? cf.createEmailOtpProvider(accountId)
      })
      idpIds.push(idp.id)
    }

    accessAppId = await run('access', '创建/更新 Access 应用', async () => {
      const apps = await cf.accessApps(accountId)
      const existing = (apps ?? []).find((app) => app.domain === hostname)
      const app = existing === undefined
        ? await cf.createAccessApp(accountId, {
            domain: hostname,
            email,
            idpIds,
            autoRedirect: false,
            sessionDuration: accessSession,
          })
        : await cf.updateAccessApp(accountId, existing.id, {
            name: existing.name ?? 'DSH',
            domain: hostname,
            type: 'self_hosted',
            session_duration: accessSession,
            allowed_idps: idpIds,
            auto_redirect_to_identity: false,
            app_launcher_visible: false,
          })
      // Keep the allow rule in sync when the owner email changes.
      const policies = await cf.policies(accountId, app.id)
      const allow = (policies ?? []).find((policy) => policy.decision === 'allow')
      if (allow !== undefined) {
        await cf.updatePolicy(accountId, app.id, allow.id, {
          name: allow.name ?? 'Owner only',
          decision: 'allow',
          include: [{ email: { email } }],
        })
      }
      return app.id
    })
  } else {
    await run('access-off', '关闭 Access 保护', async () => {
      const apps = await cf.accessApps(accountId)
      const existing = (apps ?? []).find((app) => app.domain === hostname)
      if (existing === undefined) return '未启用，无需处理'
      await cf.deleteAccessApp(accountId, existing.id)
      return '已删除原有 Access 应用'
    })
  }

  return {
    version: 1,
    accountId,
    instance,
    workersSubdomain: subdomain,
    workerName: names.worker,
    tunnelId: tunnel.id,
    tunnelName: names.tunnel,
    serviceId,
    hostname,
    publicUrl: `https://${hostname}/`,
    zeroTrust,
    accessSession: zeroTrust ? accessSession : null,
    loginMethod: zeroTrust ? loginMethod : null,
    email: zeroTrust ? email : null,
    accessAppId: accessAppId ?? null,
    provisionedAt: new Date().toISOString(),
    tunnelToken,
  }
}

/**
 * Remove the Cloudflare resources one provisioned state owns. Missing resources
 * count as success, so a partially deleted deployment still cleans up.
 * @param {object} options teardown input and step observer.
 * @param {string} options.token Cloudflare API token, used only during this run.
 * @param {object} options.state the persisted state written by {@link provision}.
 * @param {(steps: object[]) => void} [options.onStep] live progress observer.
 * @returns {Promise<object[]>} the steps that ran.
 */
export async function teardown(options) {
  const { token, state, onStep } = options
  const steps = []
  const report = () => onStep?.(steps)
  const cf = createCloudflare(token)

  const run = async (id, label, task) => {
    const step = { id, label, status: 'running', detail: '' }
    steps.push(step)
    report()
    try {
      const detail = await task()
      step.status = 'ok'
      if (typeof detail === 'string') step.detail = detail
      report()
    } catch (error) {
      if (error?.status === 404) {
        step.status = 'ok'
        step.detail = 'already gone'
        report()
        return
      }
      step.status = 'fail'
      step.detail = error instanceof Error ? error.message : String(error)
      report()
      throw error
    }
  }

  if (typeof state.workerName === 'string' && state.workerName !== '') {
    await run('worker', '删除 Worker', () => cf.deleteWorker(state.accountId, state.workerName))
  }
  if (typeof state.serviceId === 'string' && state.serviceId !== '') {
    await run('service', '删除 VPC Service', () => cf.deleteService(state.accountId, state.serviceId))
  }
  if (typeof state.tunnelId === 'string' && state.tunnelId !== '') {
    await run('tunnel', '删除隧道', async () => {
      // Cloudflare keeps a tunnel for a few seconds after its last connector
      // disconnects; retry that specific refusal instead of failing the run.
      for (let attempt = 1; attempt <= 4; attempt += 1) {
        try {
          await cf.deleteTunnel(state.accountId, state.tunnelId)
          return
        } catch (error) {
          const busy = error instanceof Error && /active connections/iu.test(error.message)
          if (!busy || attempt === 4) throw error
          await new Promise((resolve) => setTimeout(resolve, 5000))
        }
      }
    })
  }
  if (typeof state.accessAppId === 'string' && state.accessAppId !== '') {
    await run('access', '删除 Access 应用', () => cf.deleteAccessApp(state.accountId, state.accessAppId))
  }
  return steps
}
