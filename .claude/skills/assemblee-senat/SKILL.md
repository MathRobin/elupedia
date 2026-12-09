---
name: assemblee-senat
description: Source de données Assemblée nationale et Sénat pour Elupedia (députés, sénateurs, votes, questions au gouvernement). À lire avant toute tâche d'ingestion AN ou Sénat.
---

# Assemblée nationale et Sénat

Sources officielles, licence Open Licence 2.0 (Etalab) : attribution obligatoire à l'Assemblée nationale et au Sénat sur le site.

## Où regarder

- `docs/DOMAINS.md` : sections « Élus et mandats », « Votes et scrutins », « Activité parlementaire », « Affiliations politiques », « Collaborateurs ».
- `docs/INGEST.md` : commandes `ingest`, `ingest:senat`, options `--only`.
- `docs/DATA-LICENSES.md` : licences détaillées.

## Points de vigilance

- Sénat : neuf étapes d'ingestion (`senateurs`, `senat-votes`, `senat-affiliations`, `senat-collaborateurs`, `senat-adresses`, `senat-elections`, `senat-commissions`, `senat-activite`, `senat-social-links`). Utiliser `--only` pour cibler.
- Sénatoriales 2026 : ordre de la chaîne à respecter, candidatures puis résultats puis ouverture des mandats au 1er octobre. Commandes `ingest:senat:candidacies` et `ingest:senat:resultats`.
- Archives des scrutins AN : la 14e législature est un fichier agrégé unique, et les clés du décompte nominatif varient selon les législatures (singulier dans certains cas). Tester le parseur sur les trois législatures avant d'écrire.
- Rattachement d'un élu : nom normalisé et date de naissance, jamais le nom seul.
- Groupes politiques AN : pages de composition sous licence non ouverte, à traiter comme le contenu des sites personnels (voir `DATA-LICENSES.md`).
