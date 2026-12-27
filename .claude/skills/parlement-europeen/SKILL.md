---
name: parlement-europeen
description: Source Parlement européen pour Elupedia (eurodéputés français, votes en plénière, questions, présence, groupes européens, législatures 8 à 10). À lire avant toute tâche sur `ingest:europe` ou `ingest:europe:history`.
---

# Parlement européen

Source : API Open Data v2, `https://data.europarl.europa.eu/api/v2`. Dernière vérification : 2026-12-27.

## Où regarder

- `docs/DOMAINS.md` : section « Eurodéputés (Parlement européen) — M24T1 » (étapes, présence, écart de participation, législatures passées).
- `docs/INGEST.md` : `ingest:europe` (étapes `eurodeputes`, `europeennes-resultats`, `eurodeputes-votes`, `eurodeputes-questions`, `eurodeputes-presence`) et `ingest:europe:history`.
- Planning : DAG `ingest-europe` (mercredi), voir `docs/INGESTION-SCHEDULE.md`.

## Format et endpoints

- Format retenu : JSON-LD, passé en paramètre `format=application/ld+json`. Le header `Accept` est ignoré par l'API.
- `/meps/show-current` : députés en mandat.
- `/meps?parliamentary-term={n}` : historique par législature (depuis 1979).
- `/meetings/{sitting-id}/vote-results` : votes en plénière, nominatifs pour les scrutins électroniques.
- `/parliamentary-questions` : métadonnées uniquement. Le texte est dans une pièce jointe DOCX ou PDF.
- Pas de filtre pays côté API : filtrer côté client sur `api:country-of-representation == "FR"`.
- Rate limit : 500 requêtes par 5 minutes et par endpoint.

## Points de vigilance

- Périmètre : seuls les Français sont ingérés. Un scrutin ne porte donc que sur la délégation française (~80 sur ~720) : l'affichage ne doit jamais présenter son résultat comme celui du Parlement entier.
- Législature 10 (2024-2029) : passes planifiées. Législatures 8 et 9 : ingestion unique `ingest:europe:history` (hors DAG, idempotente, `--dry-run` d'abord). La 9 vient de l'API, la 8 des fichiers RCV des procès-verbaux (l'API ne publie pas ses décisions) avec une correspondance de `MepId` journalisée. Les scrutins ont les préfixes `europarl-vote-` (9), `europarl-vote-rcv8-` (8).
- Un eurodéputé a deux appartenances en même temps : `national_party` et `european_group`. Ne pas les écraser.
- Dédoublonnage : `europarl_id`, sinon nom normalisé ET date de naissance (`bday`). Sans date de naissance, créer un nouvel élu plutôt que risquer un mauvais rattachement.
- Seuls les scrutins par appel nominal donnent une position individuelle. Les absences ne sont pas publiées : un vote manquant n'est pas une absence.
- Les déclarations d'intérêts du Parlement européen sont distinctes de la HATVP (voir skill `hatvp`).
