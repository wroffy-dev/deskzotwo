#!/usr/bin/env bash
# Every release, the first included:
#   the latest code → the image → the migrations (before the new code serves) → every service.
#   ./deploy.sh              from GitHub's main
#   ./deploy.sh --no-pull    what is checked out now
set -euo pipefail
cd "$(dirname "$0")"

[ -f .env ] || { echo "No .env here — run ./make-env.sh first." >&2; exit 1; }
grep -q '^ACME_EMAIL=.\+' .env || { echo "Set ACME_EMAIL in .env first." >&2; exit 1; }

if [ "${1:-}" != "--no-pull" ]; then
  git -C ../.. pull --ff-only
fi

# The CRM and the admin app on one VM (docker-compose.samevm.yml) share the deskzo-link network, which neither
# project owns: made here when missing — after Docker's networks are moved, say. Read whole before grep: grep -q
# stopping early would break the pipe, and pipefail would read that as "not there".
COMPOSE_CONFIG="$(docker compose config 2>/dev/null || true)"
if grep -q "deskzo-link" <<<"$COMPOSE_CONFIG"; then
  docker network inspect deskzo-link >/dev/null 2>&1 || { echo "── Making the deskzo-link network"; docker network create deskzo-link >/dev/null; }
fi

echo "── Building the image"
docker compose build app

echo "── The database"
docker compose up -d --wait postgres

echo "── Migrations: control plane, reference data, warm pool, then every workspace (runbook §3)"
docker compose run --rm ops npm run tenants:migrate

echo "── Starting"
# Routes to each workspace's own container are written here by the server's agent (Caddyfile, "import workspaces").
mkdir -p workspaces
docker compose up -d --remove-orphans app worker scheduler caddy
# Caddy reads its Caddyfile once: a changed one takes effect now. The workspaces' own containers run apart from
# this project (the agent's), so --remove-orphans leaves them alone; the agent moves each to the new image in turn.
docker compose exec -T caddy caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>&1 || docker compose restart caddy

docker image prune -f >/dev/null
docker compose ps
