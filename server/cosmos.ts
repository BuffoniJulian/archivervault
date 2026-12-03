import type { AppSettings } from '../src/types.ts';

export function generateCosmosDockerfile(): string {
  return `# Standalone ArchiverVault container for Cosmos Cloud & GitHub/GHCR
# Replaces Snare, snare-registry, and The-Archiver with one self-contained image
FROM node:22-bookworm-slim

ENV DEBIAN_FRONTEND=noninteractive \\
    PYTHONUNBUFFERED=1 \\
    PATH="/opt/venv/bin:$PATH" \\
    PORT=3000 \\
    HOSTNAME=0.0.0.0 \\
    NODE_ENV=production \\
    ARCHIVER_DATA_DIR=/data \\
    ARCHIVER_DOWNLOADS_DIR=/downloads \\
    PLUGINS_DIR=/plugins \\
    MAX_CONCURRENT_DOWNLOADS=10 \\
    AUTO_UPDATE_EXTRACTORS=false \\
    PUID=1000 \\
    PGID=1000

RUN apt-get update && apt-get install -y --no-install-recommends \\
    python3 python3-pip python3-venv ffmpeg ca-certificates curl \\
    && python3 -m venv /opt/venv \\
    && /opt/venv/bin/pip install --no-cache-dir --upgrade pip yt-dlp gallery-dl \\
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY package.json .npmrc* ./
RUN npm install --legacy-peer-deps
COPY . .
RUN npm run build

RUN mkdir -p /data /downloads /plugins

EXPOSE 3000
CMD ["npm", "start"]
`;
}

export function generateEnvFile(settings: AppSettings): string {
  const {
    hostDownloadsPath,
    hostDataPath,
    hostPluginsPath,
    networkName,
    containerPort,
    puid,
    pgid,
  } = settings.cosmos;

  return `# =============================================================================
# ArchiverVault Environment Configuration
# Copy this file to .env before running Docker Compose or local production mode.
# =============================================================================

# --- Server & Runtime ---
PORT=${containerPort}
HOSTNAME=0.0.0.0
NODE_ENV=production

# --- Storage Paths (inside container or local dev) ---
# Docker / Cosmos uses /data, /downloads, and /plugins mapped via volumes below.
ARCHIVER_DATA_DIR=/data
ARCHIVER_DOWNLOADS_DIR=/downloads
PLUGINS_DIR=/plugins

# --- Queue & Extractor Behavior ---
MAX_CONCURRENT_DOWNLOADS=${settings.maxConcurrentJobs}
AUTO_UPDATE_EXTRACTORS=${settings.autoUpdateExtractors ? 'true' : 'false'}
DEFAULT_USER_AGENT="${settings.defaultUserAgent}"

# --- Container Permissions (PUID / PGID) ---
PUID=${puid}
PGID=${pgid}

# --- Cosmos Cloud Host Bind Mounts & Network ---
COSMOS_PORT=${containerPort}
COSMOS_HOST_DATA_PATH=${hostDataPath}
COSMOS_HOST_DOWNLOADS_PATH=${hostDownloadsPath}
COSMOS_HOST_PLUGINS_PATH=${hostPluginsPath}
COSMOS_NETWORK=${networkName || 'cosmos-app-default'}
`;
}

export function generateCosmosCompose(settings: AppSettings): string {
  const {
    hostDownloadsPath,
    hostDataPath,
    hostPluginsPath,
    networkName,
    containerPort,
    puid,
    pgid,
  } = settings.cosmos;
  const net = networkName || 'cosmos-app-default';

  return `# Standalone ArchiverVault Stack for Cosmos Cloud
# Replaces Snare + snare-registry + The-Archiver in a single container
# Keeps your existing /cosmos-storage bind mounts and FileBrowser downloads folder

services:
  ArchiverVault:
    image: ghcr.io/buffonijulian/archivervault:latest
    # To build locally from source instead of pulling from GHCR, uncomment 'build: .':
    # build: .
    container_name: ArchiverVault
    restart: unless-stopped
    ports:
      - "\${COSMOS_PORT:-${containerPort}}:3000/tcp"
    environment:
      - PORT=3000
      - HOSTNAME=0.0.0.0
      - NODE_ENV=production
      - PUID=\${PUID:-${puid}}
      - PGID=\${PGID:-${pgid}}
      - ARCHIVER_DATA_DIR=/data
      - ARCHIVER_DOWNLOADS_DIR=/downloads
      - PLUGINS_DIR=/plugins
      - MAX_CONCURRENT_DOWNLOADS=\${MAX_CONCURRENT_DOWNLOADS:-${settings.maxConcurrentJobs}}
      - AUTO_UPDATE_EXTRACTORS=\${AUTO_UPDATE_EXTRACTORS:-${settings.autoUpdateExtractors ? 'true' : 'false'}}
    volumes:
      - \${COSMOS_HOST_DATA_PATH:-${hostDataPath}}:/data
      - \${COSMOS_HOST_DOWNLOADS_PATH:-${hostDownloadsPath}}:/downloads
      - \${COSMOS_HOST_PLUGINS_PATH:-${hostPluginsPath}}:/plugins
    networks:
      - \${COSMOS_NETWORK:-${net}}

networks:
  \${COSMOS_NETWORK:-${net}}:
    external: true
`;
}

export function generateCosmosJson(settings: AppSettings): string {
  const {
    hostDownloadsPath,
    hostDataPath,
    hostPluginsPath,
    networkName,
    containerPort,
    puid,
    pgid,
  } = settings.cosmos;
  const net = networkName || 'cosmos-app-default';

  const spec = {
    services: {
      ArchiverVault: {
        container_name: 'ArchiverVault',
        image: 'ghcr.io/buffonijulian/archivervault:latest',
        environment: [
          'PORT=3000',
          'HOSTNAME=0.0.0.0',
          'NODE_ENV=production',
          `PUID=${puid}`,
          `PGID=${pgid}`,
          'ARCHIVER_DATA_DIR=/data',
          'ARCHIVER_DOWNLOADS_DIR=/downloads',
          'PLUGINS_DIR=/plugins',
          `MAX_CONCURRENT_DOWNLOADS=${settings.maxConcurrentJobs}`,
          `AUTO_UPDATE_EXTRACTORS=${settings.autoUpdateExtractors ? 'true' : 'false'}`,
        ],
        ports: [`0.0.0.0:${containerPort}:3000/tcp`, `:::${containerPort}:3000/tcp`],
        volumes: [
          { Type: 'bind', Source: hostDataPath, Target: '/data' },
          { Type: 'bind', Source: hostDownloadsPath, Target: '/downloads' },
          { Type: 'bind', Source: hostPluginsPath, Target: '/plugins' },
        ],
        networks: { [net]: {} },
        restart: 'unless-stopped',
        network_mode: net,
      },
    },
  };

  return JSON.stringify(spec, null, 2);
}
