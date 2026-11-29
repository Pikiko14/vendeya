#!/usr/bin/env bash
# Despliegue unificado de VendeYa: a Railway o a un VPS propio.
#
#   bash infra/scripts/deploy-to.sh railway [--setup] [servicios…]
#   bash infra/scripts/deploy-to.sh vps [git-ref]
#
# VPS: si defines VPS_HOST (y opcionalmente VPS_USER, VPS_PORT, VPS_DIR) se conecta por SSH y
# ejecuta infra/scripts/deploy.sh allá; si no, lo ejecuta en esta máquina (estando en el VPS).
set -euo pipefail
cd "$(dirname "$0")/../.."
target="${1:-}"
shift || true

case "$target" in
  railway)
    exec bash infra/scripts/deploy-railway.sh "$@"
    ;;
  vps)
    ref="${1:-main}"
    [[ "$ref" =~ ^[A-Za-z0-9._/-]{1,100}$ ]] || { echo "✖ Referencia git inválida"; exit 1; }
    if [ -n "${VPS_HOST:-}" ]; then
      user="${VPS_USER:-vendeya}"
      port="${VPS_PORT:-22}"
      dir="${VPS_DIR:-/opt/vendeya}"
      [[ "$dir" =~ ^/[A-Za-z0-9._/-]+$ ]] || { echo "✖ VPS_DIR inválido"; exit 1; }
      echo "▶ Desplegando $ref en $user@$VPS_HOST:$dir"
      ssh -p "$port" -o StrictHostKeyChecking=accept-new "$user@$VPS_HOST" "cd '$dir' && bash infra/scripts/deploy.sh '$ref'"
    else
      exec bash infra/scripts/deploy.sh "$ref"
    fi
    ;;
  *)
    sed -n 2,9p "$0"
    exit 1
    ;;
esac
