---
name: maires-rne-dila
description: Sources RNE (data.gouv.fr) et annuaire DILA pour Elupedia (maires et tous les mandats locaux, adresses de mairie, sites des communes). À lire avant toute tâche sur `ingest:maires`, `ingest:conseillers-*`, `ingest:membres-*` ou les élus locaux.
---

# Maires et mandats locaux (RNE, DILA)

Sources : Répertoire national des élus (RNE, data.gouv.fr, CSV, séparateur `;`, UTF-8, CRLF, mise à jour trimestrielle) et API Annuaire de l'administration (DILA) pour les adresses et sites internet des communes. Dernière vérification : 2026-12-27.

## Où regarder

- `docs/INGEST.md` : `ingest:maires` (étapes `MAIRES_STEP_NAMES`), puis la section RNE : `conseillers-dep`, `-epci`, `-reg`, `-arr`, `-fde`, `membres-assemblee`, `membres-afe`, et `conseillers-municipaux` (~510 000 lignes, `--dry-run` disponible). Les listes d'étapes et de commandes sont là, pas ici.
- `docs/DOMAINS.md` : « Élus et mandats » (fichiers RNE par type de mandat), « Adresses et contacts », « Photos (sauvegarde S3) ».
- `docs/ARCHITECTURE.md` : règles d'historisation des mandats.
- Planning : DAG `ingest-maires` (tous les 5 jours), `ingest-conseillers-*` et `ingest-membres-assemblee` (cadences propres), `ingest-conseillers-municipaux` (trimestriel, le 15 de janvier, avril, juillet et octobre). Voir `docs/INGESTION-SCHEDULE.md`.

## Points de vigilance

- Maires : toutes communes, sans seuil de population.
- Conseillers départementaux et régionaux : un canton ou une section élit plusieurs titulaires. Le rattachement se fait par la paire (section, élu), pas par poste unique.
- Conseillers communautaires (EPCI) : pour la plupart des maires déjà en base. Ils reçoivent un second mandat sur la même fiche, pas une nouvelle fiche.
- Arrondissements (Paris, Lyon, Marseille) : le « maire d'arrondissement » du fichier est ingéré comme `conseiller_arrondissement`, pas comme `maire` (pas de code INSEE d'arrondissement dans la source). Mandats distincts du maire de la ville.
- Gros fichiers (EPCI, municipaux) : lots avec point de reprise. Toujours `--dry-run` d'abord sur `conseillers-municipaux`.
- HATVP des maires : conditionnelle, communes de plus de 20 000 habitants (voir skill `hatvp`).
- Liens externes des communes : champ `site_internet` de l'API DILA.
- Photos des maires : complétées par Wikidata (étape `maires-photos`), jamais en remplacement d'une photo AN ou Sénat existante, puis sauvegardées sur S3 (`ingest:photos`).
- Pas de classement ni de comparaison entre élus locaux.
