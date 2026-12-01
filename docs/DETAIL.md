# Cloudflare 隧道远程访问

把本机的 DSH Web GUI 通过 Cloudflare Tunnel 开放给手机或 iPad，并在设置里提供一个「远程访问」状态页。面板内置一键配置：粘贴 Cloudflare API Token，自动创建隧道、Workers VPC 服务、Worker 域名，以及可选的 Access + Passkey 门。

## 它做了什么

- **托管 cloudflared**：插件启动时拉起 `cloudflared`，崩溃后按退避重试（最多 5 次），停止时先 `SIGTERM` 再兜底 `SIGKILL`。
- **本地 Host 重写代理**：在回环地址上再起一个端口（默认 `3090`），把隧道请求的 `Host` 和 `Origin` 改写成 DSH 自己的回环源，再转发给真实监听端口（默认 `3080`）。因此 **DSH 不需要改 `--trusted-host` / `--public-url`，也不需要重启**；DSH 始终只看到 `127.0.0.1`，公网域名随时可换。
- **无需令牌的入口**：DSH 的 Cookie 绑定 `127.0.0.1:3080`，换域名不会失效。没有可用会话时，代理会把索引页的 401 改写成一次跳转到 `/login`，由它用**当前**进程令牌重新换发 Cookie——所以 Access 会话过期、旧链接带过期令牌、书签是旧地址，都只会透明地重新登录一次，不会出现「请 reopen 启动 URL」那一页。
- **移动端润色**：只在触屏与窄屏生效——iOS 聚焦输入框不再自动放大页面、旋转屏幕不放大字号、主屏独立窗口里禁用页面级回弹重载；面板自己的按钮在触屏上加高。

## 面板自助配置（推荐）

设置 → 远程访问。没配置过面板只显示一个表单：

1. 点「去创建 API Token」到 Cloudflare 后台建一个自定义 token，权限：`Workers Scripts Edit`、`Cloudflare Tunnel Edit`、`Connectivity Directory Edit`、`Access Apps and Policies Edit`（想用 Passkey 时还需要 `Access Identity Providers Edit`；`Account Settings Read` 只用于自动识别账号）。
2. 粘贴 token → 填放行邮箱 → 勾选「用 Cloudflare Access 保护」，再选登录方式：通行密钥（推荐，Apple 设备上刷 Face ID / Touch ID，也支持 YubiKey 等硬件密钥）、邮箱验证码、或两者都允许 → 开始配置。
3. 面板会依次创建/复用：命名隧道 → 隧道 token → VPC Service（`localhost:3090`）→ Worker（`<worker>.<账号>.workers.dev`）→（可选）Passkeys 登录方式与 Access 应用。每一步都显示结果，失败会停在那一步并给出原因。
4. 完成后把面板显示的公网地址加到手机主屏幕：打开 → 刷 Face ID → 自动换 30 天 Cookie。会话过期会自动重新登录，不需要复制任何链接。

**token 只在这一次配置里使用，不会保存**；插件持久化的只有隧道 token（`$DSH_HOME/cf-access/tunnel-token`，0600）和资源清单（`$DSH_HOME/cf-access/state.json`，0600）。取消勾选 Zero Trust 再配置一次，会删除该主机名已有的 Access 应用（Cloudflare 那一侧的资源会保留）。

## 配置

面板会把结果写进 `$DSH_HOME/cf-access/state.json`，所以**通常不需要手写配置**。手动模式如下（例如已有隧道和主机名）：

```yaml
- id: cf-access
  name: 'dsh-cf-access'
  config:
    mode: named
    hostname: dsh.example.com        # 已有公网主机名时
    # publicUrl: 'https://dsh-gateway.<账号>.workers.dev/'   # 或由 Worker 承接时
    tokenFile: '/path/to/tunnel-token'
    protocol: http2
    localPort: 3090
    binary: cloudflared             # 优先 $DSH_HOME/bin/cloudflared，其次 PATH
    autoStart: true
```

- `sessionCookieMinutes`：公网路径上 DSH 会话 Cookie 的浏览器寿命（分钟），`0` 保持 DSH 原值；`accessSession`：Access 应用会话时长（`24h`，最短 `30m`）。两者配合可做到「每半小时重新登录」。
- `remoteMaxBytes`：远程传输上限，默认 `100000000`（100 MB，1000 进制）。上传超过它会被代理直接 413，「下载到手机」也拒绝超过它的文件；`0` 表示不限。本机 `127.0.0.1` 访问不受影响。
- `mode: quick` 是零配置的临时模式：Cloudflare 每次分配随机 `*.trycloudflare.com` 地址，重启即变，且**无法挂 Access**，只适合临时试一下。
- `mode: named` + `publicUrl`：固定域名（workers.dev 或自有域名），可挂 Access。
- `hostname`：仅在命名隧道发布了自己的公网主机名（不经过 Worker）时才需要。

## 再加 Cloudflare Access + Passkey

1. Zero Trust → Integrations → Identity providers → **Passkeys**，打开 *Automatically prompt on the login page*。
2. Access → Applications → Add → Self-hosted，域名填完整 `dsh-gateway.<账号>.workers.dev`，策略 Allow 只放行你的邮箱，登录方式只勾 Passkeys。
3. iPhone Safari 打开应用 → *Sign in with a passkey* → *Set one up* → Face ID 存一次；之后每次刷脸。
4. 不要使用 Workers 页面上的「Require sign-in」开关：那是 worker 级策略，会让 WebSocket 403。

## 安全模型

- 两道门：Cloudflare Access 验证“你是谁”，DSH 的 Cookie 验证“这个浏览器会话”。
- 隧道地址本身不构成授权：没有 DSH Cookie 时 `/` 和 `/api` 都返回 401，只有静态资源是公开的。
- `/login` 只在需要时签发会话：Zero Trust 关闭时对隧道流量直接 404；隧道流量缺少 `Cf-Access-Jwt-Assertion`（说明 Access 应用被绕过或删除）时返回 403，不会把会话发给互联网调用者。
- 代理只监听 `127.0.0.1`，只有本机的 cloudflared 能连；它刻意把 `Host`/`Origin` 改写成回环源，所以 DSH 的 Host 防护在这条链路上退化为“谁能连到代理”，Access 与 DSH Cookie 才是门。

## 已知限制

- 用 Google 之类 SSO IdP（而不是 Passkey）时，Access 回跳是跨站顶级导航，`SameSite=Strict` 的 DSH Cookie 不会随那次请求发出，会看到一次 401，刷新即好。Passkey 登录页在 Cloudflare 自己的域上，同样属于跨站回跳，所以 Access 会话过期（默认 24h）后第一次进入也可能需要刷新一次。
- 上传上限取决于**域名所在 Cloudflare 套餐**，不是 Workers 套餐（Free/Pro 100 MB、Business 200 MB、Enterprise 500 MB 起）；`workers.dev` 没有可升级的 zone，实际就是 100 MB/请求。分块必须由浏览器客户端发起、在原端拼装，插件无法把已被边缘拒绝的请求拆开。下载不受影响——Cloudflare 不限制响应体大小。
- Workers VPC 目前是 beta，API 可能变；免费。
- 状态页每 5 秒轮询一次，页面隐藏时暂停。
