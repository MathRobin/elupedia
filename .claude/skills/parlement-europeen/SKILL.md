---
name: parlement-europeen
description: Source Parlement européen pour Elupedia (eurodéputés français, votes en plénière, questions, groupes européens). À lire avant toute tâche d'ingestion PE.
---

# Parlement européen

Source : API Open Data v2, `https://data.europarl.europa.eu/api/v2`.

## Format et endpoints

- Format retenu : JSON-LD, passé en paramètre `format=application/ld+json`. Le header `Accept` est ignoré par l'API.
- `/meps/show-current` : députés en mandat (718 au total, 81 français à la date d'investigation).
- `/meps?parliamentary-term={n}` : historique par législature.
- `/meetings/{sitting-id}/vote-results` : votes en plénière, nominatifs pour les scrutins électroniques.
- `/parliamentary-questions` : métadonnées uniquement. Le texte est dans une pièce jointe DOCX ou PDF.
- Pas de filtre pays côté API : filtrer côté client sur `api:country-of-representation == "FR"`.
- Rate limit : 500 requêtes par 5 minutes et par endpoint.

## Points de vigilance

- Un eurodéputé a deux appartenances en même temps : `national_party` et `european_group`. Ne pas les écraser.
- Dédoublonnage : nom normalisé ET date de naissance (`bday`). Sans date de naissance, créer un nouvel élu plutôt que risquer un mauvais rattachement.
- Scope actuel : législature 10 (2024-2029). L'historique depuis 1979 n'est pas câblé.
- Les déclarations d'intérêts du Parlement européen sont distinctes de la HATVP.
- Où regarder : `docs/DOMAINS.md`, section « Eurodéputés (Parlement européen) — M24T1 ».
