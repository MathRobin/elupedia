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
#   - sinon : sauvegarde de packages/admin/.next (sans cache), yarn install --immutable,
#     build de production, redémarrage du service, puis contrôle de /login.
# Échec du build, du redémarrage ou du contrôle : le commit est noté dans
# `.admin-deploy/failed`, l'ancien .next est restauré (Next vide .next au début d'un
# build : sans cela, le service servirait une version cassée), le service est redémarré
# sur l'ancienne version et le script sort en code 1. Un commit en échec n'est pas
# rebuildé à chaque passage (le DAG reste en échec, donc visible) tant que main n'avance pas.
# Un verrou (flock) empêche deux passages simultanés : un build plus long que le cron
# de 5 min ne déclenche pas un second build.
#
# Variables : ADMIN_SERVICE (défaut elupedia-admin), ADMIN_URL (défaut
# http://127.0.0.1:3001), ADMIN_DEPLOY_DIR (défaut <racine>/.admin-deploy, ignoré par git),
# ADMIN_HEALTH_TRIES (défaut 30 essais espacés de 2 s) ; les trois dernières servent aux tests.
# Prérequis (voir docs/INGESTION-SCHEDULE.md, « Admin en daemon ») : unité
# scripts/systemd/elupedia-admin.service installée, et règle sudoers
# scripts/systemd/elupedia-admin.sudoers pour que `sudo -n systemctl restart` passe.
# Pièges : pendant le build, .next est réécrit sous l'ancienne version, qui sert encore
# les requêtes : quelques erreurs sont possibles pendant la minute du build.
# Le chemin de node dans l'unité systemd est en dur : à mettre à jour après une montée de version.
set -euo pipefail

service="${ADMIN_SERVICE:-elupedia-admin}"
url="${ADMIN_URL:-http://127.0.0.1:3001}"
tries="${ADMIN_HEALTH_TRIES:-30}"

root="$(git rev-parse --show-toplevel 2>/dev/null)" || {
  echo "redeploy-admin : pas un dépôt git : $(pwd)" >&2
  exit 1
}
cd "$root"
state="${ADMIN_DEPLOY_DIR:-$root/.admin-deploy}"
mkdir -p "$state"

# Un seul passage à la fois.
exec 8>"$state/lock"
if ! flock -n 8; then
  echo "redeploy-admin : un autre passage est en cours, rien à faire"
  exit 0
fi

head="$(git rev-parse HEAD)"
short="$(git rev-parse --short HEAD)"
deployed="$(cat "$state/deployed" 2>/dev/null || true)"
failed="$(cat "$state/failed" 2>/dev/null || true)"

if [ "$head" = "$deployed" ]; then
  echo "redeploy-admin : à jour ($short)"
  exit 0
fi

if [ "$head" = "$failed" ]; then
  echo "redeploy-admin : le déploiement de $short a déjà échoué ; en attente d'un nouveau commit sur main." >&2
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

backup="$state/next-prev.tar"
rm -f "$backup"
have_backup=0
if [ -d packages/admin/.next ]; then
  tar -C packages/admin --exclude=.next/cache -cf "$backup" .next
  have_backup=1
fi

# Restaure l'ancien .next (s'il existe), note l'échec et sort en erreur.
fail() {
  echo "$head" >"$state/failed"
  echo "redeploy-admin : $1 sur $short" >&2
  if [ "$have_backup" = 1 ]; then
    rm -rf packages/admin/.next
    tar -C packages/admin -xf "$backup"
    echo "redeploy-admin : ancien .next restauré, redémarrage de $service sur l'ancienne version" >&2
    sudo -n systemctl restart "$service" || echo "redeploy-admin : redémarrage impossible, à faire à la main" >&2
  fi
  exit 1
}

echo "redeploy-admin : build de $short (déployé : ${deployed:0:7})"
{ yarn install --immutable && yarn --cwd packages/admin build; } || fail "build en échec"

sudo -n systemctl restart "$service" || fail "redémarrage de $service impossible"

# Le service doit répondre sur /login (page publique).
for _ in $(seq 1 "$tries"); do
  if curl -fsS --max-time 5 -o /dev/null "$url/login" 2>/dev/null; then
    echo "$head" >"$state/deployed"
    rm -f "$state/failed" "$backup"
    echo "redeploy-admin : $short en ligne ($service)"
    exit 0
  fi
  sleep 2
done
fail "$service ne répond pas sur $url/login après le redémarrage (journalctl -u $service)"
