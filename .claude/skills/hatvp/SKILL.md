---
name: hatvp
description: Source HATVP pour Elupedia (déclarations d'intérêts et statut de publication des déclarations, tous types de mandat). À lire avant toute tâche sur `ingest:interests`, `ingest:hatvp-status`, la table `interests` ou l'affichage des intérêts déclarés.
---

# HATVP (déclarations d'intérêts)

Source : Haute Autorité pour la transparence de la vie publique, Open Licence 2.0. Attribution obligatoire à la HATVP. Dernière vérification : 2026-12-27.

## Règles impératives

- Uniquement la déclaration d'intérêts. Jamais la déclaration de patrimoine (non republiable légalement).
- Les activités professionnelles du conjoint sont exclues : donnée d'un tiers.
- L'ingestion des intérêts est centralisée dans un step transverse unique (`ingest:interests`, `run-interests.ts`), couvrant députés, sénateurs et maires. Ne pas la dupliquer dans les pipelines par mandat.
- Pas de classement ni de score fondé sur les intérêts, pas de comparaison entre élus.

## Où regarder

- `docs/DOMAINS.md` : « Intérêts et patrimoine (HATVP) » et « Statut déclaration HATVP ».
- `docs/INGEST.md` : `ingest:interests` (sans option) et `ingest:hatvp-status`.
- `docs/DATA-LICENSES.md` : section HATVP.
- Planning : DAG `ingest-interests` (vendredi) et `ingest-hatvp-status` (samedi), voir `docs/INGESTION-SCHEDULE.md`.
- Catégories : enum `interestCategoryEnum` dans `packages/shared/src/schema/interests.ts` (source de vérité, ne pas recopier la liste ici).

## Points de vigilance

- Deux sources distinctes : `declarations.xml` (XML en flux, intérêts publiés) et les fiches nominatives `hatvp.fr/fiche-nominative` (scraping HTML, statut « déposée mais pas encore publiée »). Le statut ne vise que les députés, sénateurs et maires de communes de plus de 20 000 habitants (population INSEE).
- Les participations s'affichent avec leur pourcentage ou nombre de parts quand la déclaration les donne.
- Les montants de rémunération déclarés (net ou brut) s'affichent tels que déclarés, sans calcul.
- Eurodéputés : régime distinct (déclaration d'intérêts privés auprès du Parlement européen). Pas de ligne HATVP, un lien vers la déclaration officielle à la place (voir `DOMAINS.md`, section Eurodéputés).
