<div align="center">

# 🎵 OpenMusic

**Create a music room to queue, listen, and chat together with friends in real time**

NetEase Cloud Music / QQ Music / Qishui / Kugou · Real-Time Sync · AI Assistant · Web / Android / Windows

<p>
  <a href="README.md">简体中文</a> &nbsp;·&nbsp; <b>English</b>
</p>

<p>
  <img src="https://img.shields.io/github/v/release/qq01-hub/openmusic?style=flat-square&color=5b6ef5&label=Release" alt="Release" />
  <img src="https://img.shields.io/github/stars/qq01-hub/openmusic?style=flat-square&color=f59e0b&label=Stars" alt="Stars" />
  <img src="https://img.shields.io/docker/pulls/w3126197382/openmusic?style=flat-square&color=2496ed&logo=docker&logoColor=white&label=Docker%20Pulls" alt="Docker Pulls" />
  <img src="https://img.shields.io/badge/Node.js-%3E%3D20%20%3C25-339933?style=flat-square&logo=node.js&logoColor=white" alt="Node.js >=20 <25" />
  <img src="https://img.shields.io/badge/Deploy-Docker%20%7C%20Baota%20%7C%20PM2-ff6b6b?style=flat-square" alt="Deploy" />
  <img src="https://img.shields.io/badge/License-MIT-0ea5e9?style=flat-square" alt="License" />
  <a href="https://leaflow.net/"><img src="https://leaflow.net/badges/sponsored-en-light.svg" alt="Sponsored by Leaflow" height="20" /></a>
  <a href="https://www.qiniu.com/" title="Qiniu Cloud · Cloud Service Sponsor"><img src="https://www.qiniu.com/_v2/images/brand/qiniu-logo.svg" alt="Sponsored by Qiniu Cloud" height="22" /></a>
  <a href="https://router.xiu.ai/" title="XiuAI · AI Model API Sponsor"><picture><source media="(prefers-color-scheme: dark)" srcset="https://xiu.ai/brand/files/xiuai-logo-on-dark.svg" /><source media="(prefers-color-scheme: light)" srcset="https://xiu.ai/brand/files/xiuai-logo-on-light.svg" /><img src="https://xiu.ai/brand/files/xiuai-logo-on-light.svg" alt="Sponsored by XiuAI" height="20" /></picture></a>
</p>

<p>
  <a href="https://music.qqovo.cn/"><b>🌐 Live Demo (China)</b></a> &nbsp;·&nbsp;
  <a href="https://qqovo.top/"><b>🌏 Live Demo (Global)</b></a>
</p>

<p>
  <a href="#preview"><b>Preview</b></a> &nbsp;·&nbsp;
  <a href="#quick-start"><b>Quick Start</b></a> &nbsp;·&nbsp;
  <a href="#architecture"><b>Architecture</b></a> &nbsp;·&nbsp;
  <a href="#features"><b>Features</b></a> &nbsp;·&nbsp;
  <a href="#admin"><b>Admin Panel</b></a> &nbsp;·&nbsp;
  <a href="#clients"><b>Clients</b></a> &nbsp;·&nbsp;
  <a href="#docs"><b>Docs</b></a> &nbsp;·&nbsp;
  <a href="#community"><b>Community & Support</b></a>
</p>

</div>

---

<a id="preview"></a>

## 📸 Preview

<p align="center">
  <img src="docs/screenshots/home.png" alt="Home Lobby" width="94%" />
  <br/>
  <sub><b>Home Lobby</b> — Public Rooms · Random Match · Recently Visited · Trending Music</sub>
</p>

<table>
  <tr>
    <td align="center" width="50%">
      <img src="docs/screenshots/room.png" alt="Music Room Interface" width="100%" />
      <br/><sub><b>Music Room</b> — Synced Playback · Live Lyrics · Queue Interactions · Chat & AI Assistant</sub>
    </td>
    <td align="center" width="50%">
      <img src="docs/screenshots/admin.png" alt="Site Admin Panel" width="100%" />
      <br/><sub><b>Site Admin Panel</b> — Live Runtime Config · Risk & Audit · Online System Upgrade</sub>
    </td>
  </tr>
</table>

---

<a id="quick-start"></a>

## 🚀 One-Click Deployment

Run the single command below on a Linux server for a fully automated installation (at most a couple of `Y/N` prompts):

```bash
curl -fsSL https://raw.githubusercontent.com/qq01-hub/openmusic/main/install.sh -o install.sh && bash install.sh
```

**What the script handles automatically:**

- **Environment Setup**: Automatically installs and starts Docker if missing or stopped
- **Conflict Avoidance**: Automatically shifts ports or subnets if `4000` / `3000` or the default subnet is already in use
- **Music Source Pairing**: Generates random secrets with `600` permissions, starts OpenMusic + Redis + Meting, and pairs the API token automatically
- **Reverse Proxy Ready**: Generates a pre-configured `nginx-openmusic-docker.conf` with your actual ports once container health checks pass

**Three quick steps after installation:**

1. Follow the terminal `Y/N` prompts (enable loudness normalization, or temporarily expose the public port for IP-based preview)
2. Open the `/setup` wizard URL printed by the script (bound to localhost by default with a ready-to-copy SSH tunnel command, or `http://<server-ip>:<port>/setup` if public preview was selected)
3. Review the pre-filled setup form and save the randomly generated admin credentials; the service restarts automatically and is ready to play

> Default deployment directory: `/opt/openmusic`. When binding a production domain, reuse the auto-generated `nginx-openmusic-docker.conf`; see [Production Go-Live Guide](docs/DEPLOY.md#nginx-与-cdn-边缘缓存建议).

| Server Environment | Recommended Option | Notes |
|---|---|---|
| **Fresh Linux Server** | One-click `install.sh` above | Automatically launches OpenMusic + Redis + Meting (optional loudness) |
| **Baota / aaPanel** | [Baota Deployment Guide](deploy/DEPLOY-BAOTA.md) | One-click Docker integration with visual SSL / Nginx setup |
| **Custom Compose / External Meting** | [Manual Docker Compose](docs/DEPLOY.md#方式二docker-手动-compose) | Full control over Compose files, private networks, and external Meting |
| **Existing Node.js & Redis** | [Source + PM2 Deployment](docs/DEPLOY.md#方式三源码部署pm2) | `bash deploy/deploy.sh source` builds, supervises, and health-checks automatically |

<details>
<summary><b>Operations Commands, Online Upgrade & Source Deployment</b></summary>
<br/>

#### Docker Daily Operations

```bash
cd /opt/openmusic
docker compose -f docker-compose.full.yml ps
docker compose -f docker-compose.full.yml logs -f openmusic
```

Keep `-f docker-compose.loudness.yml` for the loudness edition, preserve the original Compose project name on existing deployments, and back up config/data before upgrading.

#### One-Click Online Upgrade in Admin Panel

Deployments connected to the updater service can check and apply updates directly under **Admin Panel → System Settings → System Upgrade** (pulls official images for Docker or release ZIPs for source deployments). See [System Upgrade Guide](docs/SYSTEM_UPGRADE.md) for setup and migration details.

#### Source Deployment (PM2)

```bash
git clone https://github.com/qq01-hub/openmusic.git && cd openmusic
bash deploy/deploy.sh source
```

#### Prerequisites

| Dependency | Required | Notes |
|------|:----:|------|
| Node.js | Source deploy | `>=20 <25` (see `engines.node` in `package.json`) |
| Redis | Required | Persists rooms, favorites, credentials, announcements, and bans |
| [Meting-API](https://github.com/qq01-hub/Meting-API) | Required | Search / playback / lyrics / covers / playlist parsing (bundled in Docker full stack) |
| Qiniu OSS | Optional | Image storage for room chat; configurable directly in the Admin Panel |

</details>

---

<a id="architecture"></a>

## 🏗️ Recommended Production Architecture

```mermaid
flowchart LR
    Client["Web / Android / Desktop"] --> CDN["CDN / EdgeOne (Optional)"]
    CDN --> Nginx["Nginx (HTTPS + Static client/dist)"]
    Nginx -->|"/api/* /socket.io/ Dynamic Routes"| Node["OpenMusic Node :4000"]
    Node --> Redis[("Redis (State / Favorites / Credentials)")]
    Node --> Meting["Meting-API :3000 (Loopback / Private Net)"]
    Meting -.-> Loudness["Loudness Sidecar :3100 (Optional)"]
```

Source deployments can serve `client/dist` directly via Nginx, while Docker deployments serve both UI and API from the container: [Source Nginx Example](deploy/nginx.conf.example) · [Docker HTTPS Reverse Proxy](docs/DEPLOY.md#docker-镜像上线-https) · [CDN Cache Reference](docs/DEPLOY.md#cdn-与-edgeone-边缘缓存速查)

---

<a id="features"></a>

## ✨ Core Features

### 🎧 Playback & Music Sources

| Feature | Description |
|------|------|
| **4-Platform Aggregation** | Search, stream, synced scrolling lyrics, and bilingual translations across **NetEase Cloud Music / QQ Music / Qishui / Kugou** |
| **Accounts & Personal Roaming** | Prefers room-bound accounts and falls back to the site shared VIP pool; supports personalized FM/roaming across all 4 platforms |
| **Per-Device Audio Quality** | Lossless / Hi-Res / Master tiers (subject to platform & SVIP settings), automatic downgrade on constrained devices, applied on track switch |
| **Real-Time Sync & Modes** | Millisecond-level progress sync; Sequential, Shuffle, Round-Robin, Favorites Shuffle, Single/List Repeat, and optional member playback controls |
| **Discovery & Playlist Import** | Built-in trending charts, curated playlists, and radio stations; bulk import via link/ID (up to 5,000 tracks), multi-playlist roaming, and favorites JSON import/export |
| **Queue & Safety Controls** | Drag-to-reorder, bump-to-next, clear queue, and hardware media-key accidental-skip guard |

### 🏠 Rooms, Permissions & Order

| Feature | Description |
|------|------|
| **Lobby & Sharing** | Public lobby, random room matching, password-protected rooms, permanent room applications, recently visited list, invite links & QR codes |
| **Room Customization** | Custom cover art, welcome announcements, theme colors, VIP tiers (badges / frames / welcome banners / confetti), and member region tags |
| **Roles & Delegation** | Owner transfer, room admins, temporary playback control when the owner is offline; new rooms inherit your last local queue & chat rules |
| **Fine-Grained Queue Rules** | Toggles for member queuing/bumping/playback control, request cooldown (10s–120s), per-user & queue caps, cross-platform blocked keywords, vote-to-skip, and auto-cleanup on leave |
| **Office Pure Mode** | One click hides animations & charts, masks images/stickers, and disguises the browser tab title and favicon |
| **Multi-Channel Accounts** | Email sign-up plus **Linux.do / GitHub / WeChat / QQ QR** login with cross-device favorites sync; admins can toggle anonymous access anytime |

### 💬 Live Chat, 🤖 AI Assistant & 🌌 Immersive Multi-Platform

| Module | Description |
|------|------|
| **Interactive Room Chat** | Stickers, image uploads, WeChat File Helper sticker collector & search, replies / `@` / `@all`, timed recall, mute/kick, and custom word filters |
| **Local Music Card Preview** | Share tracks from search or queue into chat; click a cover for **independent local preview** (with lyrics & seeking, without disturbing room playback, auto-returning when finished) |
| **AI Chat & Natural Controls** | `@` the AI assistant in chat with per-user isolated context for natural-language song search, queue queries, playback control, and interactive track confirmation cards |
| **AI Vision & Keyless Web Search** | Send playlist screenshots or album covers to recognize and queue songs; built-in [7-entry keyless web search](docs/ai-web-search.md), multi-model pool, and failover in Admin Panel |
| **Immersive Visuals & Clients** | 3D Galaxy / Sonic Terrain backgrounds and desktop stage lyrics; supports Web, Electron Windows Desktop (with taskbar lyrics), and Flutter Android App (lock-screen controls + floating lyrics) |

---

<a id="admin"></a>

## 🛡️ Site Admin Panel

The setup wizard generates a **random admin account** and a **random admin entry path** (not a fixed `/admin`), displayed once on the completion screen—please store them safely.

| Common Question | Quick Resolution |
|------|------|
| **Forgot the random path** | Check `entryPath` inside `server/adminConfig.json` (or `data/adminConfig.json` in Docker) |
| **Local quick-access shortcut** | After visiting the real admin URL once, your browser stores the path in `localStorage` and shows a local-only shield icon in the home header |

| Admin Module | Capabilities |
|------|------|
| **⚙️ Runtime Config (Hot Reload)** | Music sources & Meting, SVIP quality, shared VIP pool, OAuth / QR login, registration SMTP, Qiniu OSS, and SEO—saved online and applied immediately |
| **🤖 AI Model Management** | Global toggle, bot name, OpenAI-compatible text/vision model pools, rate limits, and connectivity tests (API keys encrypted server-side) |
| **🔒 Rooms & Security Governance** | Room search / dissolve / permanent approvals, nickname resets, site-wide IP/device bans, account risk control, global broadcasts, audit logs, and online upgrades |

> **OAuth Callback Tip**: When enabling Linux.do (`https://your-domain/api/auth/linuxdo/callback`) or GitHub (`https://your-domain/api/auth/github/callback`) under **Admin Panel → Runtime Config → Authentication**, make sure the `redirect_uri` scheme, domain, and path match identically on both the OAuth provider and OpenMusic.

---

<a id="clients"></a>

## 📱 Multi-Platform Client Builds

<details>
<summary><b>📦 Expand Android (Flutter) & Windows (Electron) Build Commands</b></summary>
<br/>

### Android App (Flutter WebView)

```powershell
cd mobile
flutter pub get
node scripts/build-flutter-apk.mjs --release --server-url=https://your-host
```

Outputs to `mobile/build/app/outputs/flutter-apk/app-release.apk` and automatically copies to `server/downloads/openmusic.apk`. See [`mobile/README.md`](mobile/README.md) and [`docs/MOBILE.md`](docs/MOBILE.md) for details.

### Windows Desktop App (Electron)

```powershell
npm run desktop:build
# Non-interactive build: $env:OPENMUSIC_DESKTOP_URL='https://music.example.com'; npm run desktop:build
```

</details>

---

## 🧱 Tech Stack

| Layer | Technologies |
|------|------|
| **Frontend** | React · Vite · TypeScript · Tailwind CSS · Socket.IO Client · Three.js / R3F |
| **Backend** | Node.js (`>=20 <25`) · Express · Socket.IO · Redis (Required) |
| **Mobile / Desktop** | Flutter · WebView · just_audio · audio_service · Electron |

---

<a id="docs"></a>

## 📖 Documentation & Common Commands

| Document | Scope (Chinese Docs) |
|------|------|
| [Full Deployment Guide](docs/DEPLOY.md) | Environment variables, Docker networking & migration, Nginx & CDN caching, backup/rollback, and API reference |
| [Baota Deployment Guide](deploy/DEPLOY-BAOTA.md) | Baota / aaPanel Docker Compose & Source PM2 deployment and troubleshooting |
| [Online System Upgrade](docs/SYSTEM_UPGRADE.md) | Admin Panel updater integration, Docker / ZIP upgrade flow, and rollback |
| [Nginx Config Example](deploy/nginx.conf.example) | General production reverse proxy template (full Baota template: [nginx.baota-optimized.conf.example](deploy/nginx.baota-optimized.conf.example)) |
| [AI Keyless Web Search](docs/ai-web-search.md) | 7-entry public web search architecture and configuration |
| [Immersive Stage Docs](docs/FOLIA_IMMERSIVE.md) | Desktop stage lyrics and immersive visual rendering architecture |
| [Lyrics & Translation](docs/lyrics-translation.md) | Lyrics loading, matching, and bilingual translation rules |
| [Mobile Documentation](docs/MOBILE.md) | Flutter project structure, WebView bridge contract, and local debugging |
| [AI Collaboration Guide](AGENTS.md) | Project boundaries, invariants, verification workflow, and restrictions |

```bash
npm run install:all   # Install dependencies for root, server, and client
npm run dev           # Start local dev servers (client :5173, server :4000)
npm run build         # Build frontend production bundle to client/dist
npm start             # Start production backend server
npm run package:build # Interactively assemble a release package
```

Health check endpoint: `GET /api/health`

---

<a id="community"></a>

## 👥 Community & ☕ Support

> ☁️ **Service Sponsors**:
> - [Qiniu Cloud](https://www.qiniu.com/) provides cloud service sponsorship for this project (object storage / CDN / LLM inference API vouchers).
> - [XiuAI](https://router.xiu.ai/) provides AI model API credit sponsorship for this project.

Join the OpenMusic QQ community group to share feedback and deployment tips, or buy the author a coffee to support ongoing maintenance.

<table>
  <tr>
    <th align="center" width="220">QQ Group</th>
    <th align="center" width="220">WeChat Sponsor</th>
    <th align="center" width="220">Alipay Sponsor</th>
  </tr>
  <tr>
    <td align="center" valign="middle">
      <img src="docs/community/qq.jpg" alt="OpenMusic QQ Group QR Code" height="180" />
    </td>
    <td align="center" valign="middle">
      <img src="docs/donate/wechat.png" alt="WeChat Sponsor QR Code" height="180" />
    </td>
    <td align="center" valign="middle">
      <img src="docs/donate/alipay.png" alt="Alipay Sponsor QR Code" height="180" />
    </td>
  </tr>
</table>

---

## 🙏 Acknowledgements & Links

| Project | Author | Contribution / Inspiration |
|------|------|------|
| [Mineradio](https://github.com/XxHuberrr/Mineradio) | [@XxHuberrr](https://github.com/XxHuberrr) | Galaxy particles, immersive glass aesthetics, stage lyrics, etc. |
| [folia-major](https://github.com/chthollyphile/folia-major) | [@chthollyphile](https://github.com/chthollyphile) | Immersive mode visual & interaction inspiration |
| [dafeiyu-pet](https://github.com/shenliuyu18/dafeiyu-pet) | [@shenliuyu18](https://github.com/shenliuyu18) | Desktop pet sprites, motion config, and interaction reference |
| [dsh-pet](https://github.com/PC2005-cloud/dsh-pet) | [@PC2005-cloud](https://github.com/PC2005-cloud) | Desktop pet animation and drag/launch/collision physics reference |

- **Community Partner**: [Linux.do](https://linux.do/) — A fresh, idealistic tech community

## ⚠️ Disclaimer & 📄 License

- **Disclaimer**: This project is for learning and technical exchange only. It does not store audio files; all music copyrights belong to their respective owners. Please comply with applicable laws and platform terms and do not use it for commercial purposes.
- **License**: [MIT License](LICENSE) — Free to use, modify, and distribute with copyright and license notices preserved.
