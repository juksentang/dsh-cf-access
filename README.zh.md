# dsh-cf-access

[English](README.md) | **简体中文**

用 Cloudflare 隧道（Cloudflare Tunnel）把 DSH 的网页界面开放到手机和平板上。装好之后，你在手机上打开一个固定网址，刷一下脸就能进去。不用买域名，也不用开 VPN。

Cloudflare 那边需要创建的东西，插件会替你建好。你只要在设置里粘贴一个 API Token，并决定要不要用零信任（Zero Trust）保护，剩下的隧道、Worker 和访问策略都由插件完成。这个 Token 只在配置时用一次，不会被保存。

请求大致这样走：手机先到 Cloudflare Access，在这里验证你的身份；然后经过运行在 Cloudflare 上的 Worker，通过 Workers VPC 连回你机器上的隧道；隧道把请求交给插件开在 127.0.0.1:3090 的代理；代理再转给 DSH 的 127.0.0.1:3080。

下面从一台新机器开始，一步步装到手机上能打开。整个过程大约十分钟。

## 开始之前

你需要准备：

- 一个正在运行的 DSH web 环境，用 `dsh web` 启动。Linux、macOS、Windows 都行。
- 一个 Cloudflare 账号，免费版就够。
- `cloudflared`，第一步会装。
- `git`，安装插件时要用。

## 第一步：安装 cloudflared

下面任选一种，装完用 `cloudflared --version` 确认。

macOS：

```sh
brew install cloudflared
```

Linux：

```sh
mkdir -p ~/.dsh/bin
curl -fsSL -o ~/.dsh/bin/cloudflared \
  https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64
chmod +x ~/.dsh/bin/cloudflared
```

Windows：

```powershell
winget install --id Cloudflare.cloudflared
```

放在哪里都可以。插件会先找 `PATH` 里的 `cloudflared`，找不到再去 `~/.dsh/bin/cloudflared` 找。

## 第二步：安装插件

```sh
dsh plugin --profile web add git+https://github.com/juksentang/dsh-cf-access.git
```

也可以打开网页界面的 Plugins 页面，点 Add plugin，把仓库地址粘进去。

装完之后，在 Plugins 里确认 dsh-cf-access 已经启用，然后重启一次 DSH，让插件生效。

## 第三步：创建 API Token

配置面板需要用这个 Token 去 Cloudflare 创建隧道、Worker 和访问策略。它只用于这次配置，不会写进磁盘。

1. 打开 <https://dash.cloudflare.com/profile/api-tokens>。
2. 点 Create Token，然后选 Create Custom Token。
3. 名字可以写 `dsh-setup`，有效期（TTL）选一天。
4. 按下表添加权限：

| 类型 | 资源 | 权限 |
| --- | --- | --- |
| Account | Workers Scripts | Edit |
| Account | Cloudflare Tunnel | Edit |
| Account | Connectivity Directory | Edit |
| Account | Access: Apps and Policies | Edit |
| Account | Access: Identity Providers | Edit（要用 Zero Trust 才需要） |
| Account | Account Settings | Read（只用来识别账号） |

5. Account Resources 选你自己的账号，Zone Resources 留空。这一步不需要任何域名权限。
6. 点 Continue，再点 Create Token，复制生成的字符串。它只显示一次。

## 第四步：在面板里配置

打开 **Settings → Remote access**，也就是设置里的「远程访问」。

1. 把 Token 粘到 API token 这一栏。
2. Account ID 可以不填。只有当这个 Token 能看到多个账号时，才需要填。
3. 填 Owner email。Access 策略只允许这个邮箱登录。
4. 决定要不要勾选 Protect with Cloudflare Access。
   - 勾上，面板前面多一道 Cloudflare Access 的门。
   - 不勾，只发布隧道，访问控制交给 DSH 自己的登录 Cookie。
5. 勾上之后选择登录方式：
   - **通行密钥**——推荐，Apple 设备上尤其顺手：注册一次，之后 Safari 直接刷 Face ID 或 Touch ID。同样的通行密钥也支持硬件安全密钥（YubiKey 等），插上触碰即可；安卓的指纹或屏幕锁也支持。
   - **邮箱验证码**——不需要注册，每次登录由 Cloudflare 发一封带验证码的邮件。
   - **两者都允许**——登录页让你自己选。
6. 选「登录有效期」（30 分钟到 30 天）。它同时约束 DSH 的会话 Cookie 和 Cloudflare Access 的会话；想每半小时重新刷一次脸，就选 30 分钟。
7. 点 Provision now，等它一步步执行。

每一步做的事：

| 步骤 | 说明 |
| --- | --- |
| 验证 API token | 检查 Token 是否有效。 |
| 确定账号 | 用你填的账号，或者 Token 唯一能看到的那一个。 |
| 读取 workers.dev 子域名 | 账号没注册过子域名时，会在这里提前报错。 |
| 创建隧道 | 已经有名为 `dsh-vpc` 的隧道就直接复用。 |
| 获取隧道 token | 保存到 `~/.dsh/cf-access/tunnel-token`，权限 0600。 |
| 创建 VPC Service | 让 `dsh-origin` 指向 `localhost:3090`。 |
| 部署 Worker | 上传 `dsh-gateway`，并绑定刚才的 VPC Service。 |
| 启用 Passkeys 登录 | 已经有就复用，没有就新建。 |
| 创建 Access 应用 | 按主机名保护，只允许通行密钥，只放行你填的邮箱。 |

配置完成后，页面会显示 Configured as 和 Access on，并给出一个类似 `https://dsh-gateway.<账号>.workers.dev/` 的公网地址。这个地址就是入口，不需要再复制其他链接。

可以重复配置。已经存在的隧道、VPC 服务、Worker 和 Access 应用都会被复用。如果取消勾选后重新配置，插件会删除这个主机名上已有的 Access 应用。

## 第五步：在手机上登录

1. 用 Safari（iPhone、iPad）或 Chrome（安卓）打开刚才那个公网地址。
2. 页面会跳到 Cloudflare Access 的登录页。点 Sign in with a passkey，再点 Don't have a passkey? Set one up。
3. Access 会往你填的邮箱发一个验证码，填进去。这也说明，只有能收到这个邮箱邮件的人，才能注册通行密钥。
4. 给通行密钥起个名字，用 Face ID、Touch ID 或屏幕锁确认。
5. 回到登录页，点 Back to sign in，再用刚注册的通行密钥登录一次。
6. 界面打开后，点浏览器的分享按钮，选「添加到主屏幕」。以后从桌面图标打开就行。

之后每次进入，点图标，刷一下脸，直接进去。

Access 的会话是 24 小时，DSH 自己的会话是 30 天。Access 过期时，下一次打开会自动重新认证，DSH 也会跟着重新签发会话。你不会再看到 reopen 之类的提示。

## 第六步：确认能正常工作

- 面板里显示 Connected 和 Access on。
- 在另一台没有登录的机器上执行 `curl -I https://你的地址/`，应该返回 302，跳到 Cloudflare Access 的登录页。
- 在手机或电脑上登录后发一条消息，能看到回复逐字出现，说明 WebSocket 正常。

## 在手机上下载文件

DSH 自带的下载按钮会先把文件读成 `Blob`，**等异步操作结束之后**再点击一个链接。iOS 的 Safari 会忽略这种不在手势内的程序化下载；如果是从主屏幕图标打开的，iOS 的独立网页应用根本不提供下载界面。所以即使隧道完全正常，这些按钮在 iPhone 上也可能看起来毫无反应。

插件在文件和图片的右键菜单里加了一项 **下载到手机**。它会跳转到 `/__cf-access/download`，由服务端返回 `Content-Disposition: attachment`，浏览器就会在手势内用原生下载保存文件。如果你是从主屏幕图标打开的、点了仍然没反应，就把同一个地址用 Safari 打开。

## 配置项

面板会把创建出来的东西写进 `~/.dsh/cf-access/state.json`；插件那一行配置只放主机级默认值：

| 字段 | 默认 | 含义 |
| --- | --- | --- |
| `remoteMaxBytes` | `100000000` | 公网访问时允许的最大上传（以及「下载到手机」的文件大小）。`0` 表示不在插件侧限制。直接访问 `127.0.0.1` 永远不受限制。 |
| `sessionCookieMinutes` | `0` | 把公网路径上 DSH 会话 Cookie 的 `Max-Age`/`Expires` 改写成指定分钟数，例如 `30` 表示浏览器侧半小时后失效。`0` 保持 DSH 自己的时长。注意：它只约束浏览器里那份 Cookie，签名载荷的过期时间仍是 DSH 定的。 |
| `accessSession` | `24h` | Cloudflare Access 应用自己的会话时长（`30m`、`12h`、`7d` 等）。调小它才会更频繁地弹通行密钥；Cloudflare 最短接受 `30m`。 |
| `localPort` | `3090` | 插件代理的本地端口，隧道和 VPC Service 都指向它。 |
| `binary` | `cloudflared` | 依次在 `~/.dsh/bin/cloudflared` 和 `PATH` 里找。 |
| `protocol` | `http2` | cloudflared 传输协议偏好。 |
| `mode` / `publicUrl` / `hostname` / `tokenFile` | — | 手动覆盖项；正常由面板写入 state 提供。 |

想要「每半小时重新登录一次」：把 `sessionCookieMinutes` 设成 `30`、`accessSession` 设成 `30m`，然后重新配置一次，让 Access 应用用上新的时长。

## 日常维护

| 想做的事 | 怎么做 |
| --- | --- |
| 换邮箱、换 Token、开关 Zero Trust | 打开 Remote access，点 Reconfigure，重新配置一次。 |
| 升级插件 | 重新执行第二步的安装命令，然后重启 DSH。 |
| 手机丢了 | 到 Zero Trust 的 Team & Resources → Users，打开该用户，在 Passkeys 里删掉那台设备，再撤销会话。 |
| 临时停止远程访问 | 在面板里点 Stop，或者把插件配置里的 `autoStart` 改成 `false`。 |
| 彻底清理 | 面板里点 Reconfigure，粘贴 API Token，点 **删除远程访问**——它会删掉 Worker、VPC 服务、隧道和 Access 应用，然后清掉本地 state。 |

## 出问题时

| 现象 | 原因 | 处理 |
| --- | --- | --- |
| Cloudflare 返回 530 或错误 1033 | 隧道连接器没有连上 | 看面板里的隧道日志，确认 `cloudflared` 的路径，然后点 Restart。 |
| Access 登录来回跳转，或者返回 403 | Access 应用配置不对 | 必须是按主机名的应用，不要用 Workers 页面上的 Require sign-in 开关；再检查 Allow 策略里的邮箱。 |
| 返回 403，提示 assertion missing | Access 应用在别处被删了，但插件还以为 Zero Trust 开着 | 重新配置，或者在面板里关掉 Zero Trust。 |
| 上传时报 413 Request entity too large | 请求体超过 Cloudflare 套餐上限 | 换小一点的文件，或者把界面放到上限更高的套餐后面。 |
| 直接打开 127.0.0.1:3080 提示 401 | 本地监听没有会话 | 用 `dsh web` 打印的网址打开，或者访问 `/login`。 |
| 配置卡在「读取 workers.dev 子域名」 | 账号从没注册过子域名 | 到 Workers & Pages 首页注册一个，然后重试。 |
| 配置卡在权限错误 | Token 少了某个权限 | 按第三步的表重新创建 Token。 |
| WebSocket 一直连不上 | Access 把整个 Worker 保护起来了 | 改用按主机名的 Access 应用，一键配置默认就是这样。 |
| 手机上不弹通行密钥 | 浏览器不支持，或者用的是 App 内嵌浏览器 | 换成 Safari 或 Chrome。 |
| iPhone 上点下载没反应 | DSH 的下载发生在异步之后，iOS 认为不在手势内；主屏幕独立应用也不支持下载 | 长按文件选 **下载到手机**，或者改用 Safari 打开。 |

## 安全说明

一共有两道门。Cloudflare Access 确认你是谁，DSH 的签名 Cookie 确认这个浏览器已经登录。没有 Cookie 时，首页和接口都会返回 401，只有静态资源是公开的，这是 DSH 本来的设计。

你粘贴的 API Token 只用于配置那一次，不会保存到磁盘。磁盘上只有两样东西：隧道 token 和资源清单，都在 `~/.dsh/cf-access/` 下，权限都是 0600。

`/login` 这个入口会用当前进程的令牌临时签发会话。为了避免它被滥用，插件加了两个限制。关闭 Zero Trust 时，隧道流量访问它直接返回 404；隧道流量里如果缺少 `Cf-Access-Jwt-Assertion` 这个头，说明 Access 应用被删掉或绕过了，访问它会返回 403。

插件开的代理只监听 127.0.0.1，并且会把 Host 和 Origin 改写成 DSH 自己的地址。好处是 DSH 不用改配置，换域名也不用重启。代价是 DSH 会把所有请求都当成本机访问，所以外层的门只能是 Access 或者 DSH 的 Cookie。

隧道 token 是长期有效的凭据。拿到它的人可以伪装成连接器加入你的隧道，看到隧道里传输的明文 HTTP。不要把那个文件发给别人。

## 已知限制

上传文件的大小上限由 Cloudflare 套餐决定，不是 Workers 套餐。免费版和专业版是 100 MB，商业版 200 MB，企业版从 500 MB 起。`workers.dev` 没有可以升级的 zone，所以实际就是 100 MB。分片上传需要浏览器端和 DSH 本身一起改，插件没法把已经被边缘拒绝的请求拆开。下载不受限制。

**远程传输上限**：`remoteMaxBytes`，默认 `100000000`（100 MB，按 1000 进制）。超过它的上传会被插件代理直接拒绝并给出明确说明，而不是让 Cloudflare 边缘甩一个光秃秃的 413；「下载到手机」也不会传超过这个大小的文件。设为 `0` 表示不在插件侧限制。直接访问 `127.0.0.1` 永远不受这个限制影响。

Access 会话 24 小时过期，但重新认证是自动的。

Workers VPC 还在 beta，对所有 Workers 套餐免费，接口可能变化。

还没配置时，插件会退回 quick 模式。每次启动分配一个随机地址，而且不能挂 Access，只适合临时试用。

## 卸载

1. 在 Plugins 里禁用或移除插件。
2. 删除 `~/.dsh/cf-access/` 目录。
3. 到 Cloudflare 后台删除 Worker `dsh-gateway`、VPC 服务 `dsh-origin`、隧道 `dsh-vpc` 和 Access 应用。

## 许可证

MIT
