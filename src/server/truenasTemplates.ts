import type { NasRuntimeConfig } from '../shared/types';

export const DEFAULT_TRUENAS_APP_DIR = '/mnt/big/big/TruenasApps/ComDC';
export const DEFAULT_TRUENAS_DATA_DIR = '/mnt/big/big/TruenasApps/ComDC/data';

export function resolveTrueNasDirs(config: NasRuntimeConfig): { appDir: string; dataDir: string } {
  const raw = (config.truenasDatasetPath || DEFAULT_TRUENAS_APP_DIR).trim().replace(/\/+$/, '');
  const appDir = (raw.replace(/\/data$/i, '') || DEFAULT_TRUENAS_APP_DIR).replace(/\/+$/, '');
  return {
    appDir,
    dataDir: `${appDir}/data`,
  };
}

export function shouldIncludePublicDeployEntry(entryName: string): boolean {
  const normalized = entryName.replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();
  const withoutPublicPrefix = normalized.startsWith('public/') ? normalized.slice('public/'.length) : normalized;
  if (!withoutPublicPrefix) return false;
  if (
    withoutPublicPrefix === 'assets/aistudio' ||
    withoutPublicPrefix.startsWith('assets/aistudio/') ||
    withoutPublicPrefix.endsWith('.ds_store') ||
    withoutPublicPrefix.endsWith('.db') ||
    withoutPublicPrefix.endsWith('.sqlite') ||
    withoutPublicPrefix.endsWith('.sqlite-wal') ||
    withoutPublicPrefix.endsWith('.sqlite-shm') ||
    withoutPublicPrefix.includes('.env')
  ) {
    return false;
  }
  return true;
}

export function generateDockerignore(): string {
  return `# RelayNAS Docker Build Ignore
# Keeps all runtime databases, compressed NAS attachments, and secrets strictly
# outside the Docker build context and container image so updates never lose data.
node_modules
dist
.git
.github
.playwright-cli
.aistudio
public/assets/aistudio
public/assets/aistudio/**
data
data/**
attachments
attachments/**
*.db
*.db-wal
*.db-shm
*.sqlite
*.sqlite-wal
*.sqlite-shm
.env
.env.*
!.env.example
*.zip
*.log
`;
}

export function generateTrueNasComposeYaml(config: NasRuntimeConfig): string {
  const { appDir, dataDir } = resolveTrueNasDirs(config);
  const port = config.hostPort || 3000;
  const tunnelUrl = config.cloudflareTunnelUrl || `http://TRUENAS_IP:${port}`;
  const turnUrls = config.turnUrls || `turn:turn.yourdomain.com:3478`;
  const turnRealm = config.turnRealm || 'relaynas.local';
  const turnUsername = config.turnUsername || 'relaynas';
  const turnSecret = config.turnCredential || '';

  const coturnBlock = config.turnEnabled
    ? `
  # Self-hosted TURN relay (coturn) for reliable WebRTC audio across strict NATs & Cloudflare Tunnel
  coturn:
    image: coturn/coturn:latest
    restart: unless-stopped
    network_mode: host
    command:
      - "-n"
      - "--log-file=stdout"
      - "--realm=${turnRealm}"
      - "--listening-port=3478"
      - "--min-port=49152"
      - "--max-port=49252"
      - "--lt-cred-mech"
      - "--user=${turnUsername}:${turnSecret || 'change-me-turn-secret'}"
      - "--no-multicast-peers"
`
    : '';

  return `# RelayNAS — TrueNAS SCALE Custom App / Install via YAML
# Step 1 (TrueNAS Shell): sudo docker build -t relaynas:local ${appDir}
# Step 2 (TrueNAS Apps -> Discover -> Install via YAML): paste this YAML and click Save.
# Persistent data lives in ${dataDir} (excluded from ZIPs & .dockerignore so updates never lose data).

services:
  relaynas:
    image: relaynas:local
    pull_policy: never
    restart: unless-stopped
    ports:
      - "${port}:3000"
    environment:
      NODE_ENV: "production"
      PORT: "3000"
      DATA_DIR: "/data"
      DB_PATH: "/data/db/relaynas.sqlite"
      ATTACHMENTS_DIR: "/data/attachments"
      BANDWIDTH_LIMIT_KBPS: "${config.bandwidthLimitKbps}"
      PER_CONNECTION_LIMIT_KBPS: "${config.perConnectionLimitKbps}"
      MEMORY_LIMIT_MB: "${config.memoryLimitMb}"
      GLOBAL_AUTO_DELETE_MINUTES: "${config.globalAutoDeleteMinutes ?? ''}"
      CLOUDFLARE_TUNNEL_URL: "${tunnelUrl}"
      TURN_ENABLED: "${config.turnEnabled ? 'true' : 'false'}"
      TURN_URLS: "${turnUrls}"
      TURN_USERNAME: "${turnUsername}"
      TURN_CREDENTIAL: "${turnSecret}"
      TURN_REALM: "${turnRealm}"
      ADMIN_PASSCODE: ""
    volumes:
      - "${dataDir}:/data"${
        config.memoryLimitMb > 0
          ? `
    deploy:
      resources:
        limits:
          memory: ${config.memoryLimitMb}M`
          : ''
      }
    healthcheck:
      test: ["CMD", "wget", "-qO-", "http://127.0.0.1:3000/api/health"]
      interval: 30s
      timeout: 5s
      retries: 3
${coturnBlock}`;
}

export function generateTrueNasAutoUpdateComposeYaml(config: NasRuntimeConfig): string {
  const { dataDir } = resolveTrueNasDirs(config);
  const port = config.hostPort || 3000;
  const tunnelUrl = config.cloudflareTunnelUrl || `http://TRUENAS_IP:${port}`;
  const turnUrls = config.turnUrls || `turn:turn.yourdomain.com:3478`;
  const turnRealm = config.turnRealm || 'relaynas.local';
  const turnUsername = config.turnUsername || 'relaynas';
  const turnSecret = config.turnCredential || '';
  const githubRepo = (config.githubRepo || 'Sanddino00/RelayNAS').trim() || 'Sanddino00/RelayNAS';
  const ghcrImage = `ghcr.io/${githubRepo.toLowerCase()}:latest`;
  const watchtowerEnabled = Boolean(config.autoUpdateWatchtower);

  const watchtowerLabelBlock = watchtowerEnabled
    ? `
    labels:
      com.centurylinklabs.watchtower.enable: "true"`
    : '';

  const watchtowerBlock = watchtowerEnabled
    ? `
  # Optional: automatically pulls & restarts RelayNAS when GitHub Actions publishes a new image
  watchtower:
    image: containrrr/watchtower:latest
    restart: unless-stopped
    volumes:
      - "/var/run/docker.sock:/var/run/docker.sock"
    environment:
      WATCHTOWER_CLEANUP: "true"
      WATCHTOWER_LABEL_ENABLE: "true"
      WATCHTOWER_POLL_INTERVAL: "300"
`
    : '';

  const coturnBlock = config.turnEnabled
    ? `
  # Self-hosted TURN relay (coturn) for reliable WebRTC audio across strict NATs & Cloudflare Tunnel
  coturn:
    image: coturn/coturn:latest
    restart: unless-stopped
    network_mode: host
    command:
      - "-n"
      - "--log-file=stdout"
      - "--realm=${turnRealm}"
      - "--listening-port=3478"
      - "--min-port=49152"
      - "--max-port=49252"
      - "--lt-cred-mech"
      - "--user=${turnUsername}:${turnSecret || 'change-me-turn-secret'}"
      - "--no-multicast-peers"
`
    : '';

  const headerComment = watchtowerEnabled
    ? `# RelayNAS — TrueNAS SCALE GitHub Container Registry YAML (With Optional Watchtower Auto-Updater)
# Paste this into TrueNAS -> Apps -> Discover -> Install via YAML (name: relaynas) and click Save.
# Persistent data stays untouched in ${dataDir} across every update.`
    : `# RelayNAS — TrueNAS SCALE GitHub Container Registry YAML (Manual Update via TrueNAS Apps Screen)
# Zero shell commands or manual ZIP downloads needed, and no automatic background restarts!
# 1. Paste into TrueNAS -> Apps -> Discover -> Install via YAML (name: relaynas) and click Save.
# 2. When a new GitHub build is ready, update manually in the TrueNAS Apps screen (click Update or Edit -> Save on relaynas).
# Persistent data stays untouched in ${dataDir} across every update.`;

  return `${headerComment}

services:
  relaynas:
    image: ${ghcrImage}
    pull_policy: always
    restart: unless-stopped${watchtowerLabelBlock}
    ports:
      - "${port}:3000"
    environment:
      NODE_ENV: "production"
      PORT: "3000"
      DATA_DIR: "/data"
      DB_PATH: "/data/db/relaynas.sqlite"
      ATTACHMENTS_DIR: "/data/attachments"
      BANDWIDTH_LIMIT_KBPS: "${config.bandwidthLimitKbps}"
      PER_CONNECTION_LIMIT_KBPS: "${config.perConnectionLimitKbps}"
      MEMORY_LIMIT_MB: "${config.memoryLimitMb}"
      GLOBAL_AUTO_DELETE_MINUTES: "${config.globalAutoDeleteMinutes ?? ''}"
      CLOUDFLARE_TUNNEL_URL: "${tunnelUrl}"
      GITHUB_REPO: "${githubRepo}"
      AUTO_UPDATE_WATCHTOWER: "${watchtowerEnabled ? 'true' : 'false'}"
      TURN_ENABLED: "${config.turnEnabled ? 'true' : 'false'}"
      TURN_URLS: "${turnUrls}"
      TURN_USERNAME: "${turnUsername}"
      TURN_CREDENTIAL: "${turnSecret}"
      TURN_REALM: "${turnRealm}"
      ADMIN_PASSCODE: ""
    volumes:
      - "${dataDir}:/data"${
        config.memoryLimitMb > 0
          ? `
    deploy:
      resources:
        limits:
          memory: ${config.memoryLimitMb}M`
          : ''
      }
    healthcheck:
      test: ["CMD", "wget", "-qO-", "http://127.0.0.1:3000/api/health"]
      interval: 30s
      timeout: 5s
      retries: 3
${watchtowerBlock}${coturnBlock}`;
}

export function generateDockerfile(): string {
  return `# Lightweight Alpine image for TrueNAS SCALE (zero native SQLite compilation needed on Node 22)
# NOTE: .dockerignore excludes data/, *.sqlite*, *.db, attachments/, and .env so runtime data
# is NEVER baked into this image and stays safely in external mounted host folders.
FROM node:22-alpine AS builder
WORKDIR /app
COPY package.json package-lock.json* ./
RUN if [ -f package-lock.json ]; then npm ci --legacy-peer-deps || npm install --legacy-peer-deps; else npm install --legacy-peer-deps; fi
COPY . .
RUN mkdir -p /app/public && npm run build

FROM node:22-alpine AS runner
WORKDIR /app
ARG RELAYNAS_BUILD_SHA=local
ARG RELAYNAS_BUILD_DATE=
ENV NODE_ENV=production
ENV PORT=3000
ENV DATA_DIR=/data
ENV DB_PATH=/data/db/relaynas.sqlite
ENV ATTACHMENTS_DIR=/data/attachments
ENV RELAYNAS_BUILD_SHA=\${RELAYNAS_BUILD_SHA}
ENV RELAYNAS_BUILD_DATE=\${RELAYNAS_BUILD_DATE}
COPY package.json package-lock.json* ./
RUN if [ -f package-lock.json ]; then npm ci --omit=dev --legacy-peer-deps || npm install --omit=dev --legacy-peer-deps; else npm install --omit=dev --legacy-peer-deps; fi
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/public ./public
COPY --from=builder /app/server.ts ./server.ts
COPY --from=builder /app/src ./src
COPY --from=builder /app/tsconfig.json ./tsconfig.json
RUN mkdir -p /data /data/db /data/attachments /data/attachments/icons /data/attachments/reactions
VOLUME ["/data"]
EXPOSE 3000
CMD ["./node_modules/.bin/tsx", "server.ts"]
`;
}

export function generateDeployScript(config: NasRuntimeConfig): string {
  const { appDir, dataDir } = resolveTrueNasDirs(config);
  const port = config.hostPort || 3000;

  return `#!/usr/bin/env bash
# RelayNAS One-Command TrueNAS SCALE Deploy & Zero-Data-Loss Upgrade Script
# App directory (default): ${appDir}
# Persistent data folder:  ${dataDir}
# Usage: chmod +x deploy-truenas.sh && ./deploy-truenas.sh [APP_DIR]
#
# - Fresh install: starts 100% empty (claim the first Administrator account on first visit).
# - Upgrade: unzip the newer ZIP over ${appDir} (never delete the data/ folder;
#   the ZIP never contains data/ and .dockerignore excludes it from Docker builds), then re-run
#   ./deploy-truenas.sh. Existing SQLite DB, attachments, custom icons/reactions, and config/.env
#   inside data/ are preserved untouched.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "\${BASH_SOURCE[0]}")" && pwd)"
APP_DIR="\${1:-\${RELAYNAS_APP_DIR:-${appDir}}}"
APP_DIR="\${APP_DIR%/}"

resolve_abs() {
  if command -v realpath >/dev/null 2>&1; then
    realpath -m "$1" 2>/dev/null || echo "$1"
  else
    echo "$1"
  fi
}

ABS_APP_DIR="$(resolve_abs "\${APP_DIR}")"
ABS_DATA_DIR="\${ABS_APP_DIR}/data"

echo "==> Ensuring persistent data folders exist under \${ABS_DATA_DIR}..."
mkdir -p "\${ABS_DATA_DIR}" "\${ABS_DATA_DIR}/db" "\${ABS_DATA_DIR}/attachments" "\${ABS_DATA_DIR}/attachments/icons" "\${ABS_DATA_DIR}/attachments/reactions" "\${ABS_DATA_DIR}/config"
# Ignore chmod errors on TrueNAS SMB datasets using strict NFSv4 ACLs
chmod 750 "\${ABS_DATA_DIR}" "\${ABS_DATA_DIR}/db" "\${ABS_DATA_DIR}/attachments" "\${ABS_DATA_DIR}/attachments/icons" "\${ABS_DATA_DIR}/attachments/reactions" "\${ABS_DATA_DIR}/config" 2>/dev/null || true

ENV_FILE="\${ABS_DATA_DIR}/config/.env"
if [ -f "\${ENV_FILE}" ]; then
  echo "==> Preserving existing persistent environment config at \${ENV_FILE}"
else
  echo "==> Creating initial persistent environment config at \${ENV_FILE}"
  cp "\${SCRIPT_DIR}/.env.example" "\${ENV_FILE}"
  chmod 600 "\${ENV_FILE}" 2>/dev/null || true
fi

if [ -f "\${ABS_DATA_DIR}/db/relaynas.sqlite" ]; then
  echo "==> Existing RelayNAS database detected at \${ABS_DATA_DIR}/db/relaynas.sqlite"
  echo "    Performing zero-data-loss in-place upgrade (schema migrates automatically on startup)..."
else
  echo "==> No existing database detected — initializing a fresh empty RelayNAS deployment."
  echo "    Visit the web UI after startup to claim the first Administrator account."
fi

export RELAYNAS_APP_DIR="\${ABS_APP_DIR}"

echo "==> Building lightweight RelayNAS container image (relaynas:local, excluding data/ via .dockerignore)..."
docker build -t relaynas:local "\${SCRIPT_DIR}"

if [ "\${1:-}" = "--build-only" ] || [ "\${2:-}" = "--build-only" ]; then
  echo ""
  echo "Image relaynas:local built successfully!"
  echo "Now paste docker-compose.truenas.yaml into TrueNAS Apps -> Discover -> Install via YAML and click Save."
  exit 0
fi

echo "==> Starting / updating RelayNAS container with persistent data mount..."
docker compose -f "\${SCRIPT_DIR}/docker-compose.truenas.yaml" up -d --force-recreate --remove-orphans

PORT_VALUE="\$(grep -E '^PORT=' "\${ENV_FILE}" | tail -n 1 | cut -d'=' -f2- || true)"
PORT_VALUE="\${PORT_VALUE:-${port}}"

echo ""
echo "RelayNAS is running!"
echo "  Local URL:                        http://\$(hostname -I | awk '{print \$1}'):\${PORT_VALUE}"
echo "  Cloudflare Tunnel target:         http://127.0.0.1:\${PORT_VALUE}"
echo "  App directory:                    \${ABS_APP_DIR}"
echo "  Persistent data folder:           \${ABS_DATA_DIR}"
echo "  Database file (persistent):       \${ABS_DATA_DIR}/db/relaynas.sqlite"
echo "  Attachments folder (persistent):  \${ABS_DATA_DIR}/attachments"
echo "  Environment config (persistent):  \${ENV_FILE}"
echo ""
echo "To upgrade later without losing data: extract the newer ZIP into \${ABS_APP_DIR}"
echo "(leaving \${ABS_DATA_DIR} intact) and re-run: ./deploy-truenas.sh"
`;
}

export function generateEnvTemplate(config: NasRuntimeConfig): string {
  const { appDir, dataDir } = resolveTrueNasDirs(config);
  return `# RelayNAS TrueNAS Environment Configuration
# Stored at ${dataDir}/config/.env so upgrades preserve your settings.
RELAYNAS_APP_DIR=${appDir}
TRUENAS_DATASET_PATH=${appDir}
PORT=${config.hostPort || 3000}
BANDWIDTH_LIMIT_KBPS=${config.bandwidthLimitKbps}
PER_CONNECTION_LIMIT_KBPS=${config.perConnectionLimitKbps}
MEMORY_LIMIT_MB=${config.memoryLimitMb}
GLOBAL_AUTO_DELETE_MINUTES=${config.globalAutoDeleteMinutes ?? ''}
CLOUDFLARE_TUNNEL_URL=${config.cloudflareTunnelUrl || `http://localhost:${config.hostPort || 3000}`}
TURN_ENABLED=${config.turnEnabled ? 'true' : 'false'}
TURN_URLS=${config.turnUrls || 'turn:turn.yourdomain.com:3478'}
TURN_USERNAME=${config.turnUsername || 'relaynas'}
RELAYNAS_TURN_SECRET=
TURN_REALM=${config.turnRealm || 'relaynas.local'}
ADMIN_PASSCODE=
`;
}

export function generateTrueNasReadme(config: NasRuntimeConfig): string {
  const { appDir, dataDir } = resolveTrueNasDirs(config);
  return `# RelayNAS — TrueNAS SCALE Deployment & Zero-Data-Loss Upgrades

## Folder Layout on TrueNAS
Everything lives inside a single directory: \`${appDir}\`
- **App directory (unzipped files)**: \`${appDir}\`
- **Data folder** (never included in the ZIP and ignored by \`.dockerignore\`): \`${dataDir}\`
  - \`${dataDir}/db/relaynas.sqlite\` — SQLite database (users, servers, encrypted messages, roles)
  - \`${dataDir}/attachments/\` — gzip-compressed attachments, custom icons (\`icons/\`), and custom reactions (\`reactions/\`)
  - \`${dataDir}/nas-config.json\` — saved runtime NAS & bandwidth configuration
  - \`${dataDir}/config/.env\` — persistent environment overrides & secrets

Neither the ZIP bundle nor the Docker image (\`.dockerignore\`) ever contains \`data/\` or runtime files.

## Fresh Empty Deployment (Choose Either Method)
1. Unzip this bundle into \`${appDir}\`:
   \`\`\`bash
   unzip -o relaynas-truenas-bundle.zip -d ${appDir}
   \`\`\`
2. Start RelayNAS using **either**:
   - **Option A — TrueNAS Web UI (Install via YAML)**:
     First build the local Docker image once in TrueNAS Shell:
     \`\`\`bash
     sudo docker build -t relaynas:local ${appDir}
     \`\`\`
     Then go to **Apps → Discover → Install via YAML**, name it \`relaynas\`, paste \`docker-compose.truenas.yaml\`, and click **Save**.
   - **Option B — One-Command TrueNAS Shell Deploy (No Apps UI needed)**:
     \`\`\`bash
     cd ${appDir} && sudo bash deploy-truenas.sh
     \`\`\`
3. Open RelayNAS in your browser to **claim the first Administrator account**. Fresh deployments start completely empty (no demo users or demo servers). From the Admin Console you can create member accounts, assign **User+** (can create servers) or **Admin**, and build your first server.

## Zero-Data-Loss Update (Upgrading to a Newer ZIP)
1. Replace only the app files in \`${appDir}\` — **never delete \`${dataDir}\`**. Because the ZIP never contains a \`data/\` folder, unzipping directly over \`${appDir}\` (or copying the new files over via SMB and choosing Replace) leaves \`${dataDir}\` completely untouched:
   \`\`\`bash
   # Optional: remove old app files while keeping data/ untouched
   find ${appDir} -mindepth 1 -maxdepth 1 ! -name 'data' -exec rm -rf {} +
   unzip -o relaynas-truenas-bundle.zip -d ${appDir}
   \`\`\`
2. Rebuild & restart:
   - **If using TrueNAS Apps UI**: run \`sudo docker build -t relaynas:local ${appDir}\` and restart the \`relaynas\` app in TrueNAS Apps.
   - **If using the Shell script**: run \`cd ${appDir} && sudo bash deploy-truenas.sh\`.
3. Your existing SQLite database, attachments, icons, reactions, and \`config/.env\` inside \`${dataDir}\` are preserved intact and schema updates migrate non-destructively on startup.

## Cloudflare Tunnel Setup
- Point your Cloudflare Tunnel public hostname (e.g. \`chat.yourdomain.com\`) to \`http://127.0.0.1:${config.hostPort || 3000}\`.
- Signed-in administrators can switch directly to the Admin Console from anywhere.
`;
}
