---
name: maires-rne-dila
description: Sources RNE (data.gouv.fr) et annuaire DILA pour Elupedia (maires et tous les mandats locaux, adresses de mairie, sites des communes). À lire avant toute tâche sur les élus locaux.
---

# Maires et mandats locaux (RNE, DILA)

Sources : Répertoire national des élus (RNE, data.gouv.fr, CSV, séparateur `;`, UTF-8, CRLF, mise à jour trimestrielle) et API Annuaire de l'administration (DILA) pour les adresses et sites internet des communes.

## Où regarder

- `docs/DOMAINS.md` : section « Élus et mandats » (fichiers RNE par type de mandat) et « Adresses et contacts ».
- `docs/INGEST.md` : commandes `ingest:conseillers-dep`, `ingest:conseillers-epci`, `ingest:conseillers-reg`, `ingest:conseillers-arr`, `ingest:conseillers-municipaux` (~510 000 lignes, tous les conseillers municipaux, `--dry-run` disponible), `ingest:membres-assemblee`.
- Milestone M18 (cadrage des maires) dans le GitHub Project.

## Points de vigilance

- Maires : toutes communes, sans seuil de population. Scrap mensuel.
- Conseillers départementaux et régionaux : un canton ou une section élit plusieurs titulaires. Le rattachement se fait par la paire (section, élu), pas par poste unique.
- Arrondissements (Paris, Lyon, Marseille) : mandats distincts du maire de la ville, à ingérer séparément.
- HATVP des maires : conditionnelle, communes de plus de 20 000 habitants.
- Liens externes des communes : champ `site_internet` de l'API DILA.
- Photo : placeholder pour l'instant.
- Affiliation politique des maires : mise de côté.
