# Standalone ArchiverVault container for Cosmos Cloud & GitHub/GHCR
# Replaces Snare, snare-registry, and The-Archiver with one self-contained image
FROM node:22-bookworm-slim

ENV DEBIAN_FRONTEND=noninteractive \
    PYTHONUNBUFFERED=1 \
    PATH="/opt/venv/bin:$PATH" \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    NODE_ENV=production \
    ARCHIVER_DATA_DIR=/data \
    ARCHIVER_DOWNLOADS_DIR=/downloads \
    PLUGINS_DIR=/plugins \
    MAX_CONCURRENT_DOWNLOADS=10 \
    AUTO_UPDATE_EXTRACTORS=false \
    PUID=1000 \
    PGID=1000

RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 python3-pip python3-venv ffmpeg ca-certificates curl \
    && python3 -m venv /opt/venv \
    && /opt/venv/bin/pip install --no-cache-dir --upgrade pip yt-dlp gallery-dl \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY package.json .npmrc* ./
RUN npm install --legacy-peer-deps
COPY . .
RUN npm run build

RUN mkdir -p /data /downloads /plugins

EXPOSE 3000
CMD ["npm", "start"]
