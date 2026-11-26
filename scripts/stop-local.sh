#!/usr/bin/env bash
set -euo pipefail

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

stop_owned_process() {
  local label="$1"
  local path="$2"
  local pid="" expected="" actual="" state=""
  if [[ ! -f "${path}" ]]; then
    printf '%s has no process recorded by this checkout.\n' "${label}"
    return 0
  fi
  if ! read -r pid expected < "${path}" || [[ ! "${pid}" =~ ^[1-9][0-9]{0,8}$ || "${pid}" == 1 || -z "${expected}" ]]; then
    printf '%s has no valid ownership record.\n' "${label}" >&2
    return 1
  fi

  actual="$(TZ=UTC LC_ALL=C ps -p "${pid}" -o lstart= | awk '{$1=$1; print}' || true)"
  if [[ "${actual}" != "${expected}" ]]; then
    printf '%s is no longer running under the recorded process ID.\n' "${label}"
    rm -- "${path}"
    return 0
  fi

  kill -TERM "${pid}"
  for _attempt in {1..20}; do
    state="$(ps -p "${pid}" -o stat= | awk '{$1=$1; print}' || true)"
    if [[ -z "${state}" || "${state}" == Z* ]]; then
      printf '%s stopped (PID %s).\n' "${label}" "${pid}"
      rm -- "${path}"
      return 0
    fi
    sleep 0.25
  done

  printf '%s did not stop cleanly (PID %s).\n' "${label}" "${pid}" >&2
  return 1
}

stop_owned_process "Frontend and Studio" "${PROJECT_DIR}/.data/cms-frontend.pid"
stop_owned_process "Backend" "${PROJECT_DIR}/.data/cms-backend.pid"
