#!/usr/bin/env bash
# Synchronise le checkout de Dagu (/usr/airporting/elupedia) sur origin/main avant
# chaque DAG. Étape « git-pull » de tous les dagu-dags/*.yaml :
#   command: bash scripts/dagu-git-pull.sh
#
# Règle (option A, ticket #490) : un fichier suivi modifié localement n'est
# restauré que s'il est identique à origin/main, dans l'index comme dans l'arbre.
# Tout autre fichier modifié arrête le script (code 1) sans rien modifier, et le
# message nomme les fichiers. Jamais de `git reset --hard`, jamais de `git stash`.
#
# Déroulé : verrou flock, fetch de origin/main (sans FETCH_HEAD), contrôle du
# checkout (branche main, fichiers modifiés), restauration des seuls fichiers
# identiques à origin/main, puis merge --ff-only.
#
# Appelé par : tous les dagu-dags/*.yaml (étape git-pull), lancé depuis la racine
# du dépôt (working_dir de base.yaml). Relancé à la main : même commande.
# Variables (tests uniquement) : ELUPEDIA_GIT_PULL_LOCK (défaut /tmp/elupedia-git-pull.lock).
# Pièges : le verrou est pris ici, ne pas le reprendre côté DAG (flock en double).
# Les noms de fichiers sont lus ligne à ligne : un nom contenant un saut de ligne
# n'est pas géré (aucun n'existe dans le dépôt).
# Voir docs/INGESTION-SCHEDULE.md, section « Synchronisation du checkout ».
set -euo pipefail
set -f # pas de globbing sur les noms de fichiers

branch=main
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

git fetch --no-write-fetch-head origin "$branch" >/dev/null 2>&1 || die "fetch de origin/$branch impossible (réseau ou identifiants)"

# Fichiers suivis différents de HEAD (arbre et index confondus).
changed="$(git diff --name-only HEAD)"

restorable=()
blocked=()
if [ -n "$changed" ]; then
  while IFS= read -r f; do
    [ -n "$f" ] || continue
    # Arbre identique à origin/main ; index sans changement par rapport à HEAD (rien
    # de staged) ou identique à origin/main. Présent dans HEAD, sinon
    # `git restore --source=HEAD` ne sait pas le restaurer.
    if git cat-file -e "HEAD:$f" 2>/dev/null \
      && git diff --quiet "origin/$branch" -- "$f" \
      && { git diff --quiet --cached HEAD -- "$f" || git diff --quiet --cached "origin/$branch" -- "$f"; }; then
      restorable+=("$f")
    else
      blocked+=("$f")
    fi
  done <<<"$changed"
fi

if [ "${#blocked[@]}" -gt 0 ]; then
  {
    echo "git-pull : ${#blocked[@]} fichier(s) modifié(s) localement, différent(s) d'origin/$branch."
    echo "Aucune modification faite sur le checkout. Fichiers en cause :"
    printf '  %s\n' "${blocked[@]}"
    echo "Action (Mathieu) : examiner (git diff -- <fichier>), puis commiter, déplacer ou"
    echo "annuler le changement à la main, et relancer le DAG."
  } >&2
  exit 1
fi

# Identique à origin/main : restaurer depuis HEAD (sans perte, le contenu reviendra
# de toute façon à celui d'origin/main par le fast-forward ci-dessous).
for f in "${restorable[@]+"${restorable[@]}"}"; do
  git restore --source=HEAD --staged --worktree -- "$f"
  echo "git-pull : restauré (identique à origin/$branch) : $f"
done

if ! git merge --ff-only "origin/$branch" >/dev/null; then
  left="$(git diff --name-only HEAD)"
  msg="fast-forward impossible vers origin/$branch (HEAD $(git rev-parse --short HEAD))."
  if ! git merge-base --is-ancestor HEAD "origin/$branch"; then
    msg="$msg Historique divergent : des commits locaux absents d'origin/$branch."
  fi
  if [ -n "$left" ]; then
    msg="$msg Fichiers modifiés : $(echo "$left" | tr '\n' ' ')"
  fi
  die "$msg"
fi

left="$(git diff --name-only HEAD)"
[ -z "$left" ] || die "fichiers encore modifiés après le fast-forward : $(echo "$left" | tr '\n' ' ')"
echo "git-pull : checkout à jour sur origin/$branch ($(git rev-parse --short HEAD))"
