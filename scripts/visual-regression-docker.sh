#!/bin/sh
# Régression visuelle (packages/e2e, tests/visual.spec.ts) dans l'image Playwright
# officielle, comme la CI : même rendu de police que les baselines (voir
# packages/e2e/README.md). Lancé chaque jour par le DAG
# dagu-dags/visual-regression.yaml ; la CI GitHub ne lance que les tests @cle.
#
# Usage : sh scripts/visual-regression-docker.sh [arguments de `playwright test`]
#   ex. sh scripts/visual-regression-docker.sh --grep @cle
# DATABASE_URL doit être dans l'environnement : le serveur du site en a besoin.
#
# Le conteneur tourne en root (comme la CI) ; le script rend ensuite les fichiers
# à l'utilisateur de l'hôte, sinon le prochain `yarn install` échoue.
set -eu

IMAGE=mcr.microsoft.com/playwright:v1.65.1-noble
ROOT=$(cd "$(dirname "$0")/.." && pwd)
OWNER="$(id -u):$(id -g)"

docker run --rm --ipc=host \
  -e DATABASE_URL \
  -e CI=1 \
  -e OWNER="$OWNER" \
  -v "$ROOT":/work -w /work \
  "$IMAGE" \
  sh -c '
    status=0
    node "$(sed -n "s/^yarnPath: //p" .yarnrc.yml)" install --immutable || status=$?
    if [ "$status" -eq 0 ]; then
      cd packages/e2e
      npx playwright install chromium && npx playwright test visual "$@" || status=$?
      cd /work
    fi
    chown -R "$OWNER" /work
    exit "$status"
  ' sh "$@"
