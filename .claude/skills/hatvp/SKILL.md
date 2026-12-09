---
name: hatvp
description: Source HATVP pour Elupedia (déclarations d'intérêts et statut des déclarations, tous types de mandat). À lire avant toute tâche sur les intérêts, participations ou fonctions bénévoles.
---

# HATVP (déclarations d'intérêts)

Source : Haute Autorité pour la transparence de la vie publique, Open Licence 2.0. Attribution obligatoire à la HATVP.

## Règles impératives

- Uniquement la déclaration d'intérêts. Jamais la déclaration de patrimoine (non republiable légalement).
- Les activités professionnelles du conjoint sont exclues : donnée d'un tiers.
- L'ingestion est centralisée dans un step transverse unique, couvrant tous les types de mandat (députés, sénateurs, maires). Ne pas la dupliquer dans les pipelines par mandat.

## Où regarder

- `docs/DOMAINS.md` : « Intérêts et patrimoine (HATVP) » et « Statut déclaration HATVP ».
- `docs/DATA-LICENSES.md` : section HATVP.
- Milestones M10 (enrichissement des rubriques) et M12 (drawer enrichi) dans le GitHub Project.

## Catégories d'intérêts (enum `category`)

`professional_activity`, `consulting_activity`, `governing_body_membership`, `voluntary_activity`, `elected_function`, `financial_participation`.

## Points de vigilance

- Les participations sont à afficher avec leur pourcentage ou nombre de parts quand la déclaration les donne.
- Les montants de rémunération déclarés (net ou brut) sont affichés tels que déclarés, sans calcul ni comparaison entre élus.
- Pas de classement ni de score fondé sur les intérêts.
