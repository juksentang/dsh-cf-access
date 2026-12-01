# dsh-cf-access

[English](README.md) | **简体中文**

通过 Cloudflare Tunnel 在手机或平板上访问你的 **DeepSeek Harness** 网页端（Web GUI）——拥有固定地址，支持面容 ID / 通行密钥（Passkey）登录，无需 VPN，也**无需购买域名**。

插件的设置页面会自动帮你搞定 Cloudflare 的配置：只需填入 API 令牌，勾选是否开启 Zero Trust，它就会自动创建命名隧道（named tunnel）、Workers VPC 服务、Worker 域名，以及（可选的）支持通行密钥的 Access 应用。令牌仅在配置时使用一次，绝不会保存到本地。

```
Safari → <worker>.<account>.workers.dev   (Cloudflare Access：通行密钥 / 面容 ID)
       → Worker                          (Workers VPC)
       → 命名隧道 → 127.0.0.1:3090        (本插件的本地代理)
       → DSH       127.0.0.1:3080        (DSH 自身的会话 Cookie)
```

本指南将带你从一台全新的机器开始，一路配置到手机桌面上出现可用的应用图标，整个过程大约十分钟。

## 开始之前

| 你需要准备 | 说明 |
| --- | --- |
| DSH **web** 配置文件 | 运行 `dsh web` 启动。支持 Linux、macOS 和 Windows。 |
| Cloudflare 账号 | 免费套餐即可。 |
| `cloudflared` | 在第 1 步中安装。 |
| `git` | 用于安装插件（`dsh plugin` 底层会调用 pnpm）。 |

## 第 1 步 — 安装 cloudflared

根据你的系统选择一种方式安装，然后运行 `cloudflared --version` 确认安装成功。

**macOS**

```sh
brew install cloudflared
```

**Linux**

```sh
mkdir -p ~/.dsh/bin
curl -fsSL -o ~/.dsh/bin/cloudflared \
  [https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64](https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64)
chmod +x ~/.dsh/bin/cloudflared
```

**Windows**

```powershell
winget install --id Cloudflare.cloudflared
```

插件会先在系统环境变量 `PATH` 中查找 `cloudflared`，找不到再去 `$DSH_HOME/bin/cloudflared` 查找（`DSH_HOME` 默认为 `~/.dsh`）。放在这两个位置中的任意一个都可以。

## 第 2 步 — 安装插件

```sh
dsh plugin --profile web add git+[https://github.com/juksentang/dsh-cf-access.git](https://github.com/juksentang/dsh-cf-access.git)
```

或者，你也可以在网页端打开 **Plugins → Add plugin**，然后粘贴上述仓库地址。接着：

1. 打开 **Plugins** 页面，找到 **dsh-cf-access**，如果处于关闭状态请将其启用。
2. 重启一次 DSH，使新添加的插件生效。

## 第 3 步 — 创建 Cloudflare API 令牌

配置面板需要一个 API 令牌来创建隧道、Workers VPC 服务、Worker 脚本以及（可选的）Access 应用。请自行创建该令牌——插件绝不会索要你的 Cloudflare 账号密码或登录信息。

1. 打开 <https://dash.cloudflare.com/profile/api-tokens>。
2. 点击 **Create Token（创建令牌） → Create Custom Token（创建自定义令牌）**。
3. 将其命名为 `dsh-setup`，并将 **TTL（有效期）** 设为 1 天（配置过程只需一分钟）。
4. 添加以下权限：

| 范围（Scope） | 资源（Resource） | 权限（Permission） |
| --- | --- | --- |
| Account（账户） | Workers Scripts | **Edit（编辑）** |
| Account（账户） | Cloudflare Tunnel | **Edit（编辑）** |
| Account（账户） | Connectivity Directory | **Edit（编辑）** |
| Account（账户） | Access: Apps and Policies | **Edit（编辑）** |
| Account（账户） | Access: Identity Providers | **Edit（编辑）**（仅当你需要 Zero Trust 时） |
| Account（账户） | Account Settings | **Read（读取）**（仅用于自动识别账户） |

5. Account Resources（账户资源）：选择你的账户。Zone Resources（区域资源）：留空——**不需要任何域名权限**。
6. 点击 **Continue → Create Token**，然后复制生成的令牌（它只会显示这一次）。

## 第 4 步 — 在面板中一键配置

打开 **Settings（设置） → Remote access（远程访问）**。

1. 粘贴刚才复制的令牌。
2. **Account ID（账户 ID）** —— 除非你的令牌关联了多个账户，否则留空即可。
3. **Owner email（管理员邮箱）** —— Access 访问策略唯一放行的邮箱地址。
4. 如果需要 Access 安全验证门禁，请保持勾选 **Protect with Cloudflare Access**。取消勾选则会直接公开隧道，不加 Access 保护（此时仅靠 DSH 自身的 Cookie 进行验证）。
5. 开启 Access 时，选择 **Login method（登录方式）**：
- **Passkey（通行密钥）** —— 强烈推荐，尤其适合苹果设备：只需注册一次，之后在 Safari 中刷面容 ID / 触控 ID 即可登录。同一个通行密钥也支持硬件安全密钥（如 YubiKey）和安卓生物识别。
- **Email one-time code（邮箱一次性验证码）** —— 无需注册设备；每次登录时 Cloudflare 会向你的邮箱发送验证码。
- **Both（两者皆可）** —— 登录页面同时提供以上两种方式。
6. 选择 **Login lifetime（登录有效期）**（30 分钟到 30 天不等）。这会同时限制 DSH 会话 Cookie 和 Cloudflare Access 会话的有效期——如果你希望每半小时重新验证一次通行密钥，可以选择 30 分钟。
7. 点击 **Provision now（立即配置）** 并等待执行完成：

| 步骤 | 执行内容 |
| --- | --- |
| Verify API token | 调用 `/user/tokens/verify` 验证 API 令牌。 |
| Resolve account | 使用你填写的账户 ID，或自动获取令牌关联的唯一账户。 |
| Read workers.dev subdomain | 检查是否已注册 `workers.dev` 子域名，未注册会提前报错。 |
| Create/reuse named tunnel | 创建命名隧道；如果已存在名为 `dsh-vpc` 的隧道则直接复用。 |
| Fetch tunnel token | 获取隧道令牌并保存到 `$DSH_HOME/cf-access/tunnel-token`（权限 0600）。 |
| Create/reuse VPC Service | 创建或复用 VPC 服务：`dsh-origin` → `localhost:3090`。 |
| Deploy Worker | 上传并部署绑定了该 VPC 服务的 `dsh-gateway` Worker。 |
| Enable Passkeys login | 启用通行密钥登录（如果已存在则直接复用）。 |
| Create Access app | 创建域名级（Hostname-level）Access 应用，仅限通行密钥登录且仅允许你的邮箱。 |

配置完成后，面板会显示 **Configured as … Access on** 以及一个类似 `https://dsh-gateway.<account>.workers.dev/` 的公网地址。不需要带长串 Token 的链接——直接访问这个地址即可。

> 重新运行配置是完全安全的：现有的隧道、服务、Worker 和 Access 应用都会被自动复用。如果取消勾选 Zero Trust 后再次点击配置，系统会**删除**该域名对应的 Access 应用。

## 第 5 步 — 在手机上登录

1. 在 **Safari**（iOS）或 **Chrome**（Android）中打开上述公网地址。
2. Cloudflare Access 会提示你登录：
  - 点击 **Sign in with a passkey** → **Don't have a passkey? Set one up**。
  - Access 会向管理员邮箱发送一封验证码邮件——输入验证码。（这也是为什么只有能查看该邮箱的人才能注册设备。）
  - 为这个通行密钥起个名字，然后通过面容 ID / 触控 ID / 屏幕锁确认。
  - 点击 **Back to sign in**，使用刚刚创建好的通行密钥登录。
3. 网页端界面随后加载完成。点击浏览器的 **分享 → 添加到主屏幕**，让它像原生 App 一样独立运行。
4. 以后再访问时：直接点击桌面图标，刷一下面容或指纹就能直接进入。

关于会话时长：Access 会话默认保持 24 小时，DSH 的 Cookie 保持 30 天。当 Access 过期后，下次打开页面会重新进行一次身份验证，服务端会自动为你无缝续签 DSH 会话——你永远不会看到 DSH 提示“请重新打开终端打印的 URL”的报错页面。

## 第 6 步 — 验证是否成功

- 面板状态显示为 **Connected · named** 和 **Access on**。
- 在一台未登录 Access 的设备上运行 `curl -I https://<你的域名>/`，应该会返回 `302` 并跳转到你的 Cloudflare 团队登录域名。
- 通过 Access 验证后页面正常加载，聊天框中的 WebSocket 状态指示灯正常工作（发送一条消息，看回复是否能正常流式输出）。
- 本地的 <http://127.0.0.1:3080> 访问不受任何影响。

## 在手机上下载文件

DSH 原生的下载按钮是先在内存中生成 `Blob`，**等待异步操作（`await`）完成后**再模拟点击链接下载。iOS Safari 会拦截非用户直接点击手势触发的下载，而且“添加到主屏幕”的网页应用本身没有下载管理界面——因此尽管隧道连接正常，在 iPhone 上点原生下载按钮时可能会觉得毫无反应。

本插件在文件和图片的右键/长按菜单中新增了 **Download to device（下载到设备）** 选项。它会直接跳转到 `/__cf-access/download`，由服务端返回 `Content-Disposition: attachment` 响应头，从而在用户手势触发的瞬间调用浏览器的原生下载功能。如果你从主屏幕图标打开时依然无法下载，请直接在 Safari 浏览器中打开同一地址。

## 配置参数参考

配置面板会将创建的所有资源信息写入 `$DSH_HOME/cf-access/state.json`；配置文件中的插件条目则包含以下默认参数：  \vert{} 字段 \vert{} 默认值 \vert{} 含义 \vert{} \vert{} --- \vert{} --- \vert{} --- \vert{} \vert{} `remoteMaxBytes` \vert{} `100000000` \vert{} 公网域名允许上传（以及使用“下载到设备”下载）的最大文件字节数（默认 100 MB）。设为 `0` 可禁用插件侧的限制。直接通过 `127.0.0.1` 访问永远不受此限制。 \vert{} \vert{} `sessionCookieMinutes` \vert{} `0` \vert{} 重写公网域名下 DSH 会话 Cookie 的 `Max-Age`/`Expires`，例如设为 `30` 表示浏览器会话半小时过期。`0` 表示沿用 DSH 默认有效期。这仅限制浏览器端的 Cookie 副本——签名载荷本身仍按 DSH 的设定过期。 \vert{} \vert{} `accessSession` \vert{} `24h` \vert{} Cloudflare Access 应用的会话时长（支持 `30m`、`12h`、`7d` 等）。调小该值可以更频繁地要求验证通行密钥；`30m` 是 Cloudflare 允许的最短时长。 \vert{} \vert{} `localPort` \vert{} `3090` \vert{} 本插件本地代理监听的回环端口；隧道和 VPC 服务都会指向这个端口。 \vert{} \vert{} `binary` \vert{} `cloudflared` \vert{} 程序路径，优先查找 `$DSH_HOME/bin/cloudflared`，其次查找系统 `PATH`。 |
| `protocol` | `http2` | `cloudflared` 优先使用的传输协议。 |
| `mode` / `publicUrl` / `hostname` / `tokenFile` | — | 手动覆盖参数；正常情况下配置面板会自动通过状态文件提供这些值。 |

如果你想实现“每半小时重新登录一次”，请将 `sessionCookieMinutes` 设为 `30`，同时将 `accessSession` 设为 `30m`，然后重新运行一次配置，让 Access 应用同步更新这个时长。


## 日常运维操作

| 任务 | 操作方法 |
| --- | --- |
| 更改邮箱、令牌或 Zero Trust 开关 | 点击 **Remote access → Reconfigure**，修改后重新配置即可。 |
| 更新插件 | 运行 `dsh plugin --profile web add git+https://github.com/juksentang/dsh-cf-access.git`（或在 Plugins 页面操作），然后重启 DSH。 |
| 手机/设备丢失 | 登录 Cloudflare Zero Trust 后台 → **Team & Resources → Users → User identity → Passkeys → Delete** 删除对应通行密钥，然后注销该用户的活动会话。 |
| 轮换（更换）隧道令牌 | 重新运行一次配置即可自动获取新令牌；也可以在 Cloudflare 后台手动轮换后更新本地的 `tunnel-token` 文件。 |
| 停止远程访问 | 在面板中点击 **Stop**，或者在插件配置中将 `autoStart` 设为 `false`。 |
| 彻底卸载清理 | 打开面板的 **Reconfigure** 表单，粘贴 API 令牌并点击 **Remove remote access**——它会自动删除 Cloudflare 上的 Worker、VPC 服务、隧道和 Access 应用，并清空本地状态文件。 |

## 常见问题排查

| 现象 | 原因 | 解决方法 |
| --- | --- | --- |
| Cloudflare 报错 `530` / error 1033 | 本地连接器未连上 | 查看面板中的隧道日志；确认 `cloudflared` 路径是否正确；点击 **Restart** 重启。 |
| Access 无限循环登录或返回 403 | Access 应用配置有误 | 确保它是**域名级别（hostname-level）**的（切勿开启 Worker 设置里的 "Require sign-in" 开关），并检查 Allow 策略里的邮箱是否拼写正确。 |
| 报错 `403 cloudflare access assertion missing` | 插件以为 Zero Trust 处于开启状态，但对应的 Access 应用已在外部被手动删除 | 重新运行一次配置，或在面板中关闭 Zero Trust。 |
| 上传时报错 `413 Request entity too large` | 请求体大小超过了 Cloudflare 套餐上限（免费版/Pro 版为 100 MB；`workers.dev` 无法升级套餐） | 上传更小的文件，或将服务绑定到更高套餐的自定义域名下。 |
| 访问 `127.0.0.1:3080` 报错 `401 dsh web authentication required` | 直接打开了本地端口但没有携带登录会话 | 使用 `dsh web` 启动时终端打印的完整 URL，或访问 `/login`。 |
| 配置卡在 "Read workers.dev subdomain" | 你的 Cloudflare 账号从未注册过 `workers.dev` 子域名 | 前往 Cloudflare 后台 **Workers & Pages → Overview → Choose a subdomain** 注册一个，然后重试。 |
| 配置因权限错误中断 | API 令牌缺少必要的权限范围 | 对照第 3 步的表格重新创建令牌。 |
| WebSocket 始终无法连接 | Access 保护了整个 Worker 实体而非域名 | 使用域名级别的 Access 应用（使用本插件的一键配置会自动按此方式创建）。 |
| 不会弹出通行密钥（Passkey）验证框 | 当前浏览器不支持 WebAuthn，或处于微信/App 内置浏览器（WebView）中 | 请改用系统自带的 Safari 或 Chrome 浏览器。 |
| 在 iPhone 上点击下载没有反应 | DSH 原生下载在 `await` 之后触发，被 iOS 判定为非用户手势操作；主屏幕网页应用也不支持直接下载 | 长按文件并选择 **Download to device**，或直接在 Safari 浏览器中打开地址。 |

## 安全机制说明

- **双重门禁**：第一道门由 Cloudflare Access 验证你的个人身份；第二道门由 DSH 的签名 Cookie 验证浏览器会话。按 DSH 的设计，静态资源是公开的，但访问 `/` 和 `/api` 时如果没有合法 Cookie 会直接返回 401。
- **API 令牌用完即焚**：API 令牌仅在配置过程中使用一次，绝不会写入硬盘。本地持久化保存的只有隧道令牌（`$DSH_HOME/cf-access/tunnel-token`，权限 0600）和资源清单（`$DSH_HOME/cf-access/state.json`，权限 0600）。 - **登录入口安全保护**：`/login` 接口会根据当前进程令牌按需签发会话。当 Zero Trust 关闭时，它会拒绝来自隧道的请求；开启时，它会强制校验 Cloudflare 边缘节点注入的 `Cf-Access-Jwt-Assertion` 请求头。因此，即使有人在外部误删了 Access 应用，也不会导致门户大开。 - **本地代理隔离**：代理服务仅绑定本地回环地址（127.0.0.1），并将请求头中的 `Host` 和 `Origin` 重写为 DSH 自身的本地地址。这样一来，DSH 无需修改 `trustedHosts` 配置，且公网域名随时变更也无需重启 DSH——代价是 DSH 后端会把所有请求都视为本地请求，因此外层的 Access（或单独的 DSH Cookie）就是你的核心安全屏障。 - **妥善保管隧道令牌**：隧道令牌是一个长期有效的凭证，任何拿到它的人都可以作为连接器接入你的隧道，并看到隧道内传输的明文 HTTP 流量。请务必确保该文件的私密性。  ## 使用限制  - **上传大小限制**：通过 Cloudflare 上传文件的大小上限取决于**区域套餐（Zone plan）**，而非 Workers 套餐（免费版 / Pro 版默认 100 MB，Business 版 200 MB，Enterprise 版 500 MB 及以上）。由于 `workers.dev` 无法升级区域套餐，请将其单次请求上限视为 100 MB。分片上传功能需要 DSH 浏览器端和后端共同支持，否则超大请求在到达 Worker 之前就会被 Cloudflare 边缘节点直接拦截。**下载不受此限制**——Cloudflare 对响应体大小没有限制。 - **远程传输限制**：由 `remoteMaxBytes` 控制，默认为 `100000000`（按 1000 进制计算的 100 MB）。当上传文件超过此大小时，本地代理会直接返回带有明确说明的 `413` 错误，而不是让 Cloudflare 边缘节点返回一个干巴巴的报错；同时 **Download to device** 也会拒绝下载超过此大小的文件。设为 `0` 可关闭插件侧的检查。直接通过 `127.0.0.1` 访问不受此限制。 - Access 会话会定期过期（默认 24 小时），过期后的重新认证过程对用户是无感透明的。 - Workers VPC 目前处于公开测试阶段（Open Beta），所有 Workers 套餐均可免费使用，未来其 API 可能会有调整。 - 快速模式（Quick mode，仅在正式配置前使用）每次启动都会生成一个随机的 `*.trycloudflare.com` 临时域名，且无法使用 Access 进行保护。  ## 卸载方法  1. 在 **Plugins** 页面中禁用或移除该插件。 2. 删除本地目录 `$DSH_HOME/cf-access/`（包含状态文件和隧道令牌）。
3. 登录 Cloudflare 后台，手动删除名为 `dsh-gateway` 的 Worker、名为 `dsh-origin` 的 VPC 服务、名为 `dsh-vpc` 的隧道，以及对应的 Access 应用。

## 开源协议

MIT
