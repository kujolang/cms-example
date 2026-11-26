#!/usr/bin/env bash
set -euo pipefail

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
COMMAND="${1:-dev}"

if [[ -z "${CMS_API_TOKEN:-}" && -f "${PROJECT_DIR}/.data/cms-api-token" ]]; then
  CMS_API_TOKEN="$(<"${PROJECT_DIR}/.data/cms-api-token")"
  export CMS_API_TOKEN
fi

export WRANGLER_LOG_PATH="${WRANGLER_LOG_PATH:-.wrangler/wrangler.log}"
cd "${PROJECT_DIR}"
VINEXT="${PROJECT_DIR}/node_modules/.bin/vinext"
if [[ ! -x "${VINEXT}" ]]; then
  printf '%s\n' 'Install the locked dependencies with npm ci first.' >&2
  exit 1
fi
if [[ "${COMMAND}" == "dev" ]]; then
  exec "${VINEXT}" dev --host 127.0.0.1 --port "${PORT:-3000}" --strictPort
fi
exec "${VINEXT}" "${COMMAND}"
