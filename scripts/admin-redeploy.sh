#!/usr/bin/env bash
# Redéploie l'admin local (service systemd `elupedia-admin`, `next start` sur le
# port 3001) quand le checkout de Dagu a avancé. Étape `redeploy` du DAG
# dagu-dags/redeploy-admin.yaml, après l'étape `git-pull` (qui aligne le checkout
# sur origin/main) :
#   command: bash scripts/admin-redeploy.sh
#
# Déroulé : compare HEAD au dernier commit déployé (`.admin-deploy/deployed`).
#   - identique : rien à faire ;
#   - aucun fichier de l'admin ou de ses dépendances n'a changé (mêmes chemins que
#     l'ignoreCommand de packages/admin/vercel.json) : le commit est noté, sans rebuild ;
#   - sinon : yarn install --immutable, build de production, redémarrage du service,
#     puis contrôle de /login. Le service est redémarré seulement si le build a réussi ;
#     un build en échec laisse l'ancienne version en ligne.
# Un commit dont le build a échoué est noté dans `.admin-deploy/failed` : il n'est pas
# rebuildé à chaque passage (le DAG reste en échec, donc visible) tant que main n'avance pas.
#
# Variables : ADMIN_SERVICE (défaut elupedia-admin), ADMIN_URL (défaut
# http://127.0.0.1:3001), ADMIN_DEPLOY_DIR (défaut <racine>/.admin-deploy, ignoré par git).
# Prérequis (voir docs/INGESTION-SCHEDULE.md, « Admin en daemon ») : unité
# scripts/systemd/elupedia-admin.service installée, et règle sudoers
# scripts/systemd/elupedia-admin.sudoers pour que `sudo -n systemctl restart` passe.
# Pièges : le build écrase packages/admin/.next pendant que l'ancienne version sert encore
# les requêtes ; quelques erreurs sont possibles pendant la minute du build.
set -euo pipefail

service="${ADMIN_SERVICE:-elupedia-admin}"
url="${ADMIN_URL:-http://127.0.0.1:3001}"

root="$(git rev-parse --show-toplevel 2>/dev/null)" || {
  echo "redeploy-admin : pas un dépôt git : $(pwd)" >&2
  exit 1
}
cd "$root"
state="${ADMIN_DEPLOY_DIR:-$root/.admin-deploy}"
mkdir -p "$state"

head="$(git rev-parse HEAD)"
short="$(git rev-parse --short HEAD)"
deployed="$(cat "$state/deployed" 2>/dev/null || true)"
failed="$(cat "$state/failed" 2>/dev/null || true)"

if [ "$head" = "$deployed" ]; then
  echo "redeploy-admin : à jour ($short)"
  exit 0
fi

if [ "$head" = "$failed" ]; then
  echo "redeploy-admin : le build de $short a déjà échoué ; en attente d'un nouveau commit sur main." >&2
  exit 1
fi

# Chemins dont un changement impose un rebuild (idem packages/admin/vercel.json).
paths=(packages/admin packages/shared packages/shorts packages/ingest dagu-dags yarn.lock package.json)

if [ -n "$deployed" ] && git cat-file -e "$deployed^{commit}" 2>/dev/null \
  && [ -d packages/admin/.next ] \
  && git diff --quiet "$deployed" "$head" -- "${paths[@]}"; then
  echo "$head" >"$state/deployed"
  echo "redeploy-admin : $short ne touche pas l'admin, pas de rebuild"
  exit 0
fi

echo "redeploy-admin : build de $short (déployé : ${deployed:0:7})"
if ! { yarn install --immutable && yarn --cwd packages/admin build; }; then
  echo "$head" >"$state/failed"
  echo "redeploy-admin : build en échec sur $short, ancienne version conservée" >&2
  exit 1
fi
rm -f "$state/failed"

sudo -n systemctl restart "$service"

# Le service doit répondre sur /login (page publique) dans les 60 s.
for _ in $(seq 1 30); do
  if curl -fsS -o /dev/null "$url/login" 2>/dev/null; then
    echo "$head" >"$state/deployed"
    echo "redeploy-admin : $short en ligne ($service)"
    exit 0
  fi
  sleep 2
done
echo "redeploy-admin : $service ne répond pas sur $url/login après le redémarrage (journalctl -u $service)" >&2
exit 1
