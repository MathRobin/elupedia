# Scripts d'ingestion

Tous les scripts s'exécutent depuis la racine du monorepo avec `yarn --cwd packages/ingest <script>`.

La variable d'environnement `DATABASE_URL` doit être définie (fichier `.env` à la racine).

## Organisation du code

Chaque script suit la même convention (détail dans `docs/ARCHITECTURE.md`, « Guide de lecture du code ») :

- `src/main-<domaine>.ts` : point d'entrée CLI (arguments, connexion DB, rapport, code de sortie) ;
- `src/run-<domaine>.ts` : orchestration testable des étapes `runStep({ fetch, upsert })` ;
- `src/sources/` : lecture des sources ouvertes, sans écriture en base ;
- `src/upsert/` : écriture en base, idempotente, avec la clé de rapprochement documentée en en-tête.

Pour comprendre un script : lire l'en-tête du `main-*`, puis le `run-*` qui liste les étapes, puis les `sources/` et `upsert/` de chaque étape.

## Commandes

### `ingest` — Ingestion complète (AN + Sénat + Maires)

```bash
yarn --cwd packages/ingest ingest
yarn --cwd packages/ingest ingest --only deputes,activity
yarn --cwd packages/ingest ingest --skip interests,addresses
yarn --cwd packages/ingest ingest --help
```

Options :

- `--only <étapes>` — n'exécuter que ces étapes (séparées par des virgules)
- `--skip <étapes>` — ignorer ces étapes
- `--help` — afficher les étapes disponibles

Les deux options sont mutuellement exclusives.

### `ingest:an` — Assemblée nationale (complète)

```bash
yarn --cwd packages/ingest ingest:an
yarn --cwd packages/ingest ingest:an --only deputes
yarn --cwd packages/ingest ingest:an --only deputes,collaborateurs,activity
```

8 étapes (`AN_STEP_NAMES` dans `src/cli.ts`) : `deputes`, `affiliations`, `collaborateurs`, `addresses`, `activity`, `committees`, `votes`, `elections`

Accepte `--only`, `--skip`, `--help`.

### `ingest:an:partial` — AN partielle (activité)

```bash
yarn --cwd packages/ingest ingest:an:partial
```

Pas d'options. Exclut les députés décédés, mandats terminés, questions répondues > 3 mois.

### `ingest:senat` — Sénat

```bash
yarn --cwd packages/ingest ingest:senat
yarn --cwd packages/ingest ingest:senat --only senateurs,senat-votes
```

9 étapes : `senateurs`, `senat-votes`, `senat-affiliations`, `senat-collaborateurs`, `senat-adresses`, `senat-elections`, `senat-commissions`, `senat-activite`, `senat-social-links`

Accepte `--only`, `--skip`, `--help`.

### `ingest:maires` — Maires

```bash
yarn --cwd packages/ingest ingest:maires
yarn --cwd packages/ingest ingest:maires --only maires
```

5 étapes (`MAIRES_STEP_NAMES` dans `src/cli.ts`) : `maires`, `maires-addresses`, `maires-photos`, `maires-elections`, `maires-social-scrape`

Accepte `--only`, `--skip`, `--help`.

### `ingest:interests` — Intérêts HATVP (transverse)

```bash
yarn --cwd packages/ingest ingest:interests
```

Pas d'options. Ingestion transverse des déclarations d'intérêts HATVP pour tous les types de mandat (députés, sénateurs, maires) en une seule passe.

### `ingest:social-links` — Réseaux sociaux

```bash
yarn --cwd packages/ingest ingest:social-links
```

Pas d'options. Crawl des pages AN (réseaux sociaux + sites personnels) + scraping de 50 sites perso/jour.

### `ingest:press` — Mentions presse

```bash
yarn --cwd packages/ingest ingest:press
```

Pas d'options. Google News RSS, élus vivants uniquement, délai 3s entre chaque élu.

### `ingest:parrainages` — Parrainages présidentiels

```bash
yarn --cwd packages/ingest ingest:parrainages          # toutes les élections (2017 + 2022)
yarn --cwd packages/ingest ingest:parrainages 2022      # une seule année
```

Argument optionnel : année d'élection. Sans argument, ingère toutes les élections configurées dans `PARRAINAGES_ELECTIONS`.

### `ingest:rip` — Signatures RIP

```bash
yarn --cwd packages/ingest ingest:rip
```

Pas d'options. Ingère les 3 propositions RIP configurées (ADP 2019, retraites 2023 ×2).

### `ingest:europe` — Parlement européen

```bash
yarn --cwd packages/ingest ingest:europe
```

Eurodéputés français, résultats des européennes 2024 rattachés aux têtes de liste, votes nominatifs, questions écrites et registre de présence des séances plénières (API open data du Parlement européen). Curseur de pagination des questions stocké dans `data_provenance`.

Étapes (`--only` / `--skip`) : `eurodeputes`, `europeennes-resultats` (score de chaque liste aux européennes 2024, rattaché à sa tête de liste ; source et choix dans `docs/DOMAINS.md`, « Historique électoral »), `eurodeputes-votes`, `eurodeputes-questions`, `eurodeputes-presence`. La dernière écrit les signatures du registre dans `europarl_attendance`, ferme au passage les mandats `eurodepute` des sortants restés ouverts (`closeDepartedMepMandates`, préalable au calcul) et journalise le rapport d'écart de participation (compteurs par élu, anomalies « vote sans signature », mandats sans identifiant europarl). Méthode et choix assumés : voir `docs/DOMAINS.md`, section « Eurodéputés », « Registre de présence et écart de participation ».

### `ingest:conseillers-dep`, `ingest:conseillers-epci`, `ingest:conseillers-reg`, `ingest:conseillers-arr`, `ingest:conseillers-fde`, `ingest:membres-assemblee`, `ingest:membres-afe` — RNE

```bash
yarn --cwd packages/ingest ingest:conseillers-dep
yarn --cwd packages/ingest ingest:conseillers-epci   # ~62 000 lignes, lots de 500 avec point de reprise
yarn --cwd packages/ingest ingest:membres-afe
```

Une étape chacun : lecture du Répertoire national des élus (data.gouv.fr) et historisation des mandats (règles dans `docs/ARCHITECTURE.md`). Les conseillers communautaires (EPCI) sont pour la plupart des maires déjà en base, qui reçoivent un second mandat sur la même fiche ; stratégie de rapprochement et impact sur le site dans `docs/DOMAINS.md`.

### `ingest:senat:candidacies`, `ingest:senat:resultats` — Sénatoriales 2026

```bash
yarn --cwd packages/ingest ingest:senat:candidacies   # pré-scrutin : candidatures
yarn --cwd packages/ingest ingest:senat:resultats     # post-scrutin : résultats, nouvelles fiches, mandats
```

Chaîne : candidatures (tour 1) → résultats (tour 2 + élus) → ouverture des mandats au 1er octobre et clôture des sortants → `ingest:senat` complète ensuite matricule et date de naissance.

### `ingest:press:maires`, `ingest:press:conseillers-dep` — Presse, tous mandats

```bash
yarn --cwd packages/ingest ingest:press:maires --limit 1500
yarn --cwd packages/ingest ingest:press:maires --department 94
yarn --cwd packages/ingest ingest:press:maires --type conseiller_departemental
```

Malgré son nom, couvre tous les types de mandat (1500 élus vivants aléatoires par défaut, les moins récemment vérifiés d'abord via `officials.press_checked_at`).

### `ingest:photos`, `ingest:hatvp-status`, `ingest:decorations`, `ingest:factchecks`, `ingest:madada`, `ingest:wikipedia`

```bash
yarn --cwd packages/ingest ingest:photos        # sauvegarde S3 des photos officielles
yarn --cwd packages/ingest ingest:hatvp-status  # statut de publication des déclarations HATVP (scraping)
yarn --cwd packages/ingest ingest:decorations   # Légion d'honneur, ONM, Médaille militaire (base Léonore) ; rattachement sur nom + date de naissance
yarn --cwd packages/ingest reconcile:decorations   # revérifie les rattachements existants (dry-run ; --apply, --backup, --restore)
yarn --cwd packages/ingest ingest:factchecks    # Google Fact Check API (clé GOOGLE_FACTCHECK_API_KEY requise)
yarn --cwd packages/ingest ingest:madada        # demandes CADA par commune via MaDaDa.fr (cache madada-cache.json)
yarn --cwd packages/ingest ingest:wikipedia     # lien Wikipédia via Wikidata
```

`ingest:decorations` fait une recherche Léonore par nom de famille distinct (~46 000) plus une requête par fiche candidate. La cadence est volontairement lente — 250 ms entre deux recherches, 200 ms entre deux fiches — donc un run complet dure plusieurs heures. Un refus d'accès du service (401, 403, 429) n'est pas traité comme l'échec d'un nom : après cinq refus consécutifs le run s'arrête, écrit les noms déjà cherchés dans `.decorations-progress.json` (ignoré par git) et le run suivant reprend là. L'état est abandonné au bout de 7 jours, pour qu'un run interrompu une fois ne fasse pas sauter ces noms indéfiniment. Léonore refuse l'accès depuis le 1er décembre 2026 : voir `KNOWN-ISSUES.md`.

`ingest:wikipedia` cherche la page francophone d'un élu via deux appels à l'API Wikidata (`wbsearchentities` puis `wbgetentities`). Wikimedia limite le débit : un 429 arrive avec un en-tête `Retry-After`, lu par le client et relayé à `withRetry`, qui attend le délai demandé au lieu d'en deviner un. Un plancher de 500 ms sépare deux requêtes HTTP — les deux appels d'un même élu partaient auparavant en rafale, donc la pause de 500 ms entre deux élus ne limitait pas le débit instantané. Une réponse 200 qui n'a pas la forme attendue (objet `error` de l'API, page d'erreur HTML) lève une erreur qui nomme la cause. Le périmètre restant est surtout composé de maires de petites communes sans page : un run qui ne trouve rien sur plusieurs milliers de noms est normal, pas le signe d'une panne. Sur la durée du run, voir `KNOWN-ISSUES.md`.

### Outils de maintenance

```bash
yarn --cwd packages/ingest reconcile                     # rattache candidats et parrainages aux élus ; marque le reste no_match / ambiguous
yarn --cwd packages/ingest dedupe:committees --dry-run   # fusionne « nom » et « nom (abrégé) »
yarn --cwd packages/ingest check:coherence               # contrôles métier, lecture seule
yarn --cwd packages/ingest merge:duplicate-officials     # dry-run : fiches en doublon (même nom + naissance)
yarn --cwd packages/ingest merge:duplicate-officials --apply   # fusionne : garde la fiche la plus sourcée, supprime l'autre
yarn --cwd packages/ingest merge:duplicate-officials --apply --slug brice-hortefeux   # une seule paire (slug d'une des deux fiches)
yarn --cwd packages/ingest rebuild:site --report ingest-report-an.json   # appelle le Deploy Hook Vercel si le rapport a des changements
yarn --cwd packages/ingest debug:group-directories       # valide la config des annuaires de groupes (src/config/group-directories.ts) et liste les sources activées ; lecture seule, sans réseau
yarn --cwd packages/ingest debug:group-directories:match # télécharge les listes de membres, rapproche avec la base et affiche le taux par groupe ; lecture seule (réseau + SELECT)
yarn --cwd packages/ingest ingest:group-directories --dry-run   # calcule les liens à écrire sans rien écrire
yarn --cwd packages/ingest ingest:group-directories     # écrit les liens en pending (external_links, data_provenance)
```

### Annuaires de groupes parlementaires (M25)

Config `src/config/group-directories.ts` (ticket #274) : pour chaque groupe, l'URL de la page et les sélecteurs CSS. 8 groupes activés (RN, EPR, SOC, DR, Dem, HOR, LIOT, UDR). LFI-NFP, EcoS, GDR et les non-inscrits n'ont pas de liste de membres exploitable et sont absents.

- Liste des membres : la page du groupe ne contient pas la liste, elle est chargée en AJAX (`sources/group-directory-member-list.ts`).
- Extraction et normalisation des liens : `sources/group-directory-social-links.ts` (x.com, facebook, instagram, youtube, tiktok, linkedin, bluesky, mastodon ; comptes de l'Assemblée exclus ; liste d'exclusion possible).
- Rapprochement avec les élus : `group-directory-matching.ts` (`exact`, `probable`, `unresolved`). Un élu rapproché n'est jamais écrit sans fiche unique.
- Écriture : `upsert/group-directory-links.ts`, en `pending`, avec priorité des sources (`link-source-priority.ts`, voir `docs/ARCHITECTURE.md`).
- Orchestration : `run-group-directories.ts` ; CLI `main-group-directories-ingest.ts`.

Planification : DAG Dagu `dagu-dags/ingest-group-directories.yaml`, le 1er de chaque mois à 03:00 UTC, déclenchement manuel possible. Le DAG est isolé des autres ingestions.

Résultat du debug au 12/11/2026 (`debug:group-directories:match`) : 358 entrées rapprochées sur 377 (95 %). RN 121/122, EPR 91/91, SOC 69/69, DR 47/47, Dem 38/38, HOR 36/36, LIOT 25/25. UDR 0/18 : aucune fiche active avec le libellé UDR dans la base. Voir `docs/KNOWN-ISSUES.md`.

`merge:duplicate-officials` corrige un héritage : avant le rapprochement nom + prénom + date de naissance entre sources, un sénateur décrit à la fois par l'open data Sénat et par le jeu AMO30 de l'AN recevait deux fiches. La fiche Sénat est conservée ; elle reçoit les identifiants source de l'autre (`an_id`, `europarl_id`), les champs qu'elle n'avait pas et toutes les lignes dépendantes, sauf celles qu'elle possède déjà (même clé naturelle par table, voir `NATURAL_KEYS` dans `src/merge-duplicate-officials.ts`) ; un mandat en doublon lui cède tout de même sa date de fin si elle l'avait laissée vide. Le slug de la fiche supprimée disparaît, sauf s'il est la forme canonique de celui conservé (`brice-hortefeux` vs `brice-hortefeux-1`), que la fiche conservée reprend alors.

Le même outil sert aux doublons d'autres origines (fiche d'eurodéputé face à une fiche AN, deux écritures RNE du même élu local). `--slug <slug>` limite le run à la paire dont une des deux fiches porte ce slug : les 12 paires du 20/11/2026 représentent près de 1000 lignes déplacées, à fusionner une par une après vérification plutôt qu'en bloc.

`rebuild:site` est l'étape finale de chaque DAG Dagu : il lit les rapports `ingest-report-*.json` passés en `--report` et, si l'un d'eux a `hasChanges`, fait un POST sur `VERCEL_DEPLOY_HOOK_URL` pour reconstruire les pages statiques du site. Pas plus d'un déclenchement par 20 minutes (état dans `.rebuild-site-state.json`, ignoré par git) ; variable absente — ou laissée au gabarit `${VERCEL_DEPLOY_HOOK_URL}` par un DAG Dagu, voir `envValue` dans `packages/shared` — ou rapport illisible = simple avertissement, seul un échec de l'appel HTTP fait sortir en erreur.

## Planification

L'ingestion est planifiée par des DAGs Dagu (`dagu-dags/`), voir `docs/INGESTION-SCHEDULE.md`. Il n'y a plus de cron GitHub Actions d'ingestion.

Les parrainages et signatures RIP sont des ingestions one-shot manuelles.
