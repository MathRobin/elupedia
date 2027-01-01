#!/usr/bin/env bash
# Wrapper des étapes d'ingestion dans les DAG Dagu (#763).
#
# Usage (dans dagu-dags/*.yaml, cwd = racine du dépôt) :
#   bash scripts/dagu-step.sh <nom-de-l-etape> <commande> [args…]
#
# Lance la commande, note « nom code » dans packages/ingest/.dagu-steps/<DAG_RUN_ID>
# puis sort avec le même code. Le code est ainsi visible de l'étape finale
# `dagu:verdict` (utils/dagu-steps.ts), qui fait échouer le DAG. Les étapes de
# l'ingestion portent `continue_on: failure`, pour que les suivantes tournent
# malgré une erreur. Dossier et identifiant : voir utils/dagu-steps.ts, à
# garder identiques. Sans DAG_RUN_ID (lancement à la main), la clé est « manuel ».
set -u

if [ "$#" -lt 2 ]; then
  echo "usage : dagu-step.sh <nom-de-l-etape> <commande> [args…]" >&2
  exit 2
fi

name="$1"
shift

steps_dir="${DAGU_STEPS_DIR:-packages/ingest/.dagu-steps}"
run_key="$(printf '%s' "${DAG_RUN_ID:-manuel}" | tr -c 'A-Za-z0-9_-' '_')"

"$@"
code=$?

mkdir -p "$steps_dir"
printf '%s %s\n' "$name" "$code" >> "$steps_dir/$run_key"
exit "$code"
