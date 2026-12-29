# OpenMusic 部署文档

> **配置管理原则**：绝大多数业务配置（音源 / Meting、SVIP 音质、共享会员、OAuth、注册邮箱 SMTP、七牛 OSS、SEO、AI 模型池等）都在 **管理后台 → 运行时配置** 中在线修改并即时生效，无需手动改 `.env` 或重启服务；`.env` 仅用于启动前置条件、网络与安全引导

## 目录

- [部署方式怎么选](#部署方式怎么选)
- [快速开始](#快速开始)
- [前置依赖](#前置依赖)
- [环境变量](#环境变量)
- [Docker 部署细节](#docker-部署细节)
- [推荐架构（生产）](#推荐架构生产)
- [Nginx 与 CDN 边缘缓存建议](#nginx-与-cdn-边缘缓存建议)
- [构建与发版](#构建与发版)
- [HTTP API 速查](#http-api-速查)
- [媒体代理 502 排查](#媒体代理-502-排查)
- [Redis 容量与读写治理](#redis-容量与读写治理)

---

## 部署方式怎么选

| 方式 | 内置服务 | 适用场景 | 入口 |
|------|------|------|------|
| **Docker 一键脚本（推荐）** | OpenMusic + Redis + Meting（可选响度） | 新机器最快上手，自动生成密钥并配对 Meting Token | `install.sh` |
| **Docker 手动 Compose** | 全量版或精简版按需选择 | 需自定义 Compose / 内网子网 / 端口映射 | `docker-compose.full.yml` / `docker-compose.yml` |
| **宝塔面板** | Docker Compose 或 PM2 源码 | 习惯可视化面板管理 Nginx 与 SSL 证书 | [宝塔部署指南](../deploy/DEPLOY-BAOTA.md) |
| **源码 + PM2** | 需自行提供 Redis 与 Meting | 二次开发或已有现成 Node + Nginx 环境 | `bash deploy/deploy.sh source` |

---

## 快速开始

### 方式一：Docker 一键脚本（推荐）

在 Linux 服务器执行，全程只需按 `Y/N` 确认，安装器自动完成 Docker 安装/启动、空闲端口与子网避让、随机密钥生成、容器健康等待、Meting Token 配对与 Nginx 配置模板生成

```bash
curl -fsSL https://raw.githubusercontent.com/qq01-hub/openmusic/main/install.sh -o install.sh && bash install.sh
```

- 新部署默认位于 `/opt/openmusic`，可用 `OPENMUSIC_DEPLOY_DIR=/srv/openmusic bash install.sh` 指定目录
- 已有部署在原目录运行并保留原项目名、端口、Compose 文件、密钥和数据，更新前先备份
- 支持全无人值守：`OPENMUSIC_AUTO_YES=1 bash install.sh` 按安全默认选项自动运行，组合 `OPENMUSIC_ENABLE_LOUDNESS=y` 可启用响度均衡
- 首次部署可按 `Y/N` 选择是否直接监听公网端口（无域名快速用 IP 体验选 `y`，有域名配 Nginx 反代选默认 `N` 仅监听本机回环；Meting 管理后台始终锁定 `127.0.0.1`）
- 部署完成后会自动生成已填入实际端口的反代模板 `nginx-openmusic-docker.conf`，上线 HTTPS 时直接复用，并按脚本末尾给出的一行命令切换 `ALLOW_INSECURE_COOKIES=0`
- 默认回环模式下在本地电脑执行脚本给出的 SSH 隧道命令，打开 `http://localhost:4000/setup` 并确认预填配置（端口以实际输出为准）
- Docker 缺失或未启动时直接回车即可自动安装并拉起服务，手动安装可参考：[Docker Engine 安装指南](https://docs.docker.com/engine/install/)

### 方式二：Docker 手动 Compose

适合希望完全掌控目录结构与配置项的运维场景：

```bash
# 新部署使用独立宿主机目录；已有部署沿用原目录，迁移前先备份
mkdir -p /opt/openmusic
cd /opt/openmusic

# 下载 Compose 文件与环境变量模板
curl -fsSLO https://raw.githubusercontent.com/qq01-hub/openmusic/main/docker-compose.full.yml
curl -fsSLO https://raw.githubusercontent.com/qq01-hub/openmusic/main/.env.full.example

# 生成部署变量并填写全部空值；留空时 Compose 会拒绝启动
[ -f .env ] || (umask 077 && cp .env.full.example .env && chmod 600 .env)

# 准备持久化目录
mkdir -p data/downloads data/meting
config_files_repaired=0
for config_file in data/.env data/runtimeConfig.json data/adminConfig.json data/setup.lock; do
  if [ -d "$config_file" ]; then
    backup_path="${config_file}.directory-backup-$(date +%Y%m%d%H%M%S)-$$"
    mv -- "$config_file" "$backup_path"
    config_files_repaired=1
    echo "已将异常目录移至 $backup_path 并保留备份"
  fi
  if [ -e "$config_file" ] && [ ! -f "$config_file" ]; then
    echo "错误: $config_file 不是普通文件，无法安全自动修复" >&2
    exit 1
  fi
done
[ -f data/.env ] || (umask 077 && : > data/.env)
[ -f data/setup.lock ] || touch data/setup.lock
[ -f data/runtimeConfig.json ] || printf '{}\n' > data/runtimeConfig.json
[ -f data/adminConfig.json ] || printf '{}\n' > data/adminConfig.json

# 启动（全量版：Redis + Meting + OpenMusic）
if [ "$config_files_repaired" -eq 1 ]; then
  docker compose --env-file .env -f docker-compose.full.yml up -d --force-recreate
else
  docker compose --env-file .env -f docker-compose.full.yml up -d
fi
```

使用 SSH 隧道打开 `http://localhost:4000/setup`，或配置 HTTPS 后通过域名打开向导，完成后容器会自动重启

使用 `install.sh`，或运行 `deploy/deploy.sh docker-full` / `docker-loudness` 及对应更新命令时，脚本会通过 Meting 管理接口创建或复用名为 `OpenMusic joint deployment` 的 API Token，验证 Bearer 与 OpenMusic 签名后，将内置 Meting 地址和令牌写入 OpenMusic 加密运行配置，并重启 OpenMusic 使首次初始化的加密主密钥生效

首次部署会在宿主机 `data/.env` 中生成稳定的 `CLIENT_ID_SECRET`，安装向导继续沿用该密钥及内置音源令牌，其他音源和后台配置保留，重复部署不轮换专用令牌，备份时必须一起保留 `data/.env` 和 `data/runtimeConfig.json`

仅手动启动 Compose 不执行自动配对，需要在两端管理后台配置一致的 API Token；已有 Meting 修改过初始化管理员密码或启用双重验证，且尚无上述专用令牌时，自动创建可能失败，此时通过 Meting 后台创建令牌，再在 OpenMusic 后台填写，脚本不会重置管理员密码、关闭认证或改动 Cookie

Meting 管理后台仅绑定服务器的 `127.0.0.1:${METING_PORT:-3000}`，路径、用户名和首次初始化密码必须在 `.env` 中显式设置；远程管理时执行 `ssh -L 3000:127.0.0.1:3000 user@server`，再从本机浏览器访问，切勿直接开放该端口

> 从旧版全量 Compose 升级时，先按示例补齐根目录 `.env`，否则新版会安全失败而不启动；已有 `ROOM_CREDENTIAL_ENCRYPTION_KEY` 必须原样沿用，Meting 已有数据不会因再次声明初始化变量而被重置

> 不需要内置 Meting？下载 `docker-compose.yml` 代替
> 需要统一不同平台的音量基准？再下载 `docker-compose.loudness.yml`，并与全量版一起启动：
> `docker compose --env-file .env -f docker-compose.full.yml -f docker-compose.loudness.yml pull loudness && docker compose --env-file .env -f docker-compose.full.yml -f docker-compose.loudness.yml up -d`
> 更新：`docker compose --env-file .env -f docker-compose.full.yml pull && docker compose --env-file .env -f docker-compose.full.yml up -d`
> 宝塔用户：见 [宝塔部署指南](../deploy/DEPLOY-BAOTA.md)，可在 Docker 管理器里直接粘贴 Compose

### 方式三：源码部署（PM2）

```bash
git clone https://github.com/qq01-hub/openmusic.git && cd openmusic
# 自动检测/安装 Node.js 与可选本机 Redis、构建前端、PM2 托管并等待健康检查通过
bash deploy/deploy.sh source
```

完成后会自动在项目根目录生成填入当前路径与端口的 `nginx-openmusic-source.conf`，替换域名并配置证书即可直接上线

手动构建时，在仓库目录执行

```bash
npm run install:all
npm run build
npm start   # 默认监听 0.0.0.0:4000，配好 Nginx 反代后可在 server/.env 设 HOST=127.0.0.1
```

首次访问自动进入部署向导，填 Redis / Meting / 站点域名即可；向导自动生成密钥、管理员账号密码和 Nginx 配置片段

> 开发模式：`npm run dev`（前端 `:5173`，后端 `:4000`）

---

## 前置依赖

| 依赖 | 必填 | 说明 |
|------|:----:|------|
| **Node.js** | 源码部署 | `>=20 <25`（见根目录 `package.json` 的 `engines.node`） |
| **Redis** | 必需 | 房间、收藏、管理凭据、公告、封禁均只存 Redis |
| **[Meting-API](https://github.com/qq01-hub/Meting-API)** | 必填 | 网易 / QQ 搜索播放、歌词、封面、歌单导入；提供 Docker 镜像 |
| **Meting-API 响度辅助服务** | 可选 | 统一不同平台的 `gain` / `peak` 响度基准；不部署时仍可播放，但平台间音量可能不一致 |
| 七牛 OSS | 可选 | 聊天发图，管理后台填写 |

---
## 环境变量

向导会自动写入 `server/.env`，**业务配置优先用管理后台「运行时配置」**（Meting、账户邮件 SMTP、OAuth、七牛、歌词、空房 TTL 等），不必改文件；SMTP 密码会以加密形式保存在 `runtimeConfig.json`，生产环境须保留稳定的 `CLIENT_ID_SECRET`，否则保存的密码无法解密

进程级变量（详见 `server/.env.example`）：

| 变量 | 必填 | 说明 |
|------|:----:|------|
| `PORT` | | 默认 `4000` |
| `HOST` | 推荐（源码反代） | 监听地址，默认 `0.0.0.0`；宿主机 Nginx 反代源码部署建议设为 `127.0.0.1`，Docker 容器内切勿设为 `127.0.0.1` |
| `NODE_ENV` | 推荐 | 生产设为 `production` |
| `CLIENT_URL` | 生产必填 | 前端 Origin（https），多个用英文逗号分隔，规范主站写在最前 |
| `CLIENT_ID_SECRET` | 生产必填 | 设备身份与配置加密引导密钥，向导自动生成且必须稳定保存，不是向前端下发的登录私钥 |
| `TRUST_PROXY` | 推荐 | 反代后设为 `1`；仅当 TCP 对端在 `TRUSTED_PROXY_IPS` 中时才采信转发 IP 头 |
| `TRUSTED_PROXY_IPS` | 反代必填 | 逗号分隔的反向代理 TCP 地址；本机 Nginx 默认可用 `127.0.0.1,::1`，容器部署须填网关/代理地址 |
| `CLIENT_IP_HEADER` | 有 CDN | Cloudflare：`CF-Connecting-IP`；EdgeOne：`EO-Connecting-IP`，`iqp` 仅为旧版自定义回源头 |
| `ALLOW_INSECURE_COOKIES` | 首次 HTTP | 仅首次 IP / HTTP 调试可设为 `1`，HTTPS 上线后务必改为 `0` 强制 Secure Cookie |
| `REDIS_URL` | 必需 | Redis 连接串（或分项 `REDIS_HOST` 等） |

生产最小配置示例：

```env
PORT=4000
HOST=127.0.0.1
NODE_ENV=production
CLIENT_URL=https://music.example.com
CLIENT_ID_SECRET=换成一段长随机字符串
TRUST_PROXY=1
TRUSTED_PROXY_IPS=127.0.0.1,::1
REDIS_URL=redis://127.0.0.1:6379/0
```

Meting / 房间凭证密钥等由向导或管理后台配置。使用汽水音乐时，Meting 须包含 `qishui` provider；网易、QQ、汽水均优先房间绑定账号，否则走全站共享池。

普通用户访问令牌固定 3 天，refresh 凭证首次登录起 30 天绝对有效，均通过 HttpOnly Cookie 传递，原 `ACCOUNT_SESSION_TTL_SEC` 不再调整登录期限；API 签名模块（`apiSign`）与 `API_SIGN_REQUIRED` 开关已移除——客户端从未真正签名、服务端也从未校验，账户业务授权一律以 HttpOnly 会话 Cookie 与服务端会话校验为准；`ALLOW_INSECURE_HTTP_API` 不能开放匿名接口

微信扫码登录与 QQ 扫码登录复用后台接口盒子的 ID 和 API Key，在管理后台「系统设置 → 身份登录」分别开关；管理员扫码身份在账号设置中绑定，前台用户在账户与安全中绑定，新微信与原微信文件传输助手身份独立

自部署若不需要普通用户登录，可在管理后台「系统设置 → 身份登录」开启「允许匿名登录」并保存，默认关闭，保存后立即影响后续业务请求，无需修改 `.env` 或重启服务

开启后访客可直接创建和加入房间、点歌、播放及收藏，匿名收藏仍以 Redis 为权威存储，通过当前设备 HttpOnly Cookie 恢复；清除 Cookie 或换设备不会自动找回匿名身份，跨设备使用请登录账户，现有游客收藏与房间继续沿用账户登录迁移链路

匿名访问仍受房间权限、站点封禁、风控额度和异常访问验证约束，账户专属接口及管理员后台仍须登录；关闭开关后匿名 HTTP 业务请求立即被拒绝，已有 Socket 在下一次操作或最长 30 秒的会话检查时断开

发布时先升级并重启兼容服务端，再发布前端资源；旧客户端继续要求登录，新增 `anonymousAllowed` 响应字段不改变旧客户端认证语义，无 Redis 数据格式迁移，回退前先关闭开关，再恢复上一版配套服务端与前端

登录私钥由服务端生成并加密保存到 Redis，必须备份既有凭证加密主密钥、稳定的 `CLIENT_ID_SECRET`、运行时配置与 Redis，不能只备份公钥或在重启时重建已有密钥，Web 与服务端需配套升级，升级后旧账户会话需要重新登录

### EdgeOne 真实 IP 与风控统计

EdgeOne 默认通过 `EO-Connecting-IP` 传递与边缘节点建连的客户端地址，`iqp` 并非默认头
经 EdgeOne → Nginx → Node 回源时，Nginx 的 `$remote_addr` 通常是边缘节点地址，不能直接作为用户地址统计

在服务端启动配置中设置 `CLIENT_IP_HEADER=EO-Connecting-IP`，同时开启 `TRUST_PROXY=1`，将 Node 实际看到的 Nginx TCP 对端加入 `TRUSTED_PROXY_IPS`
该配置属于基础设施信任边界，当前管理后台不提供修改入口
Docker 部署填写实际网关或代理地址，不能直接照抄本机回环地址，也不要将所有地址设为可信

Nginx 的 HTTP API 和 `/socket.io/` 回源均需保留该请求头，若配置了请求头过滤则显式增加：

```nginx
proxy_set_header EO-Connecting-IP $http_eo_connecting_ip;
```

仅在源站入口限制为可信 EdgeOne 回源流量时启用 CDN 头，防止公网绕过 CDN 直连 Nginx 后伪造该头
普通无 CDN 部署保持 `CLIENT_IP_HEADER` 为空，服务端不会仅凭请求自带 CDN 头就信任它
旧站点已设置 `CLIENT_IP_HEADER=iqp` 时仍优先使用有效的 `iqp`，缺失或无效时兼容读取 `EO-Connecting-IP`

修改后执行 `nginx -t`，通过后重载 Nginx 并重启服务端，使用两个不同公网网络登录并重连房间，检查后台新增访问 IP 是否分别记录客户端地址
此前已经写入 Redis 的边缘节点 IP 无法反推真实用户，保留审计历史；最后一次错误记录超过 24 小时后不再计入滚动多 IP 评分，不应通过降低阈值或清空整库处理
无需数据迁移，回滚时恢复原服务端版本及代理配置并重启，观察新增访问记录和封面请求状态码

成功取链按账户和 IP 统计滚动 60 秒峰值，11～15 次加 10 分，16 次及以上加 20 分，缓存命中计入，失败和替代曲不计入，贡献分保留至当日结束；启用人机验证后，当前窗口达到 11 次才触发取链专项校验，沿用每日上限与冷却
更新后先重启服务端再更新网页资源，检查后台风险依据和今日请求排序；新增 `url-window:*` 窗口键 120 秒过期，日统计追加可选 `urlIpMinutePeak`，今日排序索引首次访问自动补齐，按北京时间日切换并保留 35 天，回滚旧服务端会忽略新增数据

官方说明：`https://cloud.tencent.com/document/product/1552/87654`

---

## Docker 部署细节

- 配置文件挂载到 Compose 所在目录的宿主机 `./data/`（`.env`、`runtimeConfig.json`、`adminConfig.json`、`setup.lock`、`downloads/`），新镜像一键部署对应 `/opt/openmusic/data/`；Meting 数据在其 `meting/` 子目录，容器重建不丢
- Docker 环境下向导自动预填 Redis / Meting，完成后自动重启
- 全量版的 Compose 变量来自仓库根目录 `.env`，应用运行配置仍写入 `./data/.env`，两者用途不同
- 首次通过 `http://服务器IP:4000` 部署时，标准版、全量版及响度叠加部署默认传入 `ALLOW_INSECURE_COOKIES=1`，允许后台与普通账户使用 HTTP 会话 Cookie，避免登录返回 200 后因浏览器拒收 Secure Cookie 而立刻 401
- `ALLOW_INSECURE_COOKIES` 属于启动时的 Cookie 传输策略，管理后台不提供修改入口，Docker 部署在 Compose 所读取的根目录 `.env` 中配置，不在 `data/.env` 中配置，否则会被容器环境覆盖
- HTTPS 上线后将根目录 `.env` 中的 `ALLOW_INSECURE_COOKIES` 改为 `0`，使用原部署的 Compose 参数执行 `up -d --force-recreate openmusic` 后重新登录，不能仅用 `restart` 更新容器环境变量；允许 HTTP 时，服务端识别为 HTTPS 的请求仍签发 Secure Cookie，反代需正确配置可信代理与 `X-Forwarded-Proto`
- 已部署的旧 Compose 如需立即恢复 HTTP 登录，在 `openmusic.environment` 中加入 `ALLOW_INSECURE_COOKIES: "1"`，使用原 Compose 参数重建 OpenMusic 容器即可，无需更新镜像或修改 Redis 数据；回滚时恢复原 Compose 与环境配置并重建，后台进程内会话会失效，需要重新登录
- 自定义端口：`OPENMUSIC_PORT=8080 docker compose --env-file .env -f docker-compose.full.yml up -d`
- 响度增强版：`docker compose --env-file .env -f docker-compose.full.yml -f docker-compose.loudness.yml pull loudness && docker compose --env-file .env -f docker-compose.full.yml -f docker-compose.loudness.yml up -d`；响度服务使用 GHCR `latest` 镜像并仅加入 Docker 内网
- 更新：`git pull && docker compose --env-file .env -f docker-compose.full.yml up -d --build`


### 容器互访与网络迁移

所有 Compose 服务明确加入同一个 `openmusic` 桥接网络，实际名称为 `<项目名>_openmusic`，IPAM 声明子网 `${OPENMUSIC_NETWORK_SUBNET:-172.30.80.0/24}`。不复用独立响度部署的 `openmusic-meting-api-audio-loudness_default` 网络，不固定容器 IP。

| 调用方 | Docker 内网地址 |
|---|---|
| OpenMusic → Redis | `redis://redis:6379/0` |
| OpenMusic → Meting | `http://meting-api:3000` |
| Meting → 响度服务 | `http://meting-api-audio-loudness:3100/analyze` |
| 响度服务 → Redis | `redis://redis:6379` |

`meting-api` 和 `meting-api-audio-loudness` 是同一网络中的显式别名，统一使用全称加端口；Compose 服务键仍保留 `meting` 和 `loudness`，原有日志、更新和依赖命令无需改名。旧短名仍兼容，已有后台保存的地址请在后台更新为表中的完整地址。

OpenMusic 请求层仅在启动环境同时提供 `DOCKER_REDIS_URL`，且 `DOCKER_METING_URL` 指向 `http://meting-api:3000` 或兼容的 `http://meting:3000` 时，允许这些可信服务别名使用 HTTP。其他非本机地址仍要求 HTTPS，不放行任意内网 IP、其他端口或响度服务。标准全量 Compose 已提供所需启动参数；联合部署脚本自动配对内置音源地址和 API Token，后续调整仍优先通过管理后台完成。更新请求层及自动配对代码需重新构建或更新 OpenMusic 镜像，仅修改 Compose 或后台地址不足以修复旧镜像

这些地址只用于容器间调用，不是浏览器播放地址。浏览器通过本站 `/api/meting` 搜索、取歌词和解析媒体；标准内部封面解析链接转换为本站接口，汽水包装链接转换为本站 `/api/qishui-source`。最终音频必须返回可公开访问的 CDN 地址；类似 `http://meting-api:3000/files/song.mp3` 的非标准内部直链会被清空并返回无可用链接，不能把 Docker 内网开放给浏览器，也不会放宽媒体代理的内网防护。自定义 Meting 实现应返回公网媒体直链或标准解析链接。

响度服务必须通过 `docker compose --env-file .env -f docker-compose.full.yml -f docker-compose.loudness.yml up -d` 与主服务一起部署；不要单独运行覆盖文件或让面板把它拆成另一个 Compose 项目。安装脚本支持 `OPENMUSIC_ENABLE_LOUDNESS=y`；管道方式安装时从终端读取交互，不读取脚本输入流。

若面板提示“网络创建时未指定子网，无法自定义 IP”，请取消手工指定 IP，使用本项目的新网络，而不是继续选择旧的独立响度默认网络。服务名 DNS 不依赖固定 IP；已有旧网络不会被安装脚本自动删除。以下步骤仅操作本项目，不删除其他项目网络：

1. 备份配置、`data/` 和 Redis 卷，保留原 Compose 项目名。检查 `docker network ls` 和宿主机路由，确认默认子网未重叠；必要时在部署目录 `.env` 设置 `OPENMUSIC_NETWORK_SUBNET=172.29.80.0/24`（只是示例，必须先确认未占用）。这是启动前基础设施配置，不是后台业务配置。
2. 新网络与旧默认网络名称不同，正常更新可直接 `up -d` 重建服务。若需更改已经创建的 `<项目名>_openmusic` 子网，先用相同项目名和完整 `-f` 参数执行 `down`（绝不能加 `-v`），再 `up -d`；Docker 不能直接修改现有网络子网。这会短暂停服，不清空持久化数据。
3. 面板编辑时所有相关服务都应保留 `<项目名>_openmusic` 网络，选择自动分配 IP，不移动到独立响度默认网络。独立响度旧实例验收前不要删除；新实例工作后再自行停用旧实例，避免混淆。
4. 已有后台配置优先于初始化默认值：在 OpenMusic 管理后台将 Meting 音源地址设为 `http://meting-api:3000`，在 Meting 后台“监测设置”将响度地址设为 `http://meting-api-audio-loudness:3100/analyze`。不要使用容器内的 `localhost` 指向其他服务，也不要仅改环境变量后假设旧后台配置已更新。
5. 用 `docker network inspect <项目名>_openmusic` 检查 `IPAM.Config` 和全部服务的接入状态，再验证搜索、播放和响度分析。若升级失败，恢复备份的 Compose 配置，用原项目名重建旧服务；不要删除 Redis 卷。

安装脚本在拉取镜像和启动前校验 Compose 配置，Docker 引擎不可访问时提前停止；启动使用 `up -d --wait --wait-timeout 180` 等待健康检查，随后配对并验证 API Token 与服务端签名，再检查 OpenMusic → Meting 的 HTTP 连通性，以及启用响度时 Meting → 响度服务的 `/healthz`。自动配对不能替代真实音乐源权限、Cookie、搜索和播放验收，任一步失败不会显示部署成功，不自动删除容器或数据

线上检查命令（Linux 服务器，在原部署目录执行；保留原 Compose 项目名，若原来用 `-p` 则仍需加入）：

```bash
compose=(docker compose --env-file .env -f docker-compose.full.yml -f docker-compose.loudness.yml)
"${compose[@]}" ps
# 每个服务都应包含同一个 <项目名>_openmusic 网络
for service in openmusic meting loudness redis; do
  container_id="$("${compose[@]}" ps -q "$service")"
  [ -n "$container_id" ] || { echo "缺少运行中的服务: $service"; continue; }
  docker inspect "$container_id" --format '{{.Name}} {{json .NetworkSettings.Networks}}'
done
"${compose[@]}" exec -T openmusic node -e 'fetch("http://meting-api:3000", {signal: AbortSignal.timeout(10000), redirect: "manual"}).then(r => { console.log("Meting HTTP", r.status); process.exit(r.status >= 500 ? 1 : 0); }).catch(e => { console.error(e.message); process.exit(1); })'
"${compose[@]}" exec -T meting node -e 'fetch("http://meting-api-audio-loudness:3100/healthz", {signal: AbortSignal.timeout(10000)}).then(r => { console.log("Loudness HTTP", r.status); process.exit(r.ok ? 0 : 1); }).catch(e => { console.error(e.message); process.exit(1); })'
"${compose[@]}" exec -T redis redis-cli ping
```

未启用响度时去掉第二个 `-f` 参数、`loudness` 和 Meting → 响度检查。另用 `docker network inspect <项目名>_openmusic` 核对子网。以上不能替代搜索、播放、Cookie/API Token、真实音频响度分析和宝塔编辑重建验收；脚本不会自动清理网络、修改已有容器固定 IP 或绕过面板校验。

### 持久化、备份与旧部署迁移

- 宿主机目录与容器内路径不是一回事：`./data/meting:/app/data` 左侧是宿主机目录，右侧才是容器路径。防丢数据靠挂载，不是改目录名字；宿主机 `/root/data` 若已挂载，也不会仅因删除容器而丢失。
- 删除、重建容器或 `docker compose down` 不会删除宿主机 `data/` 和 Redis 命名卷；`docker compose down -v` 会删除 Redis 卷，导致房间、收藏等数据丢失。不要删除数据目录或清理其 Redis 卷。
- 停服备份时保留部署目录 `.env`、整个 `data/`（包括隐藏文件、Meting Cookie 加密密钥）及 Redis 命名卷。仅备份 `data/` 不包含 Redis；先查 `docker inspect "$(docker compose --env-file .env -f docker-compose.full.yml ps -q redis)" --format '{{json .Mounts}}'` 确认实际卷名，再停服备份该卷。备份含凭据，需限制访问权限。
- 从 `/root` 等旧目录迁移到 `/opt/openmusic` 时，先记录原 Compose 项目名（`docker compose ls`）和 Redis 卷名，停止旧服务但不加 `-v`，备份后复制 Compose 文件、`.env` 和完整 `data/` 到未部署过的目标目录。不要覆盖已有部署；原数据与备份保留至验收完成。
- 更换目录会改变默认 Compose 项目名，可能创建空的 Redis 卷。迁移后的每条 Compose 命令必须使用 `-p <原项目名>`，保持原 Redis 卷关联；有响度服务时同时保留覆盖文件和对应 `-f` 参数。原有密钥必须原样沿用，不重新初始化。
- 启动后核对配置挂载路径、Redis 卷名、后台设置、收藏和 Meting Cookie；验证容器重建后仍保留。若失败，停止新目录的服务（不加 `-v`），回原目录用原项目名启动；不要同时运行新旧实例。
- 源码版 `deploy/deploy.sh` 仍在仓库目录创建 `data/`；新部署请将仓库克隆到 `/opt/openmusic` 等独立目录。宝塔示例使用 `/www/openmusic`，不要删除该宿主机目录。

### 备份与恢复（脚本）

`deploy/backup.sh` 把上述手工备份做成一条命令：打包部署目录 `.env`、整个 `data/`，并在 Redis 容器运行中先执行 `BGSAVE` 再整卷导出（含 AOF 目录），输出带时间戳的 `openmusic-backup-<时间>.tar.gz` 与同名 `.sha256` 校验文件，默认只保留最近 7 份（`OPENMUSIC_BACKUP_KEEP` 可改）：

```bash
OPENMUSIC_DEPLOY_DIR=/opt/openmusic bash deploy/backup.sh
# 输出目录可用 OPENMUSIC_BACKUP_DIR 覆盖；项目名非默认时同时传 COMPOSE_PROJECT_NAME
```

恢复步骤：

1. 校验归档：`sha256sum -c openmusic-backup-<时间>.tar.gz.sha256`。
2. 停服（不要带 `-v`）：`docker compose --env-file .env -f docker-compose.full.yml down`。
3. 解开归档，把 `.env` 与 `data/` 放回部署目录（属主与权限保持 600/700，`data/` 需可被容器内 node 用户写入，见下节）。
4. 恢复 Redis：先启动一次 redis 让卷存在，停掉后把 `redis/redis-data.tar` 解开到 `redis-data` 卷根目录（或用一次性容器 `docker run --rm -v <项目名>_redis-data:/data -v <备份目录>:/backup alpine tar -xf /backup/.../redis-data.tar -C /data`，归档路径按实际调整），再启动全部服务。
5. 启动后核对后台设置、收藏、房间与 Meting Cookie 是否完整；验收完成前保留原备份与旧目录，不要同时运行新旧实例。

Redis 容器未运行时脚本会跳过 Redis 备份并明确警告——那种备份不含房间、收藏与管理员凭据，不能用于整站恢复。

### 非 root 运行与数据目录权限

新装 Compose 通过 `user: "1000:1000"` 直接以非 root 用户运行主站，`updater` 以 root 访问 `docker.sock`。主站的配置文件与下载目录须可由 UID 1000 写入，`install.sh` 会自动处理，手动部署时可执行：

```bash
sudo chown -R 1000:1000 data
```

以 root 启动的存量主站在线升级后，镜像入口会尝试迁移挂载权限，再切换到 UID/GID 1000。新 updater 为共享目录和控制 socket 设置 GID 1000，权限分别为 0750 和 0660。Compose 保留附加组 0 以连接旧版 updater。若旧容器的能力限制阻止入口降权或迁移权限，可先在宿主机修正数据目录权限，再用新版 Compose 重建主站与 updater

### 回滚房间聊天存储格式

若要回退到只读取快照内嵌聊天的旧版服务端，先停止所有写入该 Redis 的 OpenMusic 实例并备份 Redis，再用当前版本运行 `node server/scripts/rollback-room-chat.mjs`。脚本读取环境变量或 `server/.env` 中的 Redis 连接配置，可重复执行。确认执行成功后启动旧版服务端。默认保留独立聊天列表，可加 `--delete-chat-keys` 随快照转换一并清理

---

## 推荐架构（生产）

| 层级 | 职责 |
|------|------|
| **Nginx** | 直出 `client/dist` 静态资源；仅首页、房间和后台入口回退；HTTPS |
| **Node `:4000`** | 仅承接 `/api/*`、`/socket.io/`、`/downloads/`、`/wx-proxy`、`/cgi-bin/`、SEO 文件 |

宿主机有 `client/dist` 时采用静态直出，纯 Docker 镜像安装由容器提供网页和接口

---

## Nginx 与 CDN 边缘缓存建议

以下示例适用于宿主机可读取 `client/dist` 的源码部署，向导完成页也可复制站点配置片段

- 宝塔完整版：[deploy/nginx.baota-optimized.conf.example](../deploy/nginx.baota-optimized.conf.example)
- 精简通用版：[deploy/nginx.conf.example](../deploy/nginx.conf.example)

### Docker 镜像上线 HTTPS

1. 将域名解析到你的入口，在 Nginx 或宝塔申请证书并启用 HTTPS
2. 直接复用安装器自动生成的 `nginx-openmusic-docker.conf`（已填入实际端口），或按以下示例在 HTTPS 站点 `server` 块内配置反向代理
3. 已通过隧道完成向导时核对 `data/.env` 的 `CLIENT_URL` 为正式 HTTPS 域名，在部署目录的 `.env` 中设置 `ALLOW_INSECURE_COOKIES=0`，再用原 Compose 参数重建 OpenMusic

```nginx
location / {
    proxy_pass http://127.0.0.1:4000;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection $openmusic_connection_upgrade;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $remote_addr;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_cache off;
    proxy_buffering off;
    proxy_read_timeout 300s;
    client_max_body_size 20m;
}
```

在 Nginx 的 `http` 块内定义升级变量，一套 Nginx 配置只定义一次

```nginx
map $http_upgrade $openmusic_connection_upgrade {
    default upgrade;
    ''      '';
}
```

在 `data/.env` 中设置 `TRUST_PROXY=1` 和 `TRUSTED_PROXY_IPS`，后者填写容器实际看到的代理 TCP 地址，然后执行 `nginx -t` 并重载

在原部署目录保留原项目名和所有覆盖文件，以下以全量版为例

```bash
docker compose --env-file .env -f docker-compose.full.yml up -d --force-recreate --wait openmusic
curl -fsS https://music.example.com/api/health
```

### Nginx 必配要点

1. **静态直出 + 回退**：`root` 指向 `client/dist`，未知路径保持 HTTP `404` 并回退到 `@openmusic_not_found`，仅动态入口与接口回源 Node
2. **WebSocket 与音频流**：`/socket.io/` 必须启用 WebSocket 升级与长超时；`/api/media-proxy` 必须写在 `/api/` 前面并关闭缓冲、关闭 gzip、透传 `Range` / `If-Range`
3. **长连接与安全头**：定义 `upstream openmusic_backend`（`keepalive 32` + `keepalive_timeout 60s`，略低于 Node `65s`）；通过 `proxy_hide_header` 避免 Nginx 与 Node 重复输出安全头；静态块仅写 `add_header Cache-Control`（不重复叠写 `expires`），同时补齐安全响应头
4. **上传大小与版本探测**：设置 `client_max_body_size 20m;` 避免封面/图片上传被默认 1MB 截断；`/version.json` 必须设为 `no-cache, must-revalidate`
5. **真实 IP 透传**：前置接入 CDN 时透传对应 `CLIENT_IP_HEADER`，并限制源站仅信任来自 CDN 的回源流量或校验自定义回源密钥头

### CDN 与 EdgeOne 边缘缓存速查

若在 Nginx 前方接入 EdgeOne / Cloudflare 等 CDN，建议按以下策略配置（避免误缓存动态接口或锁死旧资源）：

| 路径 / 类型 | 边缘缓存策略 | 浏览器缓存（Max-Age） | 关键注意点 |
|------|------|------|------|
| `/api/*`、`/socket.io/*`、`/wx-proxy/*`、`/cgi-bin/*`、`/version.json`、`/vendor/folia/stage.json`、`/room/*`、`/tv/*`、`index.html` | **不缓存**（NoCache） | 遵循源站 | 防止低优先级规则的 Max-Age 穿透覆写 |
| 公开封面（`/api/rooms/*/cover`、`/api/meting` 的封面请求） | 仅对源站显式声明为公开可缓存的响应启用共享缓存 | 遵循源站 | 保留完整查询参数作为缓存键，确认公开响应无会话 Cookie |
| `/assets/*`、`/vendor/folia/assets/*` | 遵循源站（`365d immutable`） | 遵循源站 | 保留源站 `immutable`，避免强覆写抹除 |
| `/qface/*`、`/desk-pet/*`、`/vendor/*`、图标与静态图片 | 遵循源站（7d / 30d） | 遵循源站 | 避免强锁 365 天导致无哈希资源无法更新 |
| `/downloads/*` | 成功下载短缓存（建议 1 小时）+ 分片回源 | 遵循源站 | 发布时刷新固定下载地址，错误响应避免长缓存 |
| 站点默认兜底（含 `/robots.txt`、`/sitemap.xml`、`/llms.txt`、`/llms-full.txt`、`/site.webmanifest`） | **遵循源站**（无缓存头不缓存） | 遵循源站 | 避免 HTML 入口误落入全站长缓存；公开页面 `/together`、`/compare`、`/guide`、`/download`、`/changelog` 同样遵循源站不长缓存 |

### AI 搜索引擎与 WAF / Bot 放行建议

为确保 ChatGPT Search、Perplexity、Claude、Google AI Overviews、豆包、Kimi、DeepSeek、元宝等 AI 检索器能够稳定读取公开页面与 `/llms.txt`、`/llms-full.txt`，接入 EdgeOne / Cloudflare / 宝塔 WAF 时建议检查：

1. **放行主流搜索引擎与 AI 检索爬虫**：对 `OAI-SearchBot`、`ChatGPT-User`、`GPTBot`、`PerplexityBot`、`Perplexity-User`、`Claude-SearchBot`、`Claude-User`、`ClaudeBot`、`Googlebot`、`Google-Extended`、`Applebot-Extended`、`bingbot`、`DuckAssistBot`、`Meta-ExternalAgent`、`MistralAI-User`、`Baiduspider`、`Bytespider`、`Sogou web spider`、`360Spider`、`YisouSpider`、`PetalBot` 访问公开页面（`/`、`/together`、`/compare`、`/guide`、`/download`、`/changelog`、`/robots.txt`、`/sitemap.xml`、`/llms.txt`、`/llms-full.txt`、`/.well-known/llms.txt`）关闭 JS 质询、人机验证码拦截与 AI 爬虫屏蔽规则。
2. **后台配置补齐与主动推送**：在 **管理后台 → 运行时配置 → 站点展示** 保存规范主域、各搜索引擎验证码、外部权威主页（`sameAs`）以及 **IndexNow Key**（推送 Bing / ChatGPT Search 索引）与 **百度普通收录 Token**。
3. **上线验收命令**（确认返回 `HTTP 200`、携带 `Link` 发现头且非 WAF 拦截页）：

```bash
curl -sI -A "OAI-SearchBot/1.0" https://你的域名/llms-full.txt
curl -sI -A "PerplexityBot/1.0" https://你的域名/compare
curl -sI -A "Claude-SearchBot/1.0" https://你的域名/llms.txt
curl -sI -A "Baiduspider/2.0" https://你的域名/together
```

宝塔详细步骤见 [deploy/DEPLOY-BAOTA.md](../deploy/DEPLOY-BAOTA.md)

---

## 构建与发版

```bash
npm run build              # 构建前端 → client/dist
npm run package:build      # 交互式录入更新说明，组装 release zip
```

- `forcePrompt: true` = 强制弹窗更新；`false` = 静默发版
- CDN 勿长期缓存 `index.html` 与 `/api/*`
- 管理后台的入口探测、会话和业务响应使用 `no-store`，服务端同时发送 `CDN-Cache-Control` 与 `Surrogate-Control` 禁用共享缓存，CDN 规则也应让 `/api/admin/*` 绕过缓存；已有错误缓存需要在 CDN 清理
- 后台写请求仍校验来源与管理员会话，来源与 Host 比较会规范化域名大小写及默认端口，非默认端口与跨站来源仍按原规则拒绝；若继续出现 403，先区分 JSON 中的来源拒绝、凭据错误、初始安全设置要求与 CDN 返回的 HTML 拦截页
- 发布此次后台来源与缓存修复需更新并重启 Node 服务，再发布前端资源；无新增配置、Redis 迁移或移动端桥接变更，重启后进程内管理员会话需重新登录，回滚使用上一版服务端及配套前端资源
- Windows 发版 zip 使用 .NET 文件流压缩，不再调用 `Compress-Archive`，压缩成功后才替换旧 zip，失败保留旧包，压缩包根目录结构保持不变
- 打包构建的 Node 堆上限为 1536 MiB，已有更低上限会保留，线程池最多 2 个线程，Gzip/Brotli 预压缩逐个执行，Brotli 使用质量 5，避免多任务最高质量压缩挤占系统内存，堆限制不等于整个进程的内存限制
- 打包前检查可用物理内存，不足 3 GiB 时直接停止，不强行启动构建，避免低内存环境持续换页或卡死

---

## HTTP API 速查

| 方法 | 路径 | 说明 |
|------|------|------|
| `GET` | `/api/health` | 健康检查 |
| `GET` | `/api/setup/status` | 是否需首次部署 |
| `GET` | `/api/app-version` | 前端版本与更新说明 |
| `GET` | `/api/rooms` | 房间列表 |
| `GET` | `/api/rooms/random-match` | 随机匹配一个无需密码、未锁定且有成员在线的公开活跃房间 |
| `POST` | `/api/rooms` | 创建房间 |
| `GET` | `/api/music/toplist/netease` | 网易云热歌榜 |
| `POST` | `/api/music/playlist/import` | 导入歌单 |
| `GET` | `/api/media-proxy?url=` | HTTP 媒体代理 |

WebSocket：`/socket.io`（与 HTTP 同端口）

## 媒体代理 502 排查

### 媒体代理性能与带宽

- 音频保持流式转发和背压，不等待整首歌曲下载，也不启用 CDN 或 Nginx 音频共享缓存；服务端内置多人共享同源代理音频池（磁盘临时目录上限 32 首 / 320MB + 流式下载期 2MB 内存滑动窗口，整曲落盘后常驻 Node 内存为 0MB），同一房间多人听同源代理歌曲或预取下一首时自动复用同一份上游流
- 歌曲代理直接连接 Node 上游流和客户端响应，省去 Node → Web → Node 流适配和中间缓冲复制，压缩响应仍使用流式解压
- `/api/media-proxy` 的 HEAD 请求向上游透传 HEAD，只返回媒体响应头，不通过 GET 下载整首歌曲；鉴权与限流沿用 GET 路由
- 客户端断开后取消仍在等待响应或传输中的单路直传上游请求，减少切歌、拖动进度和离开房间产生的无效下载
- 代理透传 `Range`、`If-Range`、响应范围及有效的 `Content-Length`，上游被解压时移除原始长度，避免压缩长度与输出字节数不符
- 上游返回 `416` 时直接保留该状态及合法的 `Content-Range: bytes */总长度`，不再去掉 Range 重新下载整首歌曲；Range 返回 `403` 时仍保留一次完整 GET 的兼容重试
- 成功返回的完整封面允许浏览器私有缓存最多 3600 秒（附带 `stale-while-revalidate=86400`），CDN 与共享代理仍禁止缓存
- 本次调整只需更新并重启 Node 服务，无新增环境变量、Redis 数据迁移或 Nginx 参数，已有 Nginx 仍需按示例关闭媒体缓冲，并透传 `Range`、`If-Range`
- 验收时分别观察首字节时间、拖动后的 `206` 与 `Content-Range`、多人同房播放时的 `X-OpenMusic-Proxy: shared|hit` 响应头，以及重复打开封面时的浏览器缓存命中
- 回滚时恢复上一版服务端并重启，已缓存的封面最多等待 3600 秒过期，共享音频临时文件随进程退出自动清理

### 错误原因

iPhone / iPad 的网页音量使用 Web Audio，外部音频经本站媒体代理读取，代理失败时需先核对服务端到音乐 CDN 的连通性

升级后，媒体代理失败响应保留原有 HTTP 状态和 `error`，追加可选 `code`，后台错误分析按以下原因显示新记录

| 错误码 | 含义 | 排查方向 |
|------|------|------|
| `MEDIA_DNS_FAILED` | 媒体代理域名解析失败 | 检查部署主机或容器内的 DNS |
| `MEDIA_CONNECT_FAILED` | 媒体代理连接上游失败 | 检查出站网络、路由和防火墙 |
| `MEDIA_TLS_FAILED` | 上游证书或 TLS 校验失败 | 检查服务器时间、CA 证书及上游证书，不关闭 HTTPS 校验 |
| `MEDIA_TIMEOUT` | 请求上游超时，包含 DNS 等待 | 检查解析耗时和 CDN 连通性 |
| `MEDIA_REDIRECT_FAILED` | 上游重定向失败 | 检查音源返回的播放地址是否有效 |
| `MEDIA_UPSTREAM_HTTP_ERROR` | 上游实际返回 HTTP 错误 | 结合原有 HTTP 状态确认上游拒绝或故障 |
| `MEDIA_STREAM_FAILED` | 读取上游响应失败 | 检查传输中断或响应损坏 |
| `MEDIA_PROXY_FAILED` | 其他代理失败 | 结合实际请求复现定位 |

旧的 `HTTP_502` 记录不能还原为细分原因，不能仅凭旧记录判断是 DNS、证书还是上游实际返回 502

发布时先更新并重启服务端，再发布前端资源，无新增配置、Redis 键或数据迁移，移动端桥接命令不变，回滚使用上一版配套服务端与前端资源

## Redis 容量与读写治理

本轮没有修改生产 Redis 的内存上限、淘汰策略或持久化参数，生产上线前备份 Redis 并在预发布验证命令权限与实际峰值负载，不应以自动淘汰账户、收藏或签名密钥来掩盖容量不足
