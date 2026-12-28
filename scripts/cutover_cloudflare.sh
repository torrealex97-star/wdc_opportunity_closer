#!/usr/bin/env bash
# Lo que solo puede hacer el propietario para sacar los recolectores de Vercel: crea las dos claves, las carga en Cloudflare y GitHub
# sin mostrarlas y lanza las pruebas desde la rama. Requisitos: Node, `gh auth login`, `npx wrangler login` y openssl.
# Uso: CLOUDFLARE_ACCOUNT_ID=<cuenta Women Digital Closers> bash scripts/cutover_cloudflare.sh
set -euo pipefail
REPO=torrealex97-star/wdc_opportunity_closer
BRANCH=chore/recolectores-a-cloudflare
: "${CLOUDFLARE_ACCOUNT_ID:?Falta CLOUDFLARE_ACCOUNT_ID (cuenta Women Digital Closers)}"
command -v openssl >/dev/null || { echo 'Falta openssl'; exit 1; }
gh auth status >/dev/null || { echo 'Ejecuta antes: gh auth login'; exit 1; }
npx --yes wrangler whoami >/dev/null || { echo 'Ejecuta antes: npx wrangler login'; exit 1; }

worker() { printf %s "$2" | npx --yes wrangler secret put "$1" --name "$3"; }
github() { printf %s "$2" | gh secret set "$1" -R "$REPO"; }

ingest=$(openssl rand -hex 32)
cron=$(openssl rand -hex 32)
worker INGEST_TOKEN "$ingest" closer-web
github CF_INGEST_TOKEN "$ingest"
# Los dos Workers seguidos: si CRON_SECRET no coincide, fallan los crons de Cloudflare.
worker CRON_SECRET "$cron" closer-web
worker CRON_SECRET "$cron" closer-cron
github CF_CRON_SECRET "$cron"
unset ingest cron
echo 'Claves cargadas.'

read -r -p '¿Lanzar las pruebas? Envían borradores reales y la recogida puede gastar saldo de proveedores [s/N] ' r
[ "$r" = s ] || exit 0
gh workflow run boards-collect.yml -R "$REPO" --ref "$BRANCH" -f dry_run=0 -f only=greenhouse
gh workflow run web-collect.yml -R "$REPO" --ref "$BRANCH"
echo "Lanzadas. Resultado en un par de minutos: https://github.com/$REPO/actions?query=branch%3A$BRANCH"
