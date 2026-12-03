# ArchiverVault

Standalone self-hosted web media archiving console combining priority-based plugin routing, extension-based file organization, cron scheduling, one-click `yt-dlp` / `gallery-dl` updates, and **Cookie-Editor JSON** authentication vaults in a single container.

## Features

- **Cookie-Editor JSON Vaults**: Import Cookie-Editor JSON exports with domain auto-matching, masked token storage, expiry monitoring, and automatic Netscape `cookies.txt` injection for `yt-dlp` and `gallery-dl`.
- **Priority Plugin Router**: Drag-and-drop priority routing (`yt-dlp`, `gallery-dl`, Social Snapshot, Wayback Mirror, and Universal Files Fallback with customizable extension-to-folder rules).
- **In-App Extractor Updates**: Check PyPI releases and upgrade `yt-dlp` and `gallery-dl` inside `/opt/venv` from Settings or Plugins without rebuilding the container.
- **Cron Scheduler & Live Console**: Recurring 5-field cron schedules, real-time SSE queue updates, server logs, and an integrated archive file browser with preview.

## Environment Variables

Copy `.env.example` to `.env` and adjust as needed:

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `3000` | HTTP server port inside the container or local dev |
| `HOSTNAME` | `0.0.0.0` | Bind host interface |
| `NODE_ENV` | `development` (`production` in Docker) | Runtime mode (`production` serves built `dist/`) |
| `ARCHIVER_DATA_DIR` | `./data` (`/data` in Docker) | Persistent database, logs, and Cookie-Editor vaults |
| `ARCHIVER_DOWNLOADS_DIR` | `./downloads` (`/downloads` in Docker) | Output folder for archived files (`DOWNLOAD_LOCATION` alias supported) |
| `PLUGINS_DIR` | `./plugins` (`/plugins` in Docker) | Plugins mount directory |
| `MAX_CONCURRENT_DOWNLOADS` | `10` | Maximum concurrent active download jobs (`1`–`20`) |
| `AUTO_UPDATE_EXTRACTORS` | `false` | Automatically upgrade `yt-dlp` and `gallery-dl` on startup when `true` |
| `DEFAULT_USER_AGENT` | Chrome 131 UA | Default User-Agent for direct HTTP archiving |
| `PUID` / `PGID` | `1000` / `1000` | Host UID/GID exported in Cosmos configurations |
| `COSMOS_PORT` | `3000` | Host port mapped to container port `3000` |
| `COSMOS_HOST_DATA_PATH` | `/cosmos-storage/snare/data` | Host bind mount for `/data` |
| `COSMOS_HOST_DOWNLOADS_PATH` | `/cosmos-storage/stash/data/snare` | Host bind mount for `/downloads` |
| `COSMOS_HOST_PLUGINS_PATH` | `/cosmos-storage/plugins` | Host bind mount for `/plugins` |
| `COSMOS_NETWORK` | `cosmos-app-default` | External Docker network used by Cosmos Cloud |
| `DISABLE_HMR` | `false` | Set `true` to disable Vite HMR in dev mode |

## Deploy on GitHub + Cosmos Cloud

1. Push this repository to GitHub on the `main` branch.
2. The included GitHub Actions workflow verifies the build and publishes `ghcr.io/buffonijulian/archivervault:latest`.
3. In GitHub **Packages → archivervault → Package settings**, set visibility to **Public** (or log into `ghcr.io` on your Cosmos host) so Cosmos Cloud can pull the image.
4. Copy `.env.example` to `.env` if customizing paths, and import `docker-compose.yml` (or the Cosmos JSON from Settings) in Cosmos Cloud.

## Local Development

```bash
cp .env.example .env
npm install
npm run dev
```
