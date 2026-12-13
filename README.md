# CFCollab

A real-time collaborative Codeforces problem-solving workspace built with Next.js (App Router), TypeScript, Tailwind CSS, Monaco Editor + Yjs, Excalidraw, PeerJS WebRTC voice chat, Express, and Socket.IO.

---

## Features

- **Room Management:** Create an 8-character room or join via Room ID / invite URL with locally persisted Display Names.
- **Codeforces Problem Loader & Cloudflare Fallback:** Load problems by URL (`https://codeforces.com/contest/1900/problem/A` or `/problemset/problem/1900/A`) or shorthand (`1900A`, `1900/A`). Converts `$$$...$$$` delimiters for KaTeX math rendering. If Codeforces returns `403` (Cloudflare), opens a non-blocking Manual Entry modal, and exposes `POST /api/rooms/:roomId/problem` for companion Chrome extensions.
- **Real-Time Collaborative Editor:** Monaco Editor synced via `yjs` + `y-monaco` + `y-websocket` (`/yjs`) with live colored cursors and floating username labels. Supports C++ (GCC 17/20), Python 3, and Java with starter templates.
- **Copy & Submit to CF:** Copies the current solution to the clipboard and opens the problem's Codeforces submit page in a new tab.
- **Collaborative Whiteboard:** Embedded Excalidraw tab synced in real time over Socket.IO with version-based loop prevention.
- **Shared Test Cases, Code Runner & Diff Viewer:** Sample tests auto-populate on problem load; teammates can add/edit/delete custom tests in real time, run single or all tests via Piston (with a stubbed `Judge0Runner` behind `CodeRunner`), and inspect a side-by-side character-level Expected vs. Actual diff viewer.
- **Built-in WebRTC Voice Room:** Audio-only PeerJS mesh voice channel with Join/Leave, Mute/Unmute, participant pills, and Web Audio API `AnalyserNode` green speaking rings.

---

## Monorepo Structure

```text
.
├── package.json              # Root scripts using concurrently (`npm run dev`)
├── .env.example              # Environment variable template
├── client/                   # Next.js 15 App Router frontend
│   ├── app/
│   │   ├── page.tsx          # Landing page (Create / Join Room)
│   │   └── room/[roomId]/    # Collaborative room route
│   ├── components/
│   │   ├── RoomWorkspace.tsx
│   │   ├── TopNavbar.tsx
│   │   ├── CollaborativeEditor.tsx
│   │   ├── ProblemViewer.tsx
│   │   ├── MathHtml.tsx
│   │   ├── ManualProblemModal.tsx
│   │   ├── TestCasesPanel.tsx
│   │   ├── WhiteboardPane.tsx
│   │   └── VoiceControls.tsx
│   └── lib/constants.ts
└── server/                   # Node.js + Express + Socket.IO + y-websocket backend
    └── src/
        ├── index.ts
        ├── types.ts
        ├── store/RoomStore.ts
        ├── services/cfParser.ts
        ├── services/codeRunner.ts
        └── socket/registerSocketHandlers.ts
```

---

## Setup & Running Locally

### 1. Install dependencies

```bash
npm run install:all
```

### 2. Configure environment variables (optional)

Defaults work out of the box for local development. To customize ports or runner providers, copy `.env.example`:

```bash
cp .env.example server/.env
cp .env.example client/.env.local
```

Key environment variables:
- `PORT` (default `4000`)
- `CLIENT_ORIGIN` (default `http://localhost:3000`)
- `RUNNER_PROVIDER` (`piston` by default; `judge0` supported via `Judge0Runner`; `local` supported via `LocalRunner` using local `g++`/`python3`/`javac` when external runner APIs are unavailable)
- `PISTON_API_URL` (default `https://emkc.org/api/v2/piston/execute` — note: as of Feb 2026, Piston's public `emkc.org` execute endpoint requires whitelisting, so point `PISTON_API_URL` to a self-hosted Piston instance or set `RUNNER_PROVIDER=local` for local development)
- `NEXT_PUBLIC_API_URL` (default `http://localhost:4000`)
- `NEXT_PUBLIC_SOCKET_URL` (default `http://localhost:4000`)
- `NEXT_PUBLIC_YJS_WS_URL` (default `ws://localhost:4000/yjs`)

### 3. Run both client and server

```bash
npm run dev
```

- Frontend: `http://localhost:3000`
- Backend API & Socket.IO: `http://localhost:4000`
- Yjs WebSocket: `ws://localhost:4000/yjs`

### 4. Production build

```bash
npm run build
npm run start
```

---

## Companion Chrome Extension & Competitive Companion

Because Codeforces protects its HTML pages with Cloudflare and its official JSON API only returns metadata (title/rating/tags, not statements or tests), CFCollab includes three browser-friendly ways to import problems:

### 1. Built-in Chrome Extension (`/extension`) — 1-Click Full Statement & Tests
1. Open `chrome://extensions` in Chrome and enable **Developer mode**.
2. Click **Load unpacked** and select the `/extension` directory in this repo.
3. Open any Codeforces problem in Chrome, click **CFCollab Problem Importer**, enter your Room ID, and click **Send Problem to Room**.

### 2. Competitive Companion Webhook
Add `http://localhost:4000/api/rooms/<roomId>/companion` to Competitive Companion's custom URLs to import the problem title, limits, and all sample test cases.

### 3. Paste Page HTML or Direct JSON API
You can also paste the Codeforces page source (`View Page Source`) directly into the **Paste CF Page HTML** tab of the fallback modal, or push structured JSON to `POST /api/rooms/:roomId/problem`:

```http
POST /api/rooms/:roomId/problem
Content-Type: application/json

{
  "title": "A. Cover in Water",
  "contestId": "1900",
  "index": "A",
  "url": "https://codeforces.com/contest/1900/problem/A",
  "timeLimit": "1 second",
  "memoryLimit": "256 megabytes",
  "statementHtml": "<p>...</p>",
  "sampleTests": [
    { "input": "5\n3\n...\n", "expectedOutput": "2\n" }
  ],
  "source": "extension"
}
```

---

## Production Deployment (Single Linux VPS with Docker Compose + Caddy + Piston)

1. Point your domain's `A` record (`cfcollab.yourdomain.com`) to your Ubuntu/Debian VPS IP, and open ports `80` and `443`.
2. Create a root `.env` on the VPS:
   ```env
   SITE_ADDRESS=cfcollab.yourdomain.com
   CLIENT_ORIGIN=https://cfcollab.yourdomain.com
   ```
3. Build and start all services (`caddy`, `client`, `server`, `piston`):
   ```bash
   docker compose up -d --build
   ```
4. Install C++, Python, and Java runtimes into your self-hosted Piston container (required once, persisted in `piston_packages` volume):
   ```bash
   git clone https://github.com/engineer-man/piston.git /tmp/piston
   cd /tmp/piston/cli && npm install
   node index.js ppman install gcc python java
   ```
5. Verify `https://cfcollab.yourdomain.com` is live (Caddy provisions HTTPS automatically and proxies `/api/*`, `/socket.io/*`, and `/yjs/*` to `server:4000`).
6. If using the Chrome extension in production, add `"https://cfcollab.yourdomain.com/*"` to `host_permissions` in `extension/manifest.json` and update the server URL in the extension popup.

---

## Automated CI/CD (GitHub Actions + GHCR → EC2)

[.github/workflows/ci-cd.yml](.github/workflows/ci-cd.yml) runs on every push to `main`:
1. **CI (`ci`):** Typechecks and builds `server` and `client`.
2. **Build & Push (`build-and-push`):** Builds Docker images on GitHub runners and pushes `codex-server` and `codex-client` to GitHub Container Registry (`ghcr.io`)—so your EC2 instance never has to run heavy `next build` compiles.
3. **Deploy (`deploy`):** Pulls the prebuilt images on EC2 and restarts `client` and `server` cleanly (`docker compose up -d --no-build`).

### Required GitHub Repository Secrets
Add these under **GitHub Repo → Settings → Secrets and variables → Actions → New repository secret**:
* `EC2_HOST` — Your EC2 public IP or domain (e.g. `13.54.21.205`)
* `EC2_USER` — `ubuntu`
* `EC2_SSH_KEY` — Full contents of your `.pem` private key file (`cat ~/Downloads/Key_pair_codex.pem`)
