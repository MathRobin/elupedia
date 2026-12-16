#!/usr/bin/env bash
# Synchronise le checkout de Dagu (/usr/airporting/elupedia) sur origin/main avant
# chaque DAG. Étape « git-pull » de tous les dagu-dags/*.yaml :
#   command: bash scripts/dagu-git-pull.sh
#
# Règle (option A, ticket #490) : un fichier suivi modifié localement n'est
# restauré que s'il est identique à origin/main, dans l'arbre comme dans l'index.
# Tout autre fichier modifié (contenu, mode, suppression, renommage, ajout) arrête
# le script (code 1) avant toute modification, et le message nomme chaque fichier
# avec son motif. Jamais de `git reset --hard`, jamais de `git stash`.
# Hors option A stricte : un fichier NON suivi, présent localement et ajouté par
# origin/main, bloque le fast-forward ; il n'est pas restauré ni supprimé, le
# script échoue en le nommant.
#
# Déroulé : verrou flock, fetch de origin/main (sans FETCH_HEAD), refus si HEAD n'est
# pas un ancêtre d'origin/main (commits locaux, divergence), contrôle des fichiers
# modifiés, restauration des seuls fichiers identiques, merge --ff-only, vérification
# finale HEAD == origin/main.
#
# Appelé par : tous les dagu-dags/*.yaml (étape git-pull), lancé depuis la racine
# du dépôt (working_dir de base.yaml). Relancé à la main : même commande.
# Variables : ELUPEDIA_GIT_PULL_LOCK, chemin du verrou flock (défaut
# /tmp/elupedia-git-pull.lock) ; réglé par les tests seulement, ne pas le changer en prod.
# Pièges : le verrou est pris ici, ne pas le reprendre côté DAG (flock en double).
# Les noms de fichiers sont lus terminés par NUL (git -z) : accents, espaces et
# guillemets sont gérés. Seul un saut de ligne dans un nom n'est pas géré non plus
# par les messages, mais il est lu correctement.
# Voir docs/INGESTION-SCHEDULE.md, section « Brancher Dagu sur le dépôt ».
set -euo pipefail
set -f # pas de globbing sur les noms de fichiers

branch=main
origin="origin/$branch"
lock="${ELUPEDIA_GIT_PULL_LOCK:-/tmp/elupedia-git-pull.lock}"

die() {
  echo "git-pull : $*" >&2
  exit 1
}

command -v flock >/dev/null 2>&1 || die "flock introuvable"
exec 9>"$lock"
flock 9 # attend le verrou des autres DAGs

root="$(git rev-parse --show-toplevel 2>/dev/null)" || die "pas un dépôt git : $(pwd)"
cd "$root"

current="$(git symbolic-ref --quiet --short HEAD || true)"
[ "$current" = "$branch" ] || die "le checkout doit être sur « $branch » (branche actuelle : « ${current:-HEAD détaché} »)"

if ! fetch_err="$(git fetch --no-write-fetch-head origin "$branch" 2>&1)"; then
  die "fetch de $origin impossible : $fetch_err"
fi

# HEAD doit être un ancêtre d'origin/main (cas HEAD == origin inclus). Sinon, des
# commits locaux existent (en avance) ou l'historique diverge : rien n'est modifié.
if ! git merge-base --is-ancestor HEAD "$origin"; then
  if git merge-base --is-ancestor "$origin" HEAD; then
    ahead="$(git rev-list --count "$origin..HEAD")"
    die "checkout en avance de $ahead commit(s) sur $origin (commits locaux absents d'origin). Rien n'a été modifié."
  fi
  die "historique divergent avec $origin (commits locaux). Rien n'a été modifié."
fi

# Motif d'un fichier bloquant, pour le message.
reason() {
  local f=$1
  if [ ! -e "$f" ] && [ ! -L "$f" ]; then
    echo "supprimé localement"
  elif ! git cat-file -e "HEAD:$f" 2>/dev/null; then
    echo "ajouté à l'index, absent de HEAD"
  elif git cat-file -e "$origin:$f" 2>/dev/null && cmp -s <(git show "$origin:$f") "$f"; then
    echo "mode seul modifié (contenu identique)"
  else
    echo "contenu différent d'$origin"
  fi
}

# Fichiers suivis différents de HEAD (arbre et index confondus). -z : noms bruts
# terminés par NUL. --no-renames : un renommage local donne l'ancien chemin (supprimé)
# et le nouveau (ajouté), tous deux nommés.
restorable=()
blocked=()
blocked_reason=()
while IFS= read -r -d '' f; do
  [ -n "$f" ] || continue
  # Arbre identique à origin/main (mode compris) ; index sans changement par rapport à
  # HEAD (rien de staged) ou identique à origin/main. Présent dans HEAD, sinon
  # `git restore --source=HEAD` ne sait pas le restaurer.
  if git cat-file -e "HEAD:$f" 2>/dev/null \
    && git diff --quiet "$origin" -- "$f" \
    && { git diff --quiet --cached HEAD -- "$f" || git diff --quiet --cached "$origin" -- "$f"; }; then
    restorable+=("$f")
  else
    blocked+=("$f")
    blocked_reason+=("$(reason "$f")")
  fi
done < <(git diff -z --name-only --no-renames HEAD)

if [ "${#blocked[@]}" -gt 0 ]; then
  {
    echo "git-pull : ${#blocked[@]} fichier(s) suivi(s) modifié(s) localement et non identique(s) à $origin."
    echo "Aucune modification faite sur le checkout. Fichiers en cause (fichier : motif) :"
    for i in "${!blocked[@]}"; do
      echo "  ${blocked[$i]} : ${blocked_reason[$i]}"
    done
    echo "Action (Mathieu) : examiner (git diff -- <fichier>), puis commiter, déplacer ou"
    echo "annuler le changement à la main, et relancer le DAG."
  } >&2
  exit 1
fi

# Identique à origin/main : restaurer depuis HEAD (sans perte, le contenu reviendra
# de toute façon à celui d'origin/main par le fast-forward ci-dessous).
for f in ${restorable[@]+"${restorable[@]}"}; do
  git restore --source=HEAD --staged --worktree -- "$f"
  echo "git-pull : restauré (identique à $origin) : $f"
done

# Fichiers non suivis présents localement et ajoutés par origin : ils bloquent le ff.
# Renvoie leurs noms, un par ligne.
untracked_collisions() {
  local f
  declare -A incoming=()
  while IFS= read -r -d '' f; do
    incoming["$f"]=1
  done < <(git diff -z --name-only --no-renames HEAD "$origin")
  while IFS= read -r -d '' f; do
    if [ -n "${incoming[$f]+x}" ]; then
      printf '%s\n' "$f"
    fi
  done < <(git ls-files -z --others --exclude-standard)
}

if ! merge_err="$(git merge --ff-only "$origin" 2>&1)"; then
  collide="$(untracked_collisions | paste -sd ' ' -)"
  msg="fast-forward impossible vers $origin."
  if [ -n "$collide" ]; then
    msg="$msg Fichiers non suivis qui bloquent (non restaurés ni supprimés, à traiter à la main) : $collide"
  fi
  die "$msg git : $merge_err"
fi

# Vérification finale : HEAD exactement sur origin/main, aucun fichier modifié.
if [ "$(git rev-parse HEAD)" != "$(git rev-parse "$origin")" ]; then
  die "checkout non aligné sur $origin après le fast-forward (HEAD $(git rev-parse --short HEAD))"
fi
left=()
while IFS= read -r -d '' f; do
  left+=("$f")
done < <(git diff -z --name-only --no-renames HEAD)
if [ "${#left[@]}" -gt 0 ]; then
  die "fichiers encore modifiés après le fast-forward : $(printf '%s ' "${left[@]}")"
fi
echo "git-pull : checkout à jour sur $origin ($(git rev-parse --short HEAD))"
