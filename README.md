# dsh-cf-access

**English** | [简体中文](README.zh.md)

Reach your **DeepSeek Harness** Web GUI from a phone or tablet through a
Cloudflare Tunnel — fixed address, Face ID / passkey sign-in, no VPN, and **no
domain required**.

The plugin's settings page does the Cloudflare work for you: paste an API token,
tick whether you want Zero Trust, and it creates the named tunnel, the Workers
VPC service, the Worker hostname, and (optionally) an Access application with
passkeys. The token is used once and never stored.

```
Safari → <worker>.<account>.workers.dev   (Cloudflare Access: passkey / Face ID)
       → Worker                          (Workers VPC)
       → named tunnel → 127.0.0.1:3090   (this plugin's origin proxy)
       → DSH            127.0.0.1:3080   (DSH's own session cookie)
```

This guide walks from a bare machine to a working phone icon. It takes about ten
minutes.

## Before you start

| You need | Notes |
| --- | --- |
| A DSH **web** profile | `dsh web`. Works on Linux, macOS, and Windows. |
| A Cloudflare account | The free plan is enough. |
| `cloudflared` | Installed in step 1. |
| `git` | For the install step (`dsh plugin` forwards to pnpm). |

## Step 1 — Install cloudflared

Pick one, then confirm with `cloudflared --version`.

**macOS**

```sh
brew install cloudflared
```

**Linux**

```sh
mkdir -p ~/.dsh/bin
curl -fsSL -o ~/.dsh/bin/cloudflared \
  https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64
chmod +x ~/.dsh/bin/cloudflared
```

**Windows**

```powershell
winget install --id Cloudflare.cloudflared
```

The plugin looks for `cloudflared` on `PATH`, then at `$DSH_HOME/bin/cloudflared`
(`DSH_HOME` defaults to `~/.dsh`). Either location works.

## Step 2 — Install the plugin

```sh
dsh plugin --profile web add git+https://github.com/juksentang/dsh-cf-access.git
```

Alternatively, open **Plugins → Add plugin** in the Web GUI and paste the
repository URL. Then:

1. Open **Plugins**, find **dsh-cf-access**, and enable it if it is off.
2. Restart DSH once so the new row is composed.

## Step 3 — Create a Cloudflare API token

The setup panel needs a token that can create a tunnel, a Workers VPC service, a
Worker script, and (optionally) an Access application. Create it yourself — the
plugin never asks for your password or your Cloudflare login.

1. Open <https://dash.cloudflare.com/profile/api-tokens>.
2. **Create Token → Create Custom Token**.
3. Name it `dsh-setup`, set **TTL** to one day (the setup run takes a minute).
4. Add these permissions:

| Scope | Resource | Permission |
| --- | --- | --- |
| Account | Workers Scripts | **Edit** |
| Account | Cloudflare Tunnel | **Edit** |
| Account | Connectivity Directory | **Edit** |
| Account | Access: Apps and Policies | **Edit** |
| Account | Access: Identity Providers | **Edit** (only if you want Zero Trust) |
| Account | Account Settings | **Read** (only for automatic account detection) |

5. Account Resources: your account. Zone Resources: leave empty — **no domain
   permission is needed**.
6. **Continue → Create Token** and copy the value (it is shown once).

## Step 4 — Provision from the panel

Open **Settings → Remote access**.

1. Paste the token.
2. **Account ID** — leave empty unless your token can see more than one account.
3. **Owner email** — the only address the Access policy will allow.
4. Leave **Protect with Cloudflare Access** checked if you want the Access gate.
   Uncheck it to publish the tunnel without Access (DSH's own cookie is then the
   only gate).
5. Choose the **Login method** when Access is on:
   - **Passkey** — recommended, especially on Apple devices: one enrollment,
     then Face ID / Touch ID in Safari. The same passkeys also work with
     hardware security keys (YubiKey and similar) and with Android biometrics.
   - **Email one-time code** — no enrollment; Cloudflare mails a code each time.
   - **Both** — let the login page offer either.
6. Pick the **Login lifetime** (30 minutes through 30 days). It bounds both
   DSH's session cookie and the Cloudflare Access session — choose 30 minutes if
   you want to be asked for the passkey again every half hour.
7. Press **Provision now** and watch the steps:

| Step | What it does |
| --- | --- |
| Verify API token | Calls `/user/tokens/verify`. |
| Resolve account | Uses the ID you gave, or the token's only account. |
| Read workers.dev subdomain | Fails early if the account never registered one. |
| Create/reuse named tunnel | Reuses a tunnel named `dsh-vpc` when it exists. |
| Fetch tunnel token | Stored at `$DSH_HOME/cf-access/tunnel-token` (0600). |
| Create/reuse VPC Service | `dsh-origin` → `localhost:3090`. |
| Deploy Worker | Uploads `dsh-gateway` with the VPC binding. |
| Enable Passkeys login | Reuses an existing passkeys provider. |
| Create Access app | Hostname-level, passkeys only, allow your email. |

When it finishes, the panel shows **Configured as … Access on** and a public
address like `https://dsh-gateway.<account>.workers.dev/`. No tokenized link is
needed — the address itself is the entry.

> Re-running setup is safe: existing tunnel, service, Worker, and Access
> application are reused. Unchecking Zero Trust and provisioning again **deletes**
> the Access application for that hostname.

## Step 5 — Sign in on the phone

1. Open the public address in **Safari** (iOS) or **Chrome** (Android).
2. Cloudflare Access asks you to sign in:
   - Tap **Sign in with a passkey** → **Don't have a passkey? Set one up**.
   - Access sends a verification code to the owner email — enter it. (This is
     why only someone who can read that inbox can enroll.)
   - Name the passkey and confirm with Face ID / Touch ID / screen lock.
   - Tap **Back to sign in**, then sign in with the new passkey.
3. The GUI loads. Tap **Share → Add to Home Screen** so it opens like an app.
4. Later visits: tap the icon, complete the biometric prompt, and you are in.

Sessions: Access lasts 24 hours and DSH's cookie 30 days. When Access expires,
the next visit re-authenticates and the host transparently re-issues the DSH
session — you never see DSH's "reopen the printed URL" page.

## Step 6 — Verify

- The panel shows **Connected · named** and **Access on**.
- From a machine without Access: `curl -I https://<your host>/` answers `302` to
  your team domain.
- With Access credentials the page loads, and the WebSocket indicator in the
  chat works (send one message and watch the reply stream).
- The local GUI on <http://127.0.0.1:3080> is unchanged.

## Downloads on a phone

DSH's own download controls build a `Blob` and click a link **after an await**.
iOS Safari ignores a programmatic download that starts outside the gesture, and a
home-screen web app has no download UI at all — so those buttons can look like
they do nothing on an iPhone even though the tunnel is fine.

This plugin adds **Download to device** to the file and image context menus. It
navigates to `/__cf-access/download`, which answers with
`Content-Disposition: attachment`, so the browser performs a native download
inside the gesture. If you opened the GUI from the home screen and still get
nothing, open the same address in Safari.

## Configuration reference

The setup panel writes everything it creates to `$DSH_HOME/cf-access/state.json`;
the plugin row in the profile carries host-level defaults:

| Field | Default | Meaning |
| --- | --- | --- |
| `remoteMaxBytes` | `100000000` | Largest upload (and "Download to device" file) the public host accepts. `0` disables the plugin-side check. Direct `127.0.0.1` access is never limited. |
| `sessionCookieMinutes` | `0` | Rewrites the `Max-Age`/`Expires` of DSH's session cookie on the public host, e.g. `30` for a half-hour browser session. `0` keeps DSH's own lifetime. This bounds the browser copy only — the signed payload still expires on DSH's schedule. |
| `accessSession` | `24h` | Cloudflare Access session duration for the application (`30m`, `12h`, `7d`, …). Lower it to force a passkey prompt more often; `30m` is the shortest Cloudflare accepts. |
| `localPort` | `3090` | Loopback port of this plugin's proxy; the tunnel and the VPC Service point here. |
| `binary` | `cloudflared` | Resolved from `$DSH_HOME/bin/cloudflared`, then `PATH`. |
| `protocol` | `http2` | cloudflared transport preference. |
| `mode` / `publicUrl` / `hostname` / `tokenFile` | — | Manual overrides; the setup panel normally supplies these through state. |

For a "sign in again every half hour" setup, pair `sessionCookieMinutes: 30`
with `accessSession: 30m` and re-run setup once so the Access application picks
up the new duration.

## Day-2 operations

| Task | How |
| --- | --- |
| Change email, token, or Zero Trust | **Remote access → Reconfigure**, then provision again. |
| Update the plugin | `dsh plugin --profile web add git+https://github.com/juksentang/dsh-cf-access.git` (or the Plugins page), then restart DSH. |
| Lost device | Zero Trust → **Team & Resources → Users → User identity → Passkeys → Delete**, then revoke that user's sessions. |
| Rotate the tunnel token | Provision again (a fresh token is fetched), or rotate it in the dashboard and update the file. |
| Stop remote access | Press **Stop** in the panel, or set `autoStart: false` in the row config. |
| Remove everything | Open the panel's **Reconfigure** form, paste the API token, and press **Remove remote access** — it deletes the Worker, VPC Service, tunnel, and Access application, then clears local state. |

## Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| `530` / error 1033 from Cloudflare | The connector is not connected | Check the panel's tunnel log; confirm the `cloudflared` path; press **Restart**. |
| Access login loops or returns 403 | Access application misconfigured | Keep it **hostname-level** (never the Worker-level "Require sign-in" toggle), and check the Allow policy email. |
| `403 cloudflare access assertion missing` | The Access app was deleted out of band while the plugin still believes Zero Trust is on | Re-run setup, or disable Zero Trust in the panel. |
| `413 Request entity too large` on upload | Request body above the zone plan limit (100 MB on Free/Pro; `workers.dev` has no upgradable zone) | Upload smaller files, or host the GUI behind a plan that allows more. |
| `401 dsh web authentication required` on `127.0.0.1:3080` | Opening the local listener without a session | Use the URL printed by `dsh web`, or open `/login`. |
| Setup stops at "Read workers.dev subdomain" | The account never registered a subdomain | **Workers & Pages → Overview → Choose a subdomain**, then retry. |
| Setup stops on a permission error | The token is missing a scope | Recreate the token from the table in step 3. |
| WebSocket never connects | Access protects the Worker as a whole | Use a hostname-level Access application (the setup does this for you). |
| Passkey prompt never appears | Browser without WebAuthn support, or an in-app WebView | Use Safari/Chrome, not an embedded browser. |
| Download does nothing on iPhone | DSH's download runs after an `await`, which iOS treats as outside the gesture; home-screen web apps cannot download | Long-press the file and choose **Download to device**, or open the address in Safari. |

## Security model

- **Two gates**: Cloudflare Access authenticates the person; DSH's signed cookie
  authenticates the browser session. Static assets are public by DSH design;
  `/` and `/api` answer 401 without the cookie.
- **The API token is used once** and never written to disk. What persists is the
  tunnel token (`$DSH_HOME/cf-access/tunnel-token`, 0600) and the resource list
  (`$DSH_HOME/cf-access/state.json`, 0600).
- **The login entry** (`/login`) mints a session from the current process token
  on demand. It refuses tunnel traffic when Zero Trust is off, and requires the
  edge's `Cf-Access-Jwt-Assertion` header on tunnel traffic, so an out-of-band
  Access removal cannot turn it into an open door.
- **The proxy** binds loopback only and rewrites `Host`/`Origin` to DSH's own
  origin. DSH therefore needs no `trustedHosts` change, and the public hostname
  can change without a restart — at the cost of the origin seeing every request
  as local, so Access (or DSH's cookie alone) is the outer gate.
- **Tunnel token** is a long-lived credential: anyone who obtains it can join
  your tunnel as a connector and see the plaintext HTTP the tunnel carries.
  Keep the file private.

## Limits

- Uploads through Cloudflare are capped by the **zone plan**, not the Workers
  plan (Free / Pro 100 MB, Business 200 MB, Enterprise 500 MB+ by default).
  `workers.dev` has no upgradable zone, so treat it as 100 MB per request.
  Chunked upload support would have to live in DSH's browser client and origin;
  the edge rejects an oversize request before the Worker sees it. **Downloads are
  unaffected** — Cloudflare enforces no response-body limit.
- **Remote transfer limit** — `remoteMaxBytes`, default `100000000` (100 MB,
  1000-based). The proxy refuses a larger upload with an explanatory `413`
  instead of letting Cloudflare's edge answer with a bare one, and **Download to
  device** refuses files above it. Set `0` to disable the plugin-side check.
  Direct `127.0.0.1` access is never limited by it.
- Access sessions expire (24h by default); the re-authentication is transparent.
- Workers VPC is in open beta and free on all Workers plans; its API may change.
- Quick mode (used only before provisioning) gives a random `*.trycloudflare.com`
  host per start and cannot be protected by Access.

## Uninstall

1. Disable or remove the bundle in **Plugins**.
2. Delete `$DSH_HOME/cf-access/` (state and tunnel token).
3. In Cloudflare, delete the Worker `dsh-gateway`, the VPC Service `dsh-origin`,
   the tunnel `dsh-vpc`, and the Access application.

## License

MIT
