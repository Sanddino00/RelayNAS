#!/usr/bin/env bash
# RelayNAS One-Command TrueNAS SCALE Deploy & Zero-Data-Loss Upgrade Script
# App directory (default): /mnt/big/big/TruenasApps/ComDC
# Persistent data folder:  /mnt/big/big/TruenasApps/ComDC/data
# Usage: chmod +x deploy-truenas.sh && ./deploy-truenas.sh [APP_DIR]
#
# - Fresh install: starts 100% empty (claim the first Administrator account on first visit).
# - Upgrade: unzip the newer ZIP over /mnt/big/big/TruenasApps/ComDC (never delete the data/ folder;
#   the ZIP never contains data/ and .dockerignore excludes it from Docker builds), then re-run
#   ./deploy-truenas.sh. Existing SQLite DB, attachments, custom icons/reactions, and config/.env
#   inside data/ are preserved untouched.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_DIR="${1:-${RELAYNAS_APP_DIR:-/mnt/big/big/TruenasApps/ComDC}}"
APP_DIR="${APP_DIR%/}"

resolve_abs() {
  if command -v realpath >/dev/null 2>&1; then
    realpath -m "$1" 2>/dev/null || echo "$1"
  else
    echo "$1"
  fi
}

ABS_APP_DIR="$(resolve_abs "${APP_DIR}")"
ABS_DATA_DIR="${ABS_APP_DIR}/data"

echo "==> Ensuring persistent data folders exist under ${ABS_DATA_DIR}..."
mkdir -p "${ABS_DATA_DIR}" "${ABS_DATA_DIR}/db" "${ABS_DATA_DIR}/attachments" "${ABS_DATA_DIR}/attachments/icons" "${ABS_DATA_DIR}/attachments/reactions" "${ABS_DATA_DIR}/config"
# Ignore chmod errors on TrueNAS SMB datasets using strict NFSv4 ACLs
chmod 750 "${ABS_DATA_DIR}" "${ABS_DATA_DIR}/db" "${ABS_DATA_DIR}/attachments" "${ABS_DATA_DIR}/attachments/icons" "${ABS_DATA_DIR}/attachments/reactions" "${ABS_DATA_DIR}/config" 2>/dev/null || true

ENV_FILE="${ABS_DATA_DIR}/config/.env"
if [ -f "${ENV_FILE}" ]; then
  echo "==> Preserving existing persistent environment config at ${ENV_FILE}"
else
  echo "==> Creating initial persistent environment config at ${ENV_FILE}"
  cp "${SCRIPT_DIR}/.env.example" "${ENV_FILE}"
  chmod 600 "${ENV_FILE}" 2>/dev/null || true
fi

if [ -f "${ABS_DATA_DIR}/db/relaynas.sqlite" ]; then
  echo "==> Existing RelayNAS database detected at ${ABS_DATA_DIR}/db/relaynas.sqlite"
  echo "    Performing zero-data-loss in-place upgrade (schema migrates automatically on startup)..."
else
  echo "==> No existing database detected — initializing a fresh empty RelayNAS deployment."
  echo "    Visit the web UI after startup to claim the first Administrator account."
fi

export RELAYNAS_APP_DIR="${ABS_APP_DIR}"

echo "==> Building lightweight RelayNAS container image (relaynas:local, excluding data/ via .dockerignore)..."
docker build -t relaynas:local "${SCRIPT_DIR}"

if [ "${1:-}" = "--build-only" ] || [ "${2:-}" = "--build-only" ]; then
  echo ""
  echo "Image relaynas:local built successfully!"
  echo "Now paste docker-compose.truenas.yaml into TrueNAS Apps -> Discover -> Install via YAML and click Save."
  exit 0
fi

echo "==> Starting / updating RelayNAS container with persistent data mount..."
docker compose -f "${SCRIPT_DIR}/docker-compose.truenas.yaml" up -d --force-recreate --remove-orphans

PORT_VALUE="$(grep -E '^PORT=' "${ENV_FILE}" | tail -n 1 | cut -d'=' -f2- || true)"
PORT_VALUE="${PORT_VALUE:-3000}"

echo ""
echo "RelayNAS is running!"
echo "  Local URL:                        http://$(hostname -I | awk '{print $1}'):${PORT_VALUE}"
echo "  Cloudflare Tunnel target:         http://127.0.0.1:${PORT_VALUE}"
echo "  App directory:                    ${ABS_APP_DIR}"
echo "  Persistent data folder:           ${ABS_DATA_DIR}"
echo "  Database file (persistent):       ${ABS_DATA_DIR}/db/relaynas.sqlite"
echo "  Attachments folder (persistent):  ${ABS_DATA_DIR}/attachments"
echo "  Environment config (persistent):  ${ENV_FILE}"
echo ""
echo "To upgrade later without losing data: extract the newer ZIP into ${ABS_APP_DIR}"
echo "(leaving ${ABS_DATA_DIR} intact) and re-run: ./deploy-truenas.sh"
