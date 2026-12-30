# M31T7 : référentiel des communes et plan des pages commune et département

Investigation du ticket #641. Aucun code de collecte, aucune écriture en base, aucun changement de schéma ni de site. Mesures faites le 2026-12-30 sur la branche Neon de dev, en lecture seule (`SELECT` et `EXPLAIN ANALYZE`). Fichiers téléchargés et scripts jetables dans le scratchpad de la session, hors dépôt. Aucune liste nominative : seulement des comptages.

Décisions à prendre : voir la fin du document.

## 1. Ce que la base permet déjà

| Mesure (dev, mandats actifs sauf mention)                                                     | Valeur                                                                                                                                                                             |
| --------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Lignes `mandates` au total                                                                    | 778 768                                                                                                                                                                            |
| Maires en exercice (`type = maire`, `end_date` nul)                                           | 34 842 lignes                                                                                                                                                                      |
| Communes distinctes avec un maire en exercice                                                 | 34 842 (une ligne par commune, aucun doublon)                                                                                                                                      |
| Maires en exercice sans code INSEE                                                            | 0                                                                                                                                                                                  |
| Codes de maire en exercice absents du COG 2026 (commune actuelle)                             | 0                                                                                                                                                                                  |
| Maires en exercice dont le code est une commune déléguée ou associée (COG)                    | 581                                                                                                                                                                                |
| Maires en exercice hors métropole et DOM (COM d'outre-mer, absentes du fichier COG principal) | 83                                                                                                                                                                                 |
| Maires en exercice sans département renseigné                                                 | 146 (81 en 98x, 57 en 97x, 8 en métropole : 7 en 49, 1 en 54)                                                                                                                      |
| Maires en exercice sans libellé de commune (`district`)                                       | 0                                                                                                                                                                                  |
| Libellés de commune portés par plusieurs communes (homonymes)                                 | 1 434 libellés, 3 660 communes                                                                                                                                                     |
| Communes du COG métropole et DOM sans maire en exercice                                       | 116 (dont 33 dans l'Ain, 9 dans la Meuse, 5 en Dordogne, 5 en Guadeloupe ; l'Ain est à vérifier, cause non établie)                                                                |
| Communes avec conseil municipal actif mais sans maire                                         | 101 (sur la base des codes de la base, hors COG)                                                                                                                                   |
| Communes avec au moins un conseiller municipal actif                                          | 34 943                                                                                                                                                                             |
| Communes avec un maire actif mais aucun adjoint actif                                         | 64                                                                                                                                                                                 |
| Adjoints actifs (`adjoint_maire`)                                                             | 116 822 lignes, 34 819 communes, rang maximal 36                                                                                                                                   |
| Conseillers municipaux actifs                                                                 | 509 479 lignes ; taille du conseil par commune : 5 135 communes de 10 membres ou moins, 22 294 de 11 à 15, 2 847 de 16 à 19, 1 292 de 20 à 23, 3 048 de 24 à 35, 327 de 36 ou plus |
| Conseillers d'arrondissement actifs                                                           | 1 024 lignes, Paris 17 secteurs, Lyon 9, Marseille 8                                                                                                                               |

Trous observés :

- Secteurs d'arrondissement : le COG 2026 en compte 45 (Paris 20, Lyon 9, Marseille 16). La base n'en a que 34 (Paris 17, Lyon 9, Marseille 8), y compris les conseillers clos. Écart de 11 secteurs (Paris 3, Marseille 8). Cause non établie ici : libellé du RNE ou secteur sans conseiller. À vérifier par l'agent `data` avant tout rattachement d'arrondissement.
- Communes déléguées : le COG 2026 en compte 2 105 et les communes associées 471. La base ne stocke pas de fiche ni de code pour les communes déléguées : seuls les 581 maires délégués en exercice pointent vers leur code. Le champ `parent_commune_code` n'est renseigné sur aucune ligne (0), alors que `/api/commune/[code]` le lit pour fusionner les communes déléguées.
- Codes anciens : 9 mandats de conseiller communautaire en exercice portent un code absent du COG et de l'API Géo ; 51 codes n'ont plus qu'un maire clos (commune absorbée).
- Élections municipales : `municipal_elections` contient 36 770 codes pour 8 élections (2008 à 2026, 122 634 lignes). 1 928 codes n'ont pas de maire en exercice, dont 51 avec un maire clos dans l'historique.
- Législatives : `legislative_elections` référence 37 032 codes de commune, dont 2 078 absents de l'API Géo (anciens codes).
- Députés en exercice : 565 lignes `depute` actives (à comparer aux 577 sièges, à vérifier avant la page département).

## 2. Référentiel manquant

Pas de table des communes aujourd'hui : le nom vient de `mandates.district`, le département de `mandates.department` (libellé texte, 100 valeurs non vides), la population n'existe nulle part.

### Candidate A : Code officiel géographique (COG), Insee

- Source : page Insee « Code officiel géographique au 1er janvier 2026 », https://www.insee.fr/fr/information/8740222 (consultée le 2026-12-30). Fichier : https://www.insee.fr/fr/statistiques/fichier/8740222/v_commune_2026.csv (même date).
- Jeu : Code officiel géographique, millésime 2026, éditeur Insee. (Une fiche data.gouv `code-officiel-geographique-cog` existe ; elle ne renvoie pas ce jeu à la revue, elle n'est plus citée comme source.)
- Licence : non vérifiée sur la page Insee. Non reproduit : la mention « Licence Ouverte 2.0 (fr-lo) » relevée auparavant dans les métadonnées data.gouv.
- Fichier retenu : `v_commune_2026.csv`, 3 565 935 octets (3,57 Mo), SHA-256 `7be1153de3a63df4…` (tronqué), séparateur `,`, encodage à confirmer (lu en latin1). Contenu mesuré : 37 496 lignes, dont 34 875 communes (`COM`), 2 105 communes déléguées (`COMD`), 471 communes associées (`COMA`), 45 arrondissements municipaux (`ARM`), 101 départements distincts.
- Réserve : les chiffres qui dépendent du COG (116 communes sans maire, 1 434 homonymes, 45 arrondissements, 581 maires sur code délégué ou associé) reposent sur ce fichier téléchargé le 2026-12-30.
- Hors de ce fichier : les 94 communes des collectivités d'outre-mer (Polynésie, Nouvelle-Calédonie, Wallis-et-Futuna, Saint-Pierre-et-Miquelon, Saint-Barthélemy, Saint-Martin). Elles sont dans un fichier séparé (« Communes des collectivités et territoires français d'outre-mer », 69,4 Ko).
- Fréquence : non vérifiée sur la page Insee (« annuelle » et « dernière mise à jour le 2026-12-19 » relevés dans les métadonnées data.gouv, non reproduits). Des événements (fusions, créations) sont publiés en fichier séparé, 3,3 Mo (métadonnées data.gouv, non vérifiées sur Insee).
- Données personnelles : aucune (codes et libellés de collectivités). Pas de base légale RGPD à établir.

### Candidate B : API Géo (geo.api.gouv.fr)

- Service : `https://geo.api.gouv.fr/communes`, JSON, sans clé.
- Licence du code : MIT (dépôt `etalab/api-geo`, vérifié via GitHub).
- Licence des données : non vérifiée à la source. Le dépôt et la page d'accueil ne donnent pas de licence explicite pour les données ; la page Etalab ne la mentionne pas non plus. À confirmer avant toute import.
- Volume mesuré : 34 969 communes (type `commune-actuelle`), réponse de 5,15 Mo pour `fields=code,nom,codeDepartement,codeRegion,population,codesPostaux,type`. Population renseignée pour 34 963 communes. Les 94 communes d'outre-mer y figurent, les 2 105 communes déléguées et 471 associées ne sont pas renvoyées par le paramètre `type` (0 résultat pour `commune-deleguee` et `commune-associee`) : non mesuré plus avant.
- Arrondissements : 45 (`type=arrondissement-municipal`), mêmes totaux que le COG.
- Fréquence : non documentée sur la page ; service en production, pas d'accord de niveau de service.
- Données personnelles : aucune.

### Recommandation

Candidate A pour le référentiel stocké (import annuel, versionné par millésime, codes stables), candidate B seulement pour la population si Mathieu la veut, après vérification de la licence des données. Aucune de ces deux sources n'a été intégrée au code.

## 3. Adresses des pages : forme, homonymes, redirections

- Homonymes : 1 434 libellés de commune sont portés par des communes différentes (3 660 communes concernées), dont certains dans plusieurs départements. Un slug fondé sur le seul nom ne suffit donc pas.
- Communes nouvelles : les codes changent. Sur la base, 9 codes de conseillers communautaires en exercice et 51 codes de maires clos n'existent plus dans le référentiel courant : il faut une table de redirections.
- Forme possible, à valider : voir décision 2.

## 4. Contenu d'une page commune, bloc par bloc

| Bloc                         | Source existante                                                | Mesure                                                                                                                                        | Coût                                                                                                      |
| ---------------------------- | --------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Maire                        | requête de `/api/commune/[code]` (mandats du code ou du parent) | 75056 : 757 lignes actives, 111 à 333 ms en aller-retour Neon, 79 ms d'exécution, seq scan sur `mandates` ; 01001 : 20 lignes, environ 110 ms | Pas d'index sur `mandates.commune_code` (seul `official_id, type, start_date` existe) : à traiter dans T9 |
| Adjoints par rang            | `adjoint_maire`, colonne `rank`                                 | 116 822 lignes, 34 819 communes, rang max 36                                                                                                  | Même requête, plus un tri sur `rank`                                                                      |
| Conseil municipal en tableau | `conseiller_municipal` actif                                    | 509 479 lignes, 34 943 communes, tailles de 10 à plus de 36                                                                                   | Pagination nécessaire au-delà de 36 membres                                                               |
| Élections municipales        | `municipal_elections`                                           | 122 634 lignes, 8 élections, index unique `(election_id, commune_code)`                                                                       | Faible                                                                                                    |
| Transparence (MaDada)        | `commune_transparency`                                          | 32 863 communes couvertes (94 % des maires en exercice) ; 48 entrées sans maire en exercice                                                   | Faible, clé primaire                                                                                      |
| Député(s)                    | `legislative_elections` puis `legislative_candidates`           | 411 803 lignes, 37 032 codes, 2 078 codes absents du référentiel                                                                              | Deux requêtes, à corriger pour les anciens codes                                                          |
| Parrainage                   | `sponsorships`                                                  | 27 723 parrainages présidentiels, 20 077 sans résolution ; aucun code commune, seulement `raw_department` et `raw_circumscription` en texte   | Pas de lien direct à la commune : à résoudre avant d'afficher                                             |
| Bursae                       | non mesuré                                                      | projet gelé (voir mémoire projet)                                                                                                             | Après accord de Mathieu                                                                                   |

## 5. Liens du tableau du conseil vers les fiches

- Fiches concernées : 344 299 fiches dont le seul mandat actif est conseiller municipal (sur 513 887 fiches avec un mandat actif). Requête (dev, lecture seule, 2026-12-30) : `select count(*) from (select official_id from mandates where end_date is null group by official_id having count(*)=1 and min(type)='conseiller_municipal') x;`. Le chiffre 344 304 de la première version n'était pas reproductible.
- Indexation actuelle : aucune balise `noindex` sur les fiches élus ; les sitemaps `autres` couvrent les fiches sans mandat principal parlementaire ni maire. Donc les fiches de conseillers sont déjà indexables.
- Effet d'un lien : 509 479 liens possibles depuis les pages commune, à répartir sur 34 943 pages. Recommandation : lien normal pour les fiches déjà indexées, à confirmer par Mathieu (décision 4).

## 6. Page département

- Départements : 101 codes dans le COG métropole et DOM ; 109 codes dans l'API Géo (COM comprises) ; 100 libellés non vides dans `mandates.department`.
- Communes par département : calculées sur le COG (`COM` par `DEP`), pas sur la base.
- Élus en exercice par département (base) : 4 019 conseillers départementaux, 565 députés, 350 sénateurs. Les députés et sénateurs se rattachent au département par `mandates.department`, à vérifier.
- Adresse : proposition `/departement/{code}` avec le libellé et le code. Les codes 2A et 2B et les départements d'outre-mer restent à valider.

## 7. Données structurées et fil d'Ariane

- Existant : la fiche élu produit déjà un `Person` et un `BreadcrumbList` (`packages/site/src/lib/person-jsonld.ts`, ticket #555). Pas de JSON-LD sur les pages commune ou département aujourd'hui.
- Proposition : réutiliser `buildBreadcrumbJsonLd` pour `Accueil > Département > Commune`, et ajouter un `AdministrativeArea` ou `Place` pour la commune (à valider au moment de T9).

## Schéma proposé (non créé)

Table `communes`, noms de colonnes en anglais :

- `code_insee` varchar(5), clé primaire
- `type` varchar(30) : `commune`, `commune_deleguee`, `commune_associee`, `arrondissement_municipal`
- `name` varchar(200), `name_normalized` varchar(200), `slug` varchar(220) unique
- `department_code` varchar(3), `department_name` varchar(120)
- `region_code` varchar(3), `region_name` varchar(120)
- `parent_code` varchar(5) nullable (commune mère d'une déléguée, ville d'un arrondissement)
- `population` integer nullable, `population_year` smallint nullable
- `millesime` smallint not null, `is_active` boolean not null
- `created_at`, `updated_at`

Table `commune_slug_redirects` : `old_slug` varchar(220) clé primaire, `commune_code` varchar(5) référencé, `created_at`.

Index proposé en amont de T9 : `mandates (commune_code)` partiel sur `end_date is null`, mesuré nécessaire (seq scan).

## Découpage des tickets

Tickets existants : #642 (M31T8, schéma et alimentation), #643 (M31T9, maire, adjoints, conseil), #644 (M31T10, élections, transparence, budget, député), #645 (M31T11, page département), #646 (M31T12, maillage fiche élu vers commune et département), #647 (M31T13, sitemaps).

Corrections proposées, à valider :

- T8 : inclure le fichier COG des communes d'outre-mer et les communes déléguées, et la table de redirections. Ajouter la vérification des 11 secteurs d'arrondissement manquants.
- T9 : ajouter l'index `mandates (commune_code)` (changement de schéma, à valider) et la gestion des 581 maires délégués.
- T10 : le parrainage exige une clé commune avant affichage. Bursae reste hors périmètre tant que Mathieu ne le rouvre pas.
- T11 : les codes 2A, 2B et les 97x à traiter.
- T12 et T13 : inchangés.

## Décisions attendues de Mathieu

1. Référentiel : A, table `communes` alimentée une fois par an depuis le COG Insee (recommandé) ; B, appel à l'API Géo à l'exécution (licence des données à vérifier avant tout usage).
2. Adresse des pages commune : A, `/commune/{slug-du-nom}` avec suffixe de département en cas d'homonyme ; B, `/commune/{code-insee}-{slug}` (stable, recommandé).
3. Communes déléguées et associées : A, pages seulement pour les 34 875 communes actuelles, déléguées listées sur la page de la commune nouvelle (recommandé) ; B, pages pour les 2 105 déléguées aussi.
4. Liens du tableau du conseil : A, liens normaux vers les fiches (déjà indexables) ; B, nom sans lien.
5. Index `mandates (commune_code)` et découpage corrigé ci-dessus : accord pour le changement de schéma dans T9 ?
