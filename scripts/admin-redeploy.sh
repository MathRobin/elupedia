#!/usr/bin/env bash
# Redéploie l'admin local (service systemd `elupedia-admin`, `next start` sur le
# port 3001) quand le checkout de Dagu a avancé. Étape `redeploy` du DAG
# dagu-dags/redeploy-admin.yaml, après l'étape `git-pull` (qui aligne le checkout
# sur origin/main). Ce DAG n'a pas de `schedule` : il ne tourne qu'au lancement manuel,
# et chaque lancement est un « passage » au sens de ce script. Le lancement vaut validation.
#   command: bash scripts/admin-redeploy.sh
#
# Déroulé : compare HEAD au dernier commit déployé (`.admin-deploy/deployed`).
#   - identique : rien à faire ;
#   - aucun fichier de l'admin ou de ses dépendances n'a changé (mêmes chemins que
#     l'ignoreCommand de packages/admin/vercel.json) : le commit est noté, sans rebuild ;
#   - sinon : sauvegarde de packages/admin/.next (sans cache), yarn install --immutable,
#     build de production, redémarrage du service, puis contrôle du service (voir plus bas).
# Échec du build, du redémarrage ou du contrôle : le commit est noté dans
# `.admin-deploy/failed`, l'ancien .next est restauré (Next vide .next au début d'un
# build : sans cela, le service servirait une version cassée), le service est redémarré
# sur l'ancienne version et le script sort en code 1. Un commit en échec n'est pas
# rebuildé tant que main n'avance pas : chaque lancement du DAG sort alors en code 1, sans
# build, et le DAG reste donc en échec, visible.
# Interruption par INT ou TERM reçu par le script (même par lui seul, le build tourne en
# arrière-plan et le trap n'attend pas sa fin) : le build est tué, même restauration (trap EXIT),
# sans noter `failed` ; le lancement suivant retente. Un timeout du DAG tue le script sans trap
# (constaté avec Dagu 2.18.1 : le groupe de processus est tué d'emblée, sans TERM
# interceptable) : la sauvegarde reste alors en place et `.next` peut être partiel. L'ancien
# .next n'est restauré, puis le service redémarré, qu'au lancement manuel suivant : sans cron,
# rien ne le fait avant. D'ici là le service tourne sur la version chargée en mémoire, mais un
# redémarrage de l'unité (reboot compris) démarrerait sur le .next partiel. Trois lancements
# interrompus sur le même commit (compteur `.admin-deploy/attempts`) le font noter en `failed`.
# L'archive est écrite dans un fichier temporaire puis renommée (jamais d'archive partielle),
# et extraite à part avant de remplacer .next : une sauvegarde illisible laisse .next tel quel sur
# le disque, sans redémarrage. Le .next courant n'est jamais supprimé avant que la sauvegarde soit
# en place : il est écarté par renommage (`.admin-deploy/next-ecarte`), puis rétabli si la mise en
# place échoue. Un `next-ecarte` laissé par un lancement précédent est renommé en
# `next-ecarte.<horodatage>` (jamais supprimé, et jamais nettoyé par le script : à supprimer à la
# main) et le lancement le signale. Si une restauration échoue, le script le dit (message précis),
# ne redémarre rien et garde la sauvegarde dans `.admin-deploy/next-prev.tar`.
# Un verrou (flock) empêche deux lancements simultanés (double clic sur « Lancer », deux
# déclenchements) : un second lancement pendant un build sort en code 0 sans rien faire.
#
# Contrôle après redémarrage (30 essais espacés de 2 s, tous doivent passer dans le même essai) :
#   1. `systemctl is-active` : l'unité est active (sans sudo) ;
#   2. le port (`ss -Hltnp`) est tenu par l'unité uniquement : tous les listeners (IPv4 et IPv6)
#      et tous les `pid=` de chaque ligne appartiennent à l'unité, c'est-à-dire au MainPID
#      (`systemctl show`) ou à un de ses descendants (`ps -o ppid=`), car next-server peut être
#      l'enfant du lanceur. Un autre processus sur le port (un next lancé à la main, y compris sur
#      [::1]) échoue ; une ligne sans PID visible (autre utilisateur) échoue aussi ;
#   3. `/login` répond.
# Le message d'échec dit lequel des trois a échoué.
# Variables : ADMIN_SERVICE (défaut elupedia-admin), ADMIN_URL (défaut
# http://127.0.0.1:3001), ADMIN_PORT (défaut 3001, doit correspondre à ADMIN_URL),
# ADMIN_DEPLOY_DIR (défaut <racine>/.admin-deploy, ignoré par git),
# ADMIN_HEALTH_TRIES (défaut 30 essais espacés de 2 s) ; ADMIN_SERVICE, ADMIN_DEPLOY_DIR et
# ADMIN_HEALTH_TRIES servent aussi aux tests.
# Dépendances : ss (iproute2) et ps, lus sans sudo, dans le PATH du DAG. `ss -p` ne donne le PID
# que des processus de même utilisateur (ici mathkr) : sans PID visible, le contrôle échoue.
# Prérequis (voir docs/INGESTION-SCHEDULE.md, « Admin en daemon ») : unité
# scripts/systemd/elupedia-admin.service installée, et règle sudoers
# scripts/systemd/elupedia-admin.sudoers pour que `sudo -n systemctl restart` passe.
# Les fichiers de scripts/systemd/ ne sont pas redéployés par ce script : un changement d'unité
# (ex. --hostname 127.0.0.1) demande une recopie à la main, daemon-reload et un redémarrage.
# Pièges : pendant le build, .next est réécrit sous l'ancienne version, qui sert encore
# les requêtes : quelques erreurs sont possibles pendant la minute du build. Sans .next au
# départ (premier déploiement), il n'y a rien à sauvegarder : un build interrompu laisse un
# .next partiel et rien n'est redémarré.
# Le chemin de node dans l'unité systemd est en dur : à mettre à jour après une montée de version.
set -euo pipefail

service="${ADMIN_SERVICE:-elupedia-admin}"
url="${ADMIN_URL:-http://127.0.0.1:3001}"
tries="${ADMIN_HEALTH_TRIES:-30}"
port="${ADMIN_PORT:-3001}"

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

backup="$state/next-prev.tar"
rm -f "$backup.tmp"

# Motif d'échec de restore_next, affiché par l'appelant.
restore_err=""
# Remet la sauvegarde en place. L'archive est extraite à part et vérifiée avant de toucher au
# .next courant : une archive illisible laisse donc .next intact (code 1, archive conservée).
# Le .next courant est écarté par renommage (`next-ecarte`) et supprimé seulement une fois la
# sauvegarde en place ; si la mise en place échoue, il est rétabli.
restore_next() {
  local tmp="$state/restore-tmp" ecarte="$state/next-ecarte" had_next=0 garde
  rm -rf "$tmp"
  # Un next-ecarte hérité d'un passage précédent (mise en place échouée) n'est jamais supprimé :
  # il est mis de côté sous un nom horodaté, puis signalé.
  if [ -e "$ecarte" ]; then
    garde="$ecarte.$(date +%Y%m%d-%H%M%S).$$"
    if ! mv "$ecarte" "$garde"; then
      restore_err="next-ecarte hérité non déplacé ($ecarte), .next laissé en place"
      return 1
    fi
    echo "redeploy-admin : copie précédente de .next conservée dans $garde (non nettoyée par le script : à supprimer à la main)"
  fi
  mkdir -p "$tmp"
  if ! { tar -C "$tmp" -xf "$backup" && [ -d "$tmp/.next" ]; }; then
    rm -rf "$tmp"
    restore_err="sauvegarde illisible ($backup) : le .next du disque (build du passage interrompu, partiel ou complet) n'est pas remplacé ; ce passage ne redémarre pas le service, qui tourne sur la version chargée en mémoire ou sur le build du disque s'il a déjà été relancé"
    return 1
  fi
  if [ -e packages/admin/.next ]; then
    had_next=1
    if ! mv packages/admin/.next "$ecarte"; then
      rm -rf "$tmp"
      restore_err=".next non écarté, .next laissé en place"
      return 1
    fi
  fi
  if mv "$tmp/.next" packages/admin/.next; then
    rm -rf "$tmp" "$ecarte"
    return 0
  fi
  rm -rf "$tmp"
  if [ "$had_next" = 1 ] && ! mv "$ecarte" packages/admin/.next; then
    restore_err="mise en place de la sauvegarde échouée et ancien .next non rétabli, il reste dans $ecarte"
    return 1
  fi
  if [ "$had_next" = 1 ]; then
    restore_err="mise en place de la sauvegarde échouée, .next laissé en place"
  else
    restore_err="mise en place de la sauvegarde échouée, aucun .next en place"
  fi
  return 1
}

# Sauvegarde laissée par un passage tué sans trap (timeout du DAG, SIGKILL) ou par une
# restauration échouée : le .next courant est peut-être partiel, la sauvegarde est le dernier
# état sain. On la remet en place avant tout, puis on relance le service dessus.
stale=0
if [ -f "$backup" ] && [ -f "$state/attempts" ] && [ -f "$state/deployed" ]; then
  read -r att_sha _ <"$state/attempts" || att_sha=""
  [ -n "$att_sha" ] && [ "$att_sha" = "$(cat "$state/deployed")" ] && stale=1
fi
if [ "$stale" = 1 ]; then
  # Passage tué entre la note `deployed` et la suppression de la sauvegarde : le déploiement
  # était terminé, la sauvegarde est périmée et ne doit surtout pas écraser le .next neuf.
  echo "redeploy-admin : déploiement déjà terminé, sauvegarde périmée supprimée"
  rm -f "$backup" "$state/attempts" "$state/failed"
elif [ -f "$backup" ]; then
  echo "redeploy-admin : un passage précédent a été interrompu, restauration de l'ancien .next"
  if restore_next; then
    rm -f "$backup"
    sudo -n systemctl restart "$service" 8>&- || echo "redeploy-admin : redémarrage impossible, à faire à la main" >&2
  else
    echo "redeploy-admin : restauration de .next impossible : $restore_err (sauvegarde : $backup)" >&2
    exit 1
  fi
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
  rm -f "$state/failed"
  echo "redeploy-admin : $short ne touche pas l'admin, pas de rebuild"
  exit 0
fi

# Compteur de tentatives par commit (un par lancement) : un build qui n'aboutit jamais
# (interrompu à chaque fois, par exemple par le timeout du DAG) ne doit pas relancer un build
# et un restart à chaque lancement sans fin.
attempts="$state/attempts"
prev_sha=""
prev_n=0
if [ -f "$attempts" ]; then read -r prev_sha prev_n <"$attempts" || true; fi
n=1
[ "$prev_sha" = "$head" ] && n=$((prev_n + 1))
if [ "$n" -gt 3 ]; then
  echo "$head" >"$state/failed"
  echo "redeploy-admin : 3 tentatives de $short interrompues, abandon jusqu'au prochain commit sur main." >&2
  exit 1
fi
echo "$head $n" >"$attempts"

have_backup=0
if [ -d packages/admin/.next ]; then
  # Archive écrite à côté puis renommée : une écriture interrompue (disque plein) ne laisse
  # jamais une archive partielle que le lancement suivant prendrait pour une sauvegarde.
  if tar -C packages/admin --exclude=.next/cache -cf "$backup.tmp" .next && mv "$backup.tmp" "$backup"; then
    have_backup=1
  else
    rm -f "$backup.tmp"
    echo "redeploy-admin : sauvegarde de .next impossible (disque plein ?), pas de build de $short" >&2
    exit 1
  fi
fi

# Restaure l'ancien .next et relance le service sur l'ancienne version, tant que le
# déploiement n'est pas terminé (échec, INT, TERM, timeout) : trap EXIT, code de sortie conservé.
# `if` plutôt que `&&` : un échec de restauration ne doit pas couper le message (set -e).
finished=0
build_pid=""
# Tue un processus et tous ses descendants (le build tourne en arrière-plan dans le même groupe).
killtree() {
  local child
  for child in $(pgrep -P "$1" 2>/dev/null || true); do killtree "$child"; done
  kill -KILL "$1" 2>/dev/null || true
}
restore() {
  [ "$finished" = 1 ] && return 0
  finished=1
  if [ -n "$build_pid" ]; then
    killtree "$build_pid"
    wait "$build_pid" 2>/dev/null || true
  fi
  [ "$have_backup" = 1 ] || return 0
  if restore_next; then
    rm -f "$backup"
    echo "redeploy-admin : ancien .next restauré, redémarrage de $service sur l'ancienne version" >&2
    sudo -n systemctl restart "$service" 8>&- || echo "redeploy-admin : redémarrage impossible, à faire à la main" >&2
  else
    echo "redeploy-admin : restauration de .next impossible : $restore_err (sauvegarde : $backup, à garder jusqu'à reprise à la main)" >&2
  fi
}
trap restore EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

# Note l'échec du commit et sort en erreur (le trap EXIT restaure).
fail() {
  echo "$head" >"$state/failed"
  echo "redeploy-admin : $1 sur $short" >&2
  exit 1
}

# `8>&-` : le verrou ne doit pas être hérité par yarn et ses enfants (un enfant qui survivrait
# au script garderait le verrou et bloquerait tous les passages suivants).
echo "redeploy-admin : build de $short (déployé : ${deployed:0:7})"
# Le build tourne en arrière-plan et le script l'attend avec `wait` : un TERM ou un INT reçu par
# le seul script déclenche le trap tout de suite (au premier plan, bash le différerait jusqu'à
# la fin du build) ; `restore` tue alors le build avant de remettre l'ancien .next.
{ yarn install --immutable && yarn --cwd packages/admin build; } 8>&- &
build_pid=$!
wait "$build_pid" || fail "build en échec"
build_pid=""

sudo -n systemctl restart "$service" 8>&- || fail "redémarrage de $service impossible"

# Motif du dernier contrôle en échec, affiché par `fail`.
check_fail=""

# Un PID doit appartenir à l'unité : MainPID, ou un de ses descendants (next-server peut être
# l'enfant du lanceur). Remonte la filiation depuis le PID. Renvoie 0 si elle atteint MainPID,
# 1 si elle n'y mène pas, 2 si `ps` n'a pas pu la lire (ps en échec ou processus disparu).
pid_in_unit() {
  local main="$1" pid="$2" ppid
  while [ "$pid" != "$main" ]; do
    if ! ppid="$(ps -o ppid= -p "$pid" 2>/dev/null | tr -d ' ')"; then
      return 2
    fi
    case "$ppid" in
      '') return 2 ;;
      0 | 1 | *[!0-9]*) return 1 ;;
    esac
    pid="$ppid"
  done
  return 0
}

# Le port doit être tenu uniquement par l'unité. Chaque listener de `ss` (IPv4 et IPv6 compris)
# est examiné, et chaque `pid=` de sa ligne : un PID hors de l'unité fait échouer. Une ligne sans
# PID visible (listener d'un autre utilisateur, ss -p ne montre que le même utilisateur) échoue
# avec un message à part. Il faut au moins un listener. Renvoie 1 avec le motif dans `check_fail`.
port_owned_by_unit() {
  local main="$1" listeners line pids pid n=0
  case "$main" in
    '' | 0 | *[!0-9]*)
      check_fail="unité $service sans processus principal (MainPID=$main)"
      return 1
      ;;
  esac
  # Échec de `ss` (absent du PATH ou en erreur) : motif propre, pas la liste vide.
  if ! listeners="$(ss -Hltnp "sport = :$port" 2>/dev/null)"; then
    check_fail="ss a échoué sur le port $port (ss absent ou en erreur)"
    return 1
  fi
  while IFS= read -r line; do
    [ -n "$line" ] || continue
    n=$((n + 1))
    pids="$(printf '%s\n' "$line" | grep -oE 'pid=[0-9]+' | cut -d= -f2 || true)"
    if [ -z "$pids" ]; then
      check_fail="port $port tenu par un processus sans PID visible (ss -p ne montre que les processus du même utilisateur)"
      return 1
    fi
    for pid in $pids; do
      rc=0
      pid_in_unit "$main" "$pid" || rc=$?
      if [ "$rc" = 2 ]; then
        check_fail="filiation du processus $pid illisible (ps a échoué ou processus disparu)"
        return 1
      fi
      if [ "$rc" != 0 ]; then
        check_fail="le port $port est tenu par le processus $pid, hors de l'unité $service"
        return 1
      fi
    done
  done <<<"$listeners"
  if [ "$n" = 0 ]; then
    check_fail="aucun processus à l'écoute sur le port $port (ss -p)"
    return 1
  fi
  return 0
}

# Contrôle du service après redémarrage : unité active, port tenu par l'unité, /login qui répond.
# Aucune commande sudo ici (`is-active` et `show` sont lisibles par l'utilisateur).
service_ok() {
  check_fail=""
  if ! systemctl is-active --quiet "$service"; then
    check_fail="unité $service non active"
    return 1
  fi
  port_owned_by_unit "$(systemctl show -p MainPID --value "$service" 2>/dev/null || true)" || return 1
  if ! curl -fsS --max-time 5 -o /dev/null "$url/login" 2>/dev/null; then
    check_fail="$url/login ne répond pas"
    return 1
  fi
  return 0
}

for _ in $(seq 1 "$tries"); do
  if service_ok; then
    # Ordre voulu : `finished` d'abord (un TERM ici ne doit plus restaurer), puis le commit noté,
    # puis la sauvegarde. Un passage tué entre les deux laisse une sauvegarde périmée à côté d'un
    # .next neuf : le démarrage suivant la reconnaît (`attempts` = `deployed`) et la supprime.
    # Tué avant la note, le lancement suivant restaure l'ancien .next puis rebuild, sans risque.
    finished=1
    echo "$head" >"$state/deployed"
    rm -f "$backup"
    rm -f "$state/failed" "$state/attempts"
    echo "redeploy-admin : $short en ligne ($service)"
    exit 0
  fi
  sleep 2
done
fail "contrôle de $service échoué après le redémarrage : $check_fail (journalctl -u $service)"
