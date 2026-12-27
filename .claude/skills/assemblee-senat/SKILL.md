---
name: assemblee-senat
description: Source de données Assemblée nationale et Sénat pour Elupedia (députés, sénateurs, votes, scrutins, questions, sénatoriales 2026, places à l'hémicycle). À lire avant toute tâche sur `ingest:an*` ou `ingest:senat*`, ou toute modification de `main-an*.ts`, `main-senat*.ts`, `sources/an-*`, `sources/senat-*`.
---

# Assemblée nationale et Sénat

Sources officielles, licence Open Licence 2.0 (Etalab) : attribution obligatoire à l'Assemblée nationale et au Sénat sur le site. Dernière vérification : 2026-12-27.

## Où regarder

- `docs/INGEST.md` : liste des étapes de chaque commande (ne pas la recopier ici, elle change). Sections `ingest:an`, `ingest:an:votes-history`, `ingest:an:gov-proposals`, `ingest:senat`, `ingest:senat:seats`, `ingest:senat:candidacies` / `resultats`, `ingest:senat:restore-an-full`.
- `docs/DOMAINS.md` : « Élus et mandats », « Votes et scrutins », « Activité parlementaire », « Affiliations politiques », « Collaborateurs », « Places dans l'hémicycle du Sénat », « Candidatures » et « Résultats sénatoriales 2026 ».
- `docs/DATA-LICENSES.md` : licences détaillées, dont celle des photos (hors open data).
- Planning : `docs/INGESTION-SCHEDULE.md` (AN lundi, Sénat mardi, DAG `ingest-votes` quotidien).

## Points de vigilance

- Ciblage : `--only` et `--skip` sur `ingest:an` et `ingest:senat`. Lire la liste des étapes dans `INGEST.md` avant de cibler.
- One-shot hors DAG : `ingest:an:votes-history` (législatures 14 à 16, archives figées ; la 14e est un fichier agrégé unique et les clés du décompte nominatif varient selon les législatures, tester le parseur sur les trois avant d'écrire) et `ingest:an:questions-history` (questions des législatures 14 à 16 ; absent d'`INGEST.md` et d'`AGENTS.md`, la doc est dans l'en-tête de `main-an-questions-history.ts`). Toujours `--dry-run` d'abord.
- Propositions gouvernementales (#475) : l'ingestion AN n'écrit jamais une fermeture ou réouverture de mandat gouvernemental dans `mandates`. Elle crée une ligne `mandate_proposals` que l'admin accepte ou refuse. `ingest:an:gov-proposals` n'existe qu'en dry-run.
- AN + Sénat sur la même fiche : `officials.full` reste le JSON AN, le JSON Sénat va dans `data_provenance` (#486). `ingest:senat:restore-an-full` exige `--dry-run` ou `--apply`, et `DATABASE_URL` explicite : le `.env` de la racine pointe vers la prod.
- Sénatoriales 2026 : ordre de la chaîne à respecter, candidatures puis résultats puis ouverture des mandats au 1er octobre. `ingest:senat:seats` : `--accept-large-change` seulement au renouvellement sénatorial.
- Rattachement d'un élu : nom normalisé ET date de naissance, jamais le nom seul. Une fiche créée sans date de naissance (nouveaux sénateurs) se réconcilie à la main.
- Le Sénat ne publie ni dossier législatif ni demandeur du scrutin ; l'heure d'un scrutin n'est publiée par aucune des deux chambres.
- Groupes politiques AN : pages de composition sous licence non ouverte, à traiter comme le contenu des sites personnels (voir `DATA-LICENSES.md`).
- Photos AN et Sénat : hors open data, sauvegarde S3 uniquement (voir `DATA-LICENSES.md`), pas de recadrage ni de retouche.
