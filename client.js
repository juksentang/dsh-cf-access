window.__ModuleLoader__.load({
  id: 'dsh-cf-access',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useCallback, useEffect, useMemo, useState } = React

    const NS = 'cf-access'
    const STATUS_URL = 'api/cf-access.status'
    const CONTROL_URL = 'api/cf-access.control'
    const SETUP_URL = 'api/cf-access.setup'

    // Panel strings are embedded: the package's locale/*.json files describe the
    // plugin in Plugin Manager, while a Client module has no filesystem access.
    const DICTS = {
      en: {
        'section.title': 'Remote access',
        'section.subtitle': 'Open this GUI on a phone or tablet through a Cloudflare Tunnel.',
        'state.stopped': 'Stopped',
        'state.starting': 'Connecting',
        'state.running': 'Connected',
        'state.error': 'Failed',
        'action.start': 'Start',
        'action.stop': 'Stop',
        'action.restart': 'Restart',
        'action.copy': 'Copy',
        'action.copied': 'Copied',
        'action.setup': 'Set up',
        'action.reconfigure': 'Reconfigure',
        'action.cancel': 'Cancel',
        'action.provision': 'Provision now',
        'field.publicUrl': 'Public address',
        'field.loginUrl': 'Phone login link',
        'field.log': 'Tunnel log',
        'field.remoteLimit': 'Remote transfer limit',
        'field.logEmpty': 'No output yet',
        'hint.remoteLimit': 'Through the public host, uploads and "Download to device" above {size} are refused; direct 127.0.0.1 access is unlimited.',
        'menu.downloadToDevice': 'Download to device',
        'action.download': 'Download',
        'hint.noUrl': 'Start the tunnel to see its public address.',
        'hint.login': 'Open this address on the phone or tablet, complete the passkey prompt, then add it to the home screen. An expired session re-authenticates by itself — no copied link to reopen.',
        'hint.access': 'Quick mode allocates a new host on every start. A named tunnel keeps a fixed host and can sit behind Cloudflare Access with a passkey as a second gate.',
        'error.status': 'Cannot read the Host status: {message}',
        'setup.title': 'Not set up yet',
        'setup.reconfigure': 'Reconfigure',
        'setup.intro': 'Paste a Cloudflare API token and this panel creates the tunnel, the Workers VPC service, the Worker hostname, and — if you want it — an Access application with passkeys. The token is used once and never stored.',
        'setup.console': 'Create an API token',
        'setup.scopes': 'Token permissions: Workers Scripts Edit, Cloudflare Tunnel Edit, Connectivity Directory Edit, Access Apps and Policies Edit. Optional extras: Access Identity Providers Edit, Account Settings Read.',
        'setup.token': 'API token',
        'setup.tokenHint': 'Only used for this setup run. Nothing is saved; paste it again to change the configuration.',
        'setup.instance': 'Instance name',
        'setup.instanceHint': 'Used in the Cloudflare resource names, so two machines in one account do not collide.',
        'setup.remove': 'Remove remote access',
        'setup.confirmRemove': 'Delete this instance\'s Worker, VPC service, tunnel, and Access application?',
        'setup.account': 'Account ID (optional)',
        'setup.accountHint': 'Needed only when the token can see more than one account.',
        'setup.email': 'Owner email',
        'setup.emailHint': 'The only address the Access policy allows.',
        'setup.zeroTrust': 'Protect with Cloudflare Access (passkeys)',
        'setup.zeroTrustHint': 'Adds a Cloudflare Access gate in front of this GUI. Turning it off deletes an existing Access application for the host.',
        'setup.loginMethod': 'Login method',
        'setup.session': 'Login lifetime',
        'setup.sessionHint': 'How long a browser stays signed in. Both the DSH session cookie and the Cloudflare Access session use this value.',
        'duration.30m': '30 minutes',
        'duration.1h': '1 hour',
        'duration.8h': '8 hours',
        'duration.1d': '1 day',
        'duration.7d': '7 days',
        'duration.30d': '30 days',
        'duration.default': 'DSH default',
        'setup.loginPasskey': 'Passkey (Face ID / Touch ID / hardware key) — recommended',
        'setup.loginEmail': 'Email one-time code',
        'setup.loginBoth': 'Both',
        'setup.loginHint': 'Recommended on Apple devices: enroll once, then Safari signs in with Face ID or Touch ID. Passkeys also work with hardware security keys (YubiKey and similar) and with Android biometrics. Email one-time codes need no enrollment — pick that only if you do not want a passkey.',
        'setup.progress': 'Setup progress',
        'setup.failed': 'Setup failed: {message}',
        'setup.done': 'Done. Reload the page to use the new address.',
        'setup.current': 'Configured as',
        'setup.zeroTrustOn': 'Access on',
        'setup.zeroTrustOff': 'Access off',
      },
      zh: {
        'section.title': '远程访问',
        'section.subtitle': '通过 Cloudflare Tunnel 在手机或 iPad 上打开这个界面。',
        'state.stopped': '已停止',
        'state.starting': '正在连接',
        'state.running': '已连接',
        'state.error': '出错',
        'action.start': '启动',
        'action.stop': '停止',
        'action.restart': '重启',
        'action.copy': '复制',
        'action.copied': '已复制',
        'action.setup': '去配置',
        'action.reconfigure': '重新配置',
        'action.cancel': '取消',
        'action.provision': '开始配置',
        'field.publicUrl': '公网地址',
        'field.loginUrl': '手机登录链接',
        'field.log': '运行日志',
        'field.remoteLimit': '远程传输上限',
        'field.logEmpty': '暂无输出',
        'hint.remoteLimit': '经公网访问时，超过 {size} 的上传和「下载到手机」会被拒绝；直接访问 127.0.0.1 不受限制。',
        'menu.downloadToDevice': '下载到手机',
        'action.download': '下载',
        'hint.noUrl': '启动隧道后会显示公网地址。',
        'hint.login': '在手机或 iPad 上直接打开这个地址，刷一次 Face ID 后加到主屏幕。会话过期会自动重新登录，不需要重新复制链接。',
        'hint.access': '快速模式每次启动都会换一个随机域名。命名隧道可固定域名，并可在前面加 Cloudflare Access（Passkey）作为第二道门。',
        'error.status': '无法读取 Host 状态：{message}',
        'setup.title': '还没配置',
        'setup.reconfigure': '重新配置',
        'setup.intro': '粘贴一个 Cloudflare API Token，这个面板会自己创建隧道、Workers VPC 服务、Worker 域名；需要的话再帮你建 Cloudflare Access（Passkey）应用。Token 只用这一次，不会保存。',
        'setup.console': '去创建 API Token',
        'setup.scopes': 'Token 权限：Workers Scripts Edit、Cloudflare Tunnel Edit、Connectivity Directory Edit、Access Apps and Policies Edit。可选补充：Access Identity Providers Edit、Account Settings Read。',
        'setup.token': 'API Token',
        'setup.tokenHint': '只用于本次配置，不落盘；修改配置时需要重新粘贴。',
        'setup.instance': '实例名',
        'setup.instanceHint': '用于 Cloudflare 资源命名；同一账号下多台机器不会互相覆盖。',
        'setup.remove': '删除远程访问',
        'setup.confirmRemove': '要删除这个实例的 Worker、VPC 服务、隧道和 Access 应用吗？',
        'setup.account': 'Account ID（可选）',
        'setup.accountHint': '只有当 token 能看到多个账号时才需要填。',
        'setup.email': '放行邮箱',
        'setup.emailHint': 'Access 策略只放行这个地址。',
        'setup.zeroTrust': '用 Cloudflare Access（Passkey）保护',
        'setup.zeroTrustHint': '在面板前面加一道 Cloudflare Access 的门。关掉会删除该主机名已有的 Access 应用。',
        'setup.loginMethod': '登录方式',
        'setup.session': '登录有效期',
        'setup.sessionHint': '浏览器保持登录的时长。DSH 的会话 Cookie 和 Cloudflare Access 的会话都用这个值。',
        'duration.30m': '30 分钟',
        'duration.1h': '1 小时',
        'duration.8h': '8 小时',
        'duration.1d': '1 天',
        'duration.7d': '7 天',
        'duration.30d': '30 天',
        'duration.default': '跟随 DSH',
        'setup.loginPasskey': '通行密钥（Face ID / Touch ID / 硬件密钥）— 推荐',
        'setup.loginEmail': '邮箱验证码',
        'setup.loginBoth': '两者都允许',
        'setup.loginHint': 'Apple 设备上推荐通行密钥：注册一次后，Safari 直接用 Face ID 或 Touch ID 登录。通行密钥也支持硬件安全密钥（YubiKey 等），插上触碰即可；安卓的指纹或屏幕锁同样可用。邮箱验证码不需要注册，适合不想用通行密钥的情况。',
        'setup.progress': '配置进度',
        'setup.failed': '配置失败：{message}',
        'setup.done': '完成。刷新页面即可使用新地址。',
        'setup.current': '当前配置',
        'setup.zeroTrustOn': '已开启 Access',
        'setup.zeroTrustOff': '未开 Access',
      },
    }

    /**
     * Subscribe to the Client locale so a panel already on screen follows a
     * language switch without remounting.
     * @param {any} ctx owning plugin context.
     * @returns {(key: string, vars?: Record<string, string>) => string} translator.
     */
    function useTranslator(ctx) {
      const locale = ctx.locale
      const revision = React.useSyncExternalStore(
        (notify) => locale.subscribe(notify),
        () => locale.getSnapshot().revision,
        () => 0,
      )
      void revision
      const t = useMemo(() => locale.bind(NS), [locale])
      return useCallback((key, vars) => {
        const text = t(key)
        if (vars === undefined) return text
        return text.replace(/\{(\w+)\}/gu, (match, name) => vars[name] ?? match)
      }, [t])
    }

    /** Decimal size text for a byte count (1000-based, like the limit itself). */
    function sizeText(bytes) {
      if (typeof bytes !== 'number' || bytes <= 0) return '—'
      if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(1)} GB`
      return `${(bytes / 1e6).toFixed(0)} MB`
    }

    /** Absolute URL of one Host route under whatever mount served the page. */
    const routeUrl = (path) => new URL(path, document.baseURI).toString()

    /** Read the Host status once. */
    async function readStatus() {
      const response = await fetch(routeUrl(STATUS_URL), {
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { accept: 'application/json' },
      })
      if (!response.ok) throw new Error(`status ${response.status}`)
      return response.json()
    }

    /** Poll the Host status while the page is mounted; faster while setup runs. */
    function useRemoteAccessStatus() {
      const [snapshot, setSnapshot] = useState({ phase: 'loading' })
      const load = useCallback(async () => {
        try {
          const data = await readStatus()
          setSnapshot({ phase: 'ready', data })
        } catch (error) {
          setSnapshot({ phase: 'failed', error: error instanceof Error ? error.message : String(error) })
        }
      }, [])
      const running = snapshot.data?.setup?.provisioning?.running === true
      useEffect(() => {
        let alive = true
        const tick = () => { if (alive) void load() }
        tick()
        const timer = setInterval(tick, running ? 1500 : 5000)
        const onVisible = () => { if (document.visibilityState === 'visible') tick() }
        document.addEventListener('visibilitychange', onVisible)
        return () => {
          alive = false
          clearInterval(timer)
          document.removeEventListener('visibilitychange', onVisible)
        }
      }, [load, running])
      const control = useCallback(async (action) => {
        try {
          const response = await fetch(routeUrl(CONTROL_URL), {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ action }),
          })
          if (!response.ok) throw new Error(`control ${response.status}`)
          const data = await response.json()
          setSnapshot({ phase: 'ready', data })
        } catch (error) {
          setSnapshot((current) => ({ ...current, error: error instanceof Error ? error.message : String(error) }))
        }
      }, [])
      const teardownAction = useCallback(async (input) => {
        try {
          const response = await fetch(routeUrl('api/cf-access.teardown'), {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(input),
          })
          if (!response.ok) {
            const body = await response.json().catch(() => ({}))
            throw new Error(body.error ?? `teardown ${response.status}`)
          }
          await load()
          return undefined
        } catch (error) {
          return error instanceof Error ? error.message : String(error)
        }
      }, [load])
      const setup = useCallback(async (input) => {
        try {
          const response = await fetch(routeUrl(SETUP_URL), {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(input),
          })
          if (!response.ok) {
            const body = await response.json().catch(() => ({}))
            throw new Error(body.error ?? `setup ${response.status}`)
          }
          await load()
          return undefined
        } catch (error) {
          return error instanceof Error ? error.message : String(error)
        }
      }, [load])
      return [snapshot, control, setup, teardownAction, load]
    }

    /** Copy text, falling back to a selection copy when the clipboard is denied. */
    async function copyText(text) {
      if (navigator.clipboard !== undefined && window.isSecureContext) {
        await navigator.clipboard.writeText(text)
        return
      }
      const area = document.createElement('textarea')
      area.value = text
      area.setAttribute('readonly', '')
      area.style.position = 'fixed'
      area.style.opacity = '0'
      document.body.append(area)
      area.select()
      document.execCommand('copy')
      area.remove()
    }

    function CopyButton({ value, label, copiedLabel }) {
      const [copied, setCopied] = useState(false)
      useEffect(() => {
        if (!copied) return undefined
        const timer = setTimeout(() => setCopied(false), 1600)
        return () => clearTimeout(timer)
      }, [copied])
      return h('button', {
        type: 'button',
        className: 'cfx-button',
        onClick: () => {
          void copyText(value).then(() => setCopied(true), () => setCopied(false))
        },
      }, copied ? copiedLabel : label)
    }

    function Field({ label, hint, value }) {
      return h('div', { className: 'cfx-field' },
        h('span', { className: 'cfx-field-label' }, label),
        h('code', { className: 'cfx-code' }, value),
        hint === undefined ? null : h('span', { className: 'cfx-hint' }, hint))
    }

    const STEP_ICON = { running: '…', ok: '✓', fail: '✕' }

    /** Login-lifetime choices, in minutes. */
    const SESSION_OPTIONS = [
      [30, 'duration.30m'],
      [60, 'duration.1h'],
      [480, 'duration.8h'],
      [1440, 'duration.1d'],
      [10080, 'duration.7d'],
      [43200, 'duration.30d'],
    ]

    /** Localized label for a lifetime in minutes. */
    function durationLabel(t, minutes) {
      const option = SESSION_OPTIONS.find(([value]) => value === minutes)
      return option === undefined ? `${minutes} min` : t(option[1])
    }

    function SetupForm({ t, title, zeroTrustDefault, loginDefault, sessionDefault, defaultAccountId, defaultEmail, defaultInstance, busy, error, steps, onSubmit, onRemove, onCancel, submitLabel }) {
      const [token, setToken] = useState('')
      const [accountId, setAccountId] = useState(defaultAccountId ?? '')
      const [instance, setInstance] = useState(defaultInstance ?? '')
      const [email, setEmail] = useState(defaultEmail ?? '')
      const [zeroTrust, setZeroTrust] = useState(zeroTrustDefault)
      const [loginMethod, setLoginMethod] = useState(loginDefault ?? 'passkey')
      const [session, setSession] = useState(String(sessionDefault ?? 43200))
      const disabled = busy === true || token.trim() === '' || (zeroTrust && !email.includes('@'))
      return h('div', { className: 'cfx-setup' },
        h('span', { className: 'cfx-field-label' }, title),
        h('p', { className: 'cfx-hint' }, t('setup.intro')),
        h('a', {
          className: 'cfx-link',
          href: 'https://dash.cloudflare.com/profile/api-tokens',
          target: '_blank',
          rel: 'noreferrer noopener',
        }, t('setup.console')),
        h('p', { className: 'cfx-hint cfx-small' }, t('setup.scopes')),

        h('label', { className: 'cfx-input-label' }, t('setup.token')),
        h('input', {
          className: 'cfx-input', type: 'password', autoComplete: 'off', spellCheck: false,
          value: token, onInput: (event) => setToken(event.currentTarget.value),
          placeholder: 'CF_API_TOKEN',
        }),
        h('span', { className: 'cfx-hint cfx-small' }, t('setup.tokenHint')),

        h('label', { className: 'cfx-input-label' }, t('setup.account')),
        h('input', {
          className: 'cfx-input', type: 'text', autoComplete: 'off', spellCheck: false,
          value: accountId, onInput: (event) => setAccountId(event.currentTarget.value),
          placeholder: 'optional',
        }),
        h('span', { className: 'cfx-hint cfx-small' }, t('setup.accountHint')),

        h('label', { className: 'cfx-input-label' }, t('setup.instance')),
        h('input', {
          className: 'cfx-input', type: 'text', autoComplete: 'off', spellCheck: false,
          value: instance, onInput: (event) => setInstance(event.currentTarget.value),
          placeholder: 'dsh',
        }),
        h('span', { className: 'cfx-hint cfx-small' }, t('setup.instanceHint')),

        h('label', { className: 'cfx-input-label' }, t('setup.session')),
        h('select', {
          className: 'cfx-input',
          value: session,
          onChange: (event) => setSession(event.currentTarget.value),
        }, SESSION_OPTIONS.map(([minutes, key]) => h('option', { value: String(minutes), key: String(minutes) }, t(key)))),
        h('span', { className: 'cfx-hint cfx-small' }, t('setup.sessionHint')),

        h('label', { className: 'cfx-check' },
          h('input', {
            type: 'checkbox', checked: zeroTrust,
            onChange: (event) => setZeroTrust(event.currentTarget.checked),
          }),
          h('span', null, t('setup.zeroTrust'))),
        h('span', { className: 'cfx-hint cfx-small' }, t('setup.zeroTrustHint')),

        zeroTrust ? h('div', { className: 'cfx-stack' },
          h('label', { className: 'cfx-input-label' }, t('setup.loginMethod')),
          h('select', {
            className: 'cfx-input',
            value: loginMethod,
            onChange: (event) => setLoginMethod(event.currentTarget.value),
          },
            h('option', { value: 'passkey' }, t('setup.loginPasskey')),
            h('option', { value: 'email' }, t('setup.loginEmail')),
            h('option', { value: 'both' }, t('setup.loginBoth'))),
          h('span', { className: 'cfx-hint cfx-small' }, t('setup.loginHint')),
        ) : null,

        zeroTrust ? h('div', { className: 'cfx-stack' },
          h('label', { className: 'cfx-input-label' }, t('setup.email')),
          h('input', {
            className: 'cfx-input', type: 'email', autoComplete: 'off', spellCheck: false,
            value: email, onInput: (event) => setEmail(event.currentTarget.value),
            placeholder: 'you@example.com',
          }),
          h('span', { className: 'cfx-hint cfx-small' }, t('setup.emailHint')),
        ) : null,

        h('div', { className: 'cfx-actions cfx-actions-left' },
          h('button', {
            type: 'button', className: 'cfx-button cfx-primary', disabled,
            onClick: () => { void onSubmit({ token: token.trim(), accountId: accountId.trim(), email: email.trim(), zeroTrust, loginMethod, instance: instance.trim(), sessionMinutes: Number(session) }) },
          }, busy ? t('state.starting') : submitLabel),
          onCancel === undefined ? null : h('button', {
            type: 'button', className: 'cfx-button', onClick: onCancel,
          }, t('action.cancel'))),

        error === undefined || error === null
          ? null
          : h('p', { className: 'cfx-error' }, t('setup.failed', { message: error })),

        steps === undefined || steps.length === 0 ? null : h('div', { className: 'cfx-steps' },
          h('span', { className: 'cfx-field-label' }, t('setup.progress')),
          steps.map((step) => h('div', { key: step.id, className: `cfx-step cfx-step-${step.status}` },
            h('span', { className: 'cfx-step-icon' }, STEP_ICON[step.status] ?? '•'),
            h('span', { className: 'cfx-step-label' }, step.label),
            step.detail === '' ? null : h('span', { className: 'cfx-step-detail' }, step.detail)))))
    }

    /**
     * Visible download control for the document preview header. DSH's own
     * download runs after an await, which iOS ignores; this button navigates to
     * the Host route that answers with Content-Disposition instead.
     */
    function DownloadButton(props) {
      const path = props.absolutePath
      if (typeof path !== 'string' || path === '') return null
      const name = path.split(/[\\/]/u).pop() ?? 'download'
      const t = props.t ?? ((key) => key)
      const label = t('action.download')
      return h('button', {
        type: 'button',
        className: 'cfx-icon-button',
        title: label,
        'aria-label': label,
        onClick: (event) => {
          event.preventDefault()
          event.stopPropagation()
          const url = new URL('__cf-access/download', document.baseURI)
          url.searchParams.set('path', path)
          url.searchParams.set('name', name)
          window.location.assign(url.href)
        },
      }, h('svg', {
        viewBox: '0 0 24 24', width: 16, height: 16, fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true,
      },
        h('path', { d: 'M12 4v10' }),
        h('path', { d: 'M8 10.5l4 3.5 4-3.5' }),
        h('path', { d: 'M5 19h14' })))
    }

    function makePage(ctx) {
      return function Page() {
        const t = useTranslator(ctx)
        const [snapshot, control, setup, teardown, reload] = useRemoteAccessStatus()
        const [formError, setFormError] = useState()
        const [editing, setEditing] = useState(false)

        const data = snapshot.data
        const tunnel = data?.tunnel
        const state = tunnel?.state ?? 'unknown'
        const stateLabel = t(`state.${['stopped', 'starting', 'running', 'error'].includes(state) ? state : 'stopped'}`)
        const busy = state === 'starting'
        const setupInfo = data?.setup
        const provisioning = setupInfo?.provisioning
        const running = provisioning?.running === true
        const provisioned = setupInfo?.provisioned === true

        useEffect(() => {
          if (provisioned && running !== true && provisioning?.error == null && provisioning?.finishedAt != null) {
            setEditing(false)
          }
        }, [provisioned, running, provisioning?.error, provisioning?.finishedAt])

        const submit = async (input) => {
          setFormError(undefined)
          const failure = await setup(input)
          if (failure !== undefined) setFormError(failure)
        }

        const removeRemote = async (input) => {
          setFormError(undefined)
          const failure = await teardown(input)
          if (failure !== undefined) setFormError(failure)
        }

        const showForm = editing || !provisioned

        return h('div', { className: 'cfx-page' },
          h('div', { className: 'cfx-head' },
            h('h2', { className: 'cfx-title' }, t('section.title')),
            h('p', { className: 'cfx-subtitle' }, t('section.subtitle'))),

          h('div', { className: 'cfx-status' },
            h('span', { className: `cfx-dot cfx-dot-${state}` }),
            h('span', { className: 'cfx-status-label' }, stateLabel),
            h('span', { className: 'cfx-status-meta' }, `${data?.configured?.mode ?? 'quick'} · ${tunnel?.pid ?? '—'}`),
            h('div', { className: 'cfx-actions' },
              h('button', {
                type: 'button', className: 'cfx-button', disabled: busy || state === 'running',
                onClick: () => { void control('start') },
              }, t('action.start')),
              h('button', {
                type: 'button', className: 'cfx-button', disabled: state === 'stopped',
                onClick: () => { void control('stop') },
              }, t('action.stop')),
              h('button', {
                type: 'button', className: 'cfx-button', disabled: busy,
                onClick: () => { void control('restart') },
              }, t('action.restart')))),

          snapshot.phase === 'failed'
            ? h('p', { className: 'cfx-error' }, t('error.status', { message: snapshot.error ?? '' }))
            : null,

          provisioned && !showForm
            ? h('div', { className: 'cfx-summary' },
                h('div', { className: 'cfx-summary-head' },
                  h('span', { className: 'cfx-field-label' }, t('setup.current')),
                  h('span', { className: 'cfx-badge' }, setupInfo.state.zeroTrust ? t('setup.zeroTrustOn') : t('setup.zeroTrustOff')),
                  setupInfo.state.zeroTrust === true
                    ? h('span', { className: 'cfx-badge' }, t({
                        passkey: 'setup.loginPasskey',
                        email: 'setup.loginEmail',
                        both: 'setup.loginBoth',
                      }[setupInfo.state.loginMethod] ?? 'setup.loginPasskey'))
                    : null,
                  h('button', {
                    type: 'button', className: 'cfx-button cfx-small-button',
                    onClick: () => setEditing(true),
                  }, t('action.reconfigure'))),
                h('code', { className: 'cfx-code' }, setupInfo.state.hostname),
                h('div', { className: 'cfx-summary-row' },
                  h('span', { className: 'cfx-field-label' }, t('setup.instance')),
                  h('span', { className: 'cfx-small' }, setupInfo.state.instance ?? '—')),
                h('div', { className: 'cfx-summary-row' },
                  h('span', { className: 'cfx-field-label' }, t('setup.email')),
                  h('span', { className: 'cfx-small' }, setupInfo.state.email ?? '—')),
                h('div', { className: 'cfx-summary-row' },
                  h('span', { className: 'cfx-field-label' }, t('setup.session')),
                  h('span', { className: 'cfx-small' }, (data?.limits?.sessionCookieMinutes ?? 0) === 0 ? t('duration.default') : durationLabel(t, data.limits.sessionCookieMinutes))),
                h('div', { className: 'cfx-summary-row' },
                  h('span', { className: 'cfx-field-label' }, t('field.remoteLimit')),
                  h('span', { className: 'cfx-small' }, sizeText(data?.limits?.remoteMaxBytes))),
                h('span', { className: 'cfx-hint cfx-small' },
                  `${setupInfo.state.tunnelName} · ${setupInfo.state.workerName} · ${setupInfo.state.provisionedAt ?? ''}`))
            : null,

          showForm
            ? h('div', { className: 'cfx-card' },
                h(SetupForm, {
                  t,
                  title: provisioned ? t('setup.reconfigure') : t('setup.title'),
                  zeroTrustDefault: provisioned ? setupInfo.state.zeroTrust : true,
                  loginDefault: setupInfo?.state?.loginMethod ?? 'passkey',
                  sessionDefault: setupInfo?.state?.sessionMinutes ?? 43200,
                  defaultAccountId: setupInfo?.state?.accountId,
                  defaultEmail: setupInfo?.state?.email ?? '',
                  defaultInstance: setupInfo?.defaults?.suggestedInstance ?? '',
                  busy: running,
                  error: formError ?? provisioning?.error ?? undefined,
                  steps: provisioning?.steps,
                  submitLabel: provisioned ? t('action.reconfigure') : t('action.provision'),
                  onSubmit: submit,
                  onRemove: provisioned ? removeRemote : undefined,
                  onCancel: provisioned ? () => setEditing(false) : undefined,
                }))
            : null,

          data?.publicUrl === null || data?.publicUrl === undefined
            ? (showForm ? null : h('p', { className: 'cfx-hint' }, t('hint.noUrl')))
            : h(Field, {
                label: t('field.publicUrl'),
                value: data.publicUrl,
                hint: `${t('hint.login')} ${t('hint.remoteLimit', { size: sizeText(data?.limits?.remoteMaxBytes) })}`,
              }),

          data?.tunnel?.lastError
            ? h('p', { className: 'cfx-error' }, data.tunnel.lastError)
            : null,

          data === undefined ? null : h('details', { className: 'cfx-details' },
            h('summary', null, t('field.log')),
            h('pre', { className: 'cfx-log' }, [...(data.tunnel?.log ?? []), ...(data.notes ?? [])].join('\n') || t('field.logEmpty'))),

          showForm || provisioned ? null : h('p', { className: 'cfx-hint' }, t('hint.access')))
      }
    }

    const STYLES = `
.cfx-page { display: flex; flex-direction: column; gap: 16px; padding: 4px 0 24px; max-width: 720px; }
.cfx-title { margin: 0; font-size: 16px; line-height: 24px; font-weight: 600; color: var(--dsw-alias-label-primary, inherit); }
.cfx-subtitle { margin: 2px 0 0; font-size: 13px; line-height: 20px; color: var(--dsw-alias-label-secondary, inherit); }
.cfx-status { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; padding: 10px 12px; border: 1px solid var(--dsw-alias-border-l1, rgba(0,0,0,.08)); border-radius: 12px; background: var(--dsw-alias-bg-layer-1, transparent); }
.cfx-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--dsw-alias-state-idle-primary, #999); flex: none; }
.cfx-dot-running { background: var(--dsw-alias-state-success-primary, #2f9e44); }
.cfx-dot-starting { background: var(--dsw-alias-state-warn-primary, #f08c00); }
.cfx-dot-error { background: var(--dsw-alias-state-error-primary, #e03131); }
.cfx-status-label { font-size: 13px; font-weight: 600; color: var(--dsw-alias-label-primary, inherit); }
.cfx-status-meta { font-size: 12px; color: var(--dsw-alias-label-secondary, inherit); }
.cfx-actions { margin-left: auto; display: flex; gap: 8px; }
.cfx-actions-left { margin-left: 0; }
.cfx-button { font: inherit; font-size: 13px; line-height: 20px; padding: 6px 12px; border-radius: 8px; border: 1px solid var(--dsw-alias-border-l2, rgba(0,0,0,.14)); background: var(--dsw-alias-bg-layer-2, transparent); color: var(--dsw-alias-label-primary, inherit); cursor: pointer; }
.cfx-button:hover:not(:disabled) { border-color: var(--dsw-alias-brand-primary, #4c6ef5); }
.cfx-button:disabled { opacity: .45; cursor: default; }
.cfx-primary { background: var(--dsw-alias-brand-primary, #4c6ef5); border-color: transparent; color: #fff; }
.cfx-danger { color: var(--dsw-alias-state-error-primary, #e03131); border-color: var(--dsw-alias-state-error-primary, #e03131); }
.cfx-small-button { padding: 3px 9px; font-size: 12px; }
.cfx-icon-button { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px; padding: 0; border: 1px solid transparent; border-radius: 6px; background: transparent; color: var(--dsw-alias-label-secondary, inherit); cursor: pointer; }
.cfx-icon-button:hover { background: var(--dsw-alias-bg-layer-2, rgba(0,0,0,.06)); color: var(--dsw-alias-label-primary, inherit); }
.cfx-field, .cfx-stack { display: flex; flex-direction: column; gap: 6px; }
.cfx-field-label { font-size: 12px; font-weight: 600; letter-spacing: .02em; text-transform: uppercase; color: var(--dsw-alias-label-secondary, inherit); }
.cfx-code, .cfx-input { font-family: var(--ds-font-family-code, ui-monospace, SFMono-Regular, Menlo, monospace); font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-primary, inherit); }
.cfx-code { display: block; padding: 8px 10px; border-radius: 8px; background: var(--dsw-alias-bg-layer-2, rgba(0,0,0,.04)); overflow-wrap: anywhere; }
.cfx-login-row { display: flex; gap: 8px; align-items: center; }
.cfx-input { flex: 1 1 auto; min-width: 0; padding: 7px 10px; border-radius: 8px; border: 1px solid var(--dsw-alias-border-l2, rgba(0,0,0,.14)); background: var(--dsw-alias-bg-layer-1, transparent); }
.cfx-input-label { font-size: 12px; font-weight: 600; color: var(--dsw-alias-label-primary, inherit); }
.cfx-check { display: flex; align-items: center; gap: 8px; font-size: 13px; color: var(--dsw-alias-label-primary, inherit); }
.cfx-hint { font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary, inherit); }
.cfx-small { font-size: 11px; line-height: 16px; }
.cfx-error { margin: 0; font-size: 12px; line-height: 18px; color: var(--dsw-alias-state-error-primary, #e03131); }
.cfx-link { font-size: 13px; color: var(--dsw-alias-brand-primary, #4c6ef5); text-decoration: none; width: fit-content; }
.cfx-link:hover { text-decoration: underline; }
.cfx-card, .cfx-summary { display: flex; flex-direction: column; gap: 10px; padding: 12px; border: 1px solid var(--dsw-alias-border-l1, rgba(0,0,0,.08)); border-radius: 12px; }
.cfx-setup { display: flex; flex-direction: column; gap: 8px; }
.cfx-summary-head { display: flex; align-items: center; gap: 8px; }
.cfx-summary-head > .cfx-field-label { flex: 1 1 auto; }
.cfx-summary-row { display: flex; align-items: baseline; gap: 8px; }
.cfx-summary-row > .cfx-field-label { flex: none; min-width: 120px; }
.cfx-badge { font-size: 11px; padding: 1px 8px; border-radius: 999px; background: var(--dsw-alias-bg-layer-2, rgba(0,0,0,.05)); color: var(--dsw-alias-label-secondary, inherit); }
.cfx-steps { display: flex; flex-direction: column; gap: 4px; padding-top: 6px; }
.cfx-step { display: flex; gap: 8px; align-items: baseline; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary, inherit); }
.cfx-step-icon { width: 14px; flex: none; text-align: center; }
.cfx-step-ok .cfx-step-icon { color: var(--dsw-alias-state-success-primary, #2f9e44); }
.cfx-step-fail .cfx-step-icon { color: var(--dsw-alias-state-error-primary, #e03131); }
.cfx-step-detail { opacity: .7; overflow-wrap: anywhere; }
.cfx-details summary { font-size: 12px; color: var(--dsw-alias-label-secondary, inherit); cursor: pointer; }
.cfx-log { margin: 8px 0 0; padding: 10px; max-height: 220px; overflow: auto; border-radius: 8px; background: var(--dsw-alias-bg-layer-2, rgba(0,0,0,.04)); font-family: var(--ds-font-family-code, ui-monospace, monospace); font-size: 11px; line-height: 16px; white-space: pre-wrap; overflow-wrap: anywhere; }

/* iOS Safari zooms the page when a field below 16px takes focus; keep small
   screens editable without that jump. Only iOS carries the touch-callout flag. */
@supports (-webkit-touch-callout: none) {
  @media (max-width: 900px) {
    input:not([type='checkbox']):not([type='radio']):not([type='range']),
    textarea,
    [contenteditable='true'],
    [contenteditable=''] { font-size: 16px !important; }
  }
}

/* Touch: the panel's own controls get a taller hit area. The shipped shell's
   icon buttons are left alone — a global ::after expansion would overwrite any
   control that draws its icon through a pseudo-element. */
@media (pointer: coarse) {
  .cfx-button { padding: 8px 14px; }
}

html { -webkit-text-size-adjust: 100%; }

/* Installed to the home screen: stop the page-level rubber band from
   reloading the GUI while a chat is scrolled. */
@media (display-mode: standalone) {
  body { overscroll-behavior-y: none; }
}
`

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => {
          const disposers = [
            ctx.locale.register(NS, 'en', DICTS.en),
            ctx.locale.register(NS, 'zh', DICTS.zh),
          ]
          return () => { for (const dispose of disposers) dispose() }
        })

        ctx.effect(() => {
          const style = document.createElement('style')
          style.dataset.dshPlugin = NS
          style.textContent = STYLES
          document.head.append(style)
          return () => style.remove()
        })

        ctx.slots.inject('settings.section.icon', () => ctx.slots.register({
          name: 'settings.section.icon',
          id: NS,
          order: 30,
        }, AccessIcon))

        const Page = makePage(ctx)
        ctx.slots.inject('settings.section', () => ctx.slots.register({
          name: 'settings.section',
          id: NS,
          order: 30,
          label: () => ctx.locale.bind(NS)('section.title'),
        }, Page))

        // DSH's own download button builds a Blob and clicks an anchor after an
        // await; iOS Safari ignores that. This menu item navigates to a Host
        // route that answers with Content-Disposition, so the browser runs its
        // native download inside the gesture.
        const downloadViaHost = (absolute, name) => {
          const url = new URL('__cf-access/download', document.baseURI)
          url.searchParams.set('path', absolute)
          url.searchParams.set('name', name)
          window.location.assign(url.href)
        }

        ctx.inject(['contextMenus', 'remote', 'remote.workspaceFiles'], (child) => {
          const qualify = async (sessionId, path, signal) => {
            const stat = await child.remote.workspaceFiles.stat(sessionId, path, signal)
            if (stat.ok !== true) return undefined
            const absolute = stat.value.absolutePath
            if (typeof absolute !== 'string' || absolute === '') return undefined
            return absolute
          }
          const item = (absolute, name) => ({
            id: 'download-to-device',
            label: child.locale.bind(NS)('menu.downloadToDevice'),
            run: () => { downloadViaHost(absolute, name) },
          })
          child.effect(() => child.contextMenus.register({
            id: 'cf-access.download-file',
            target: 'file',
            order: 250,
            resolve: async ({ sessionId, path }, signal) => {
              const absolute = await qualify(sessionId, path, signal)
              return absolute === undefined ? [] : [item(absolute, path.split(/[\\/]/u).pop() ?? 'download')]
            },
          }))
          child.effect(() => child.contextMenus.register({
            id: 'cf-access.download-image',
            target: 'image',
            order: 250,
            resolve: async ({ sessionId, path, name }, signal) => {
              if (path === undefined || sessionId === undefined) return []
              const absolute = await qualify(sessionId, path, signal)
              return absolute === undefined ? [] : [item(absolute, name ?? path.split(/[\\/]/u).pop() ?? 'download')]
            },
          }))
        })

        // A visible control where files are actually opened: the preview header.
        ctx.slots.inject('sidebar.right.tab.document.actions', () => ctx.slots.register({
          name: 'sidebar.right.tab.document.actions',
          id: 'cf-access.download',
          order: 40,
          locale: NS,
        }, DownloadButton))
      },
    }

    /** Nav glyph for the settings section: a cloud feeding a phone. */
    function AccessIcon() {
      return h('svg', {
        viewBox: '0 0 24 24', width: 16, height: 16, fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true,
      },
        h('path', { d: 'M7 11.2a3.3 3.3 0 0 1 .5-6.55A4.7 4.7 0 0 1 16.4 6.1a3 3 0 0 1 .7 5.9' }),
        h('rect', { x: 14.2, y: 11.6, width: 6.6, height: 9, rx: 1.6 }),
        h('path', { d: 'M16.6 18.6h1.8' }))
    }
  },
})
