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

Étapes transverses du run complet (hors sous-orchestrateurs, `COMMON_STEP_NAMES` dans `src/cli.ts`) : `interests`, `geocode`, `maps`, `campaign-accounts`.

### `ingest:an` — Assemblée nationale (complète)

```bash
yarn --cwd packages/ingest ingest:an
yarn --cwd packages/ingest ingest:an --only deputes
yarn --cwd packages/ingest ingest:an --only deputes,collaborateurs,activity
```

9 étapes (`AN_STEP_NAMES` dans `src/cli.ts`) : `deputes`, `affiliations`, `collaborateurs`, `addresses`, `activity`, `committees`, `votes`, `ballot-proposers`, `elections`

L'étape `elections` (législatives 2002 à 2024) lit les deux CSV « Données des élections agrégées » de data.gouv.fr (Licence Ouverte 2.0) via `sources/elections-agregees.ts`, partagé avec les municipales. Les en-têtes sont vérifiés à chaque lecture : un changement de format amont fait échouer l'étape. Source, licence et volumétrie : `docs/DATA-LICENSES.md`.

Accepte `--only`, `--skip`, `--help`.

### `ingest:an:votes-history` — scrutins AN des législatures 14 à 16 (one-shot)

```bash
yarn --cwd packages/ingest ingest:an:votes-history --dry-run   # télécharge et parse, n'écrit rien
yarn --cwd packages/ingest ingest:an:votes-history             # législatures 14, 15 et 16
yarn --cwd packages/ingest ingest:an:votes-history 15 16       # seulement celles-ci
```

Scrutins, votes nominatifs et positions de groupe de 2012 à 2024 (~1,19 million de votes). Ingestion unique, hors DAG : les archives sont figées. Prérequis : la migration `0047_votes_group_name` appliquée, et les fiches des anciens députés présentes (étape `deputes` de `ingest:an`). Idempotent. Code de sortie 1 si une législature échoue ; les autres sont quand même traitées. Détail et limites dans `docs/DOMAINS.md`, « Votes et scrutins ».

### `ingest:an:questions-history` — questions AN des législatures 14 à 16 (one-shot)

```bash
yarn --cwd packages/ingest ingest:an:questions-history --dry-run   # télécharge et parse, n'écrit rien, n'ouvre pas la base
yarn --cwd packages/ingest ingest:an:questions-history             # législatures 14, 15 et 16
yarn --cwd packages/ingest ingest:an:questions-history 15 16       # seulement celles-ci
```

Questions écrites et au gouvernement de 2012 à 2024 (`HISTORICAL_QUESTIONS_LEGISLATURES` dans `sources/an-activite.ts`), écrites dans `parliamentary_activity` comme l'étape `parliamentary-activity` de `ingest:an`, qui ne lit que la 17e. Ingestion unique, hors DAG : les archives sont figées, à relancer seulement si l'AN les republie. Une étape `questions-l{N}` par législature, isolée : une législature en échec n'empêche pas les suivantes. Idempotent (une ligne n'est réécrite que si un champ a changé). Prérequis : les fiches des anciens députés présentes (étape `deputes` de `ingest:an`) : un député sans fiche (`officials.an_id`) est ignoré. Pas de rapport de changements. Code de sortie 1 si une législature échoue. Code : `main-an-questions-history.ts` → `run-an-questions-history.ts`. Voir aussi `docs/DOMAINS.md`, « Activité parlementaire ».

### `ingest:europe:history` — votes PE des législatures passées (one-shot)

```bash
yarn --cwd packages/ingest ingest:europe:history --dry-run   # n'écrit rien, n'ouvre pas la base (pour la 8 : lit tous les RCV et journalise la correspondance des MepId)
yarn --cwd packages/ingest ingest:europe:history             # toutes les législatures prises en charge (8 et 9)
yarn --cwd packages/ingest ingest:europe:history 9           # seulement celle-ci
```

Pour chaque législature : étape `eurodeputes-l{N}` (eurodéputés français de la législature, rattachés aux fiches existantes par `europarl_id`, sinon nom + date de naissance exacte, ou nouvelle fiche ; un mandat `eurodepute` daté avec sa législature, sans affiliation), puis `eurodeputes-votes-l{N}` (scrutins par appel nominal des séances de la législature et positions des eurodéputés français, comme l'étape `eurodeputes-votes`). Législature 9 : 90 eurodéputés, 273 séances (dry-run du 08/12/2026) ; ~21 200 scrutins et ~400 appels à 700 ms. Législature 8 : l'API ne publie pas les décisions, les votes sont lus dans les fichiers RCV des procès-verbaux (deux variantes XML) et leurs `MepId` internes rattachés aux eurodéputés par une correspondance journalisée (ambiguïtés, MepId réattribués, noms partiels) ; 81 eurodéputés, ~10 300 scrutins, ~600 appels à chaque run, dry-run compris. Ingestion unique, hors DAG : une législature close ne change plus. Idempotent. Une séance dont l'API renvoie 404 n'est pas marquée : relancer la commande la reprend. Code de sortie 1 si une étape échoue. Détail dans `docs/DOMAINS.md`, « Eurodéputés », « Votes des législatures passées ».

### `ingest:an:gov-proposals` — dry-run des propositions gouvernementales (#475)

```bash
yarn --cwd packages/ingest ingest:an:gov-proposals --dry-run   # télécharge le jeu AN, lit la base, journalise les propositions qui seraient écrites ; n'écrit rien
```

Le `--dry-run` est obligatoire : sans lui, la commande sort en erreur et ne fait rien. Lecture seule de la base et téléchargement du jeu AN (même source que `ingest:an --only deputes`).

L'ingestion n'écrit jamais dans `mandates` pour les mandats gouvernementaux. L'étape `deputes` de `ingest:an` (`upsert/officials.ts`) enregistre des **propositions** dans la table `mandate_proposals`, que Mathieu accepte ou refuse dans l'admin (page `/gouvernement`, #484) :

- **fermeture** (`kind = closure`) : un mandat gouvernemental ouvert, pour un élu présent dans le jeu AN, que la source ne rapproche plus. Date proposée = date du run. Règle A : un mandat ministériel ouvert est protégé quand la source publie un mandat en cours du même type (renouvellement) ;
- **ouverture** (`kind = opening`) : un mandat gouvernemental clos en base que la source publie en cours. Date proposée vide.

Idempotence : une seule proposition par (`kind`, `mandate_id`), quel que soit son statut. Une proposition en attente n'est pas doublée ; une proposition refusée n'est pas reproposée (insertion avec `ON CONFLICT DO NOTHING` ; pour une fin publiée, la proposition en attente est mise à jour seulement si sa date ou son motif change, jamais une proposition décidée). Le dry-run marque les propositions déjà présentes (« déjà proposé : non réécrit »).

Une fin publiée par la source sur un mandat gouvernemental ouvert rapproché donne aussi une proposition de fermeture, à la date publiée (`endDate` n'est pas écrite). Les élus absents du jeu AN ne sont pas concernés. Le calcul est `planGovernmentChanges` (`upsert/government-closure.ts`), le même pour le dry-run et l'écriture. Détail dans `docs/DOMAINS.md`, « Élus et mandats ».

Migrations : `0049` (table `mandate_proposals`) et `0050` (`mandate_id` NOT NULL) sont appliquées par le job `deploy` de `.github/workflows/ci.yml` (`yarn db:check` puis `yarn db:migrate`, avec le secret `DATABASE_URL` de production) au merge sur `main`, avant le déploiement. Avant le premier `ingest:an` qui intègre ce code, vérifier que ce job a réussi : sans les tables, l'étape `deputes` échoue à l'insertion et le lot s'interrompt. Le DAG Dagu n'est pas modifié.

Index de tri de l'annuaire (#583) : migration `0058_officials_name_order_idx`, `CREATE INDEX` simple sur `officials(last_name, first_name, id)` (transaction Drizzle, pas de `CONCURRENTLY` ; verrou SHARE sur `officials`, environ 2 s sur dev). Appliquée sur dev le 21/12/2026 ; la prod est migrée par le job `deploy` au merge. Mesure EXPLAIN ANALYZE sur dev, tri par nom de `/elus` : page 1 de 282 ms à 0,26 ms, saut profond de 292 ms à 0,28 ms ; `count(*)` inchangé (environ 580 ms).

Corrections de mandats (#487) : `upsert/mandate-corrections.ts`. La table `mandate_corrections` (migration `0051`, appliquée en dev le 16/12/2026 ; mise en prod par le job `deploy` au merge de #489, non vérifiée en base depuis ce worktree) enregistre une décision par mandat : `mission_validee` (type `charge_de_mission`, hors `/gouvernement`), `fin_sourcee` (date de fin et lien http(s) obligatoires, écrits dans `end_date` ; une fin déjà présente et différente n'est remplacée qu'avec `overwriteEndDate`, la fin précédente est alors consignée dans la note), `information_fausse` (lien http(s) obligatoire sans exception, #513 ; ligne conservée, `mandates.erroneous` à vrai, exclue des affichages publics). `applyMandateCorrection` valide la décision, lit le jeu de données dans `data_provenance` (sinon saisi par la décision), écrit la décision et l'effet sur `mandates` dans un même batch. Aucune commande CLI : l'écriture vient de la page admin `/gouvernement` (#484), qui appelle `applyMandateCorrection`. Le garde-fou de `ingest:an` (étape `deputes`) et du dry-run retire les mandats corrigés de la base, et les lignes source correspondantes (même élu, même date de début, type publié avant correction) : rien n'est recréé, rouvert ni reproposé.

Les propositions sont journalisées par `ingest:an` (« Proposition de fermeture … » / « Proposition de réouverture … ») ; le total figure dans la ligne « Officials: … proposition(s) gouvernementale(s) créée(s) ».

### `ingest:missions:requalifier` — requalification des « missions » AN en `charge_de_mission` (#522)

```bash
yarn --cwd packages/ingest ingest:missions:requalifier                 # dry-run (défaut), rien écrit
yarn --cwd packages/ingest ingest:missions:requalifier --dry-run
DATABASE_URL=<base visée> yarn --cwd packages/ingest ingest:missions:requalifier --apply --decided-by <e-mail>
# options : --expected <n> (défaut 407), --accepter-ecart, --journal <fichier>
```

- Périmètre, recalculé à chaque exécution : ligne MINISTERE de l'AMO30 de qualité exacte « en mission », sans ligne gouvernementale à la même date de début pour le même acteur, rapprochée d'un mandat de type `ministre` (seul type visé, #522) sur (`officials.an_id`, `mandates.start_date`), non déjà corrigé. Un rapprochement ambigu (deux mandats à la même date) n'est pas écrit.
- `--apply` écrit une décision `mission_validee` par mandat via `applyMandateCorrection` (type `charge_de_mission`, hors `/gouvernement`, pas d'`information_fausse`). Aucune autre écriture.
- `--apply` exige `--decided-by <e-mail>` (auteur tracé dans `mandate_corrections.decided_by`) : pas de valeur par défaut.
- Garde-fou : `--apply` refuse un plan non vide qui s'écarte de `--expected` de plus de 5 %, sauf `--accepter-ecart`. Un plan vide sort en 0 (second passage).
- Périmètre limité au type `ministre` (#522). Le dry-run liste aussi les acteurs ayant une ligne « en mission » et une ligne gouvernementale à d'autres dates (non écartés, pour arbitrage).
- Codes de sortie : 0 (dry-run, apply, plan vide), 1 (garde-fou, auteur manquant, jeu AN sans acteur, erreur de lecture), 2 (une décision en erreur).
- `DATABASE_URL` doit être passée explicitement. Le script ne charge pas le `.env` racine (il pointe vers la prod) et affiche l'hôte visé avant toute écriture.
- Avec `--apply`, un journal JSON est écrit (`packages/ingest/.mission-requalification-journal-<horodatage>.json`, gitignoré, un fichier par run : un run ultérieur n'écrase jamais le précédent) : une entrée par mandat (`applied` ou `error`), plus les écartés. Code de sortie 2 si une décision a échoué.
- Idempotent : après un `--apply`, le second passage ne trouve plus rien (le mandat n'est plus gouvernemental).
- Constat du 18/12/2026, base de dev : 410 lignes « en mission » ; 409 clés distinctes (une ligne AN exactement dupliquée, acteur PA718954, début 08/03/2021) ; 408 mandats rapprochés ; 1 clé sans mandat gouvernemental en base (PA774954, début 16/10/2026, écartée). Les lignes AN sont identiques au snapshot stocké dans `officials.full` (ingestion du 14/12) : l'écart 407 / 408 ne vient pas d'un changement côté AN. L'audit du 15/12 n'est pas conservé dans le dépôt : le 408e mandat n'est pas identifié.

### `ingest:missions:valider-decrets` — 10 corrections « information fausse » → « mission validée » (#535)

```bash
yarn --cwd packages/ingest ingest:missions:valider-decrets --dry-run                 # défaut, rien écrit
DATABASE_URL=<base visée> yarn --cwd packages/ingest ingest:missions:valider-decrets --apply --backup <fichier>
DATABASE_URL=<base visée> yarn --cwd packages/ingest ingest:missions:valider-decrets --restore <fichier>
```

- Table figée dans `upsert/mission-validee-decrees.ts` : 10 ids de `mandate_corrections` (fournis dans le ticket #535), identité contrôlée (`an_id`, début du mandat), décret JORF par entrée. Lien écrit : `https://www.legifrance.gouv.fr/jorf/id/<JORFTEXT…>`.
- État attendu avant : décision `information_fausse`, `source_url` NULL, mandat `ministre` erroné. Après : `mission_validee`, lien du décret, mandat `charge_de_mission` non erroné, `previous_type` et `decided_by` conservés, note de traçabilité ajoutée. `mandates.start_date` n'est jamais modifiée.
- Une entrée dans un autre état, ou une identité qui ne correspond pas, fait refuser le run entier : rien n'est écrit. Une entrée déjà requalifiée est ignorée (second passage sans effet).
- `--apply` écrit d'abord la sauvegarde JSON (état avant des entrées à écrire), puis une entrée à la fois. La sauvegarde n'écrase jamais un fichier existant : une reprise doit passer `--backup <autre fichier>` (sinon refus avant écriture). Elle contient des ids de mandats et d'élus : `mission-validee-decrees-backup*.json` est gitignoré, ne pas la committer ni la copier dans le dépôt. Chaque entrée est écrite par une seule instruction SQL (correction et mandat) : si l'une des deux mises à jour ne touche pas exactement une ligne, l'instruction est annulée. Un échec arrête le run.
- Refus avant écriture si l'élu a déjà un autre `charge_de_mission` à la même date de début (clé unique `mandates_official_type_start_idx`).
- Contrôle après chaque run (dry-run, apply, restore) : nombre de lignes `information_fausse` sans `source_url` sur toute la table. Attendu : 0 après `apply` ; 10 après `--restore` (les lignes redeviennent `information_fausse` sans source).
- Sauvegarde tronquée (disque plein, interruption pendant l'écriture) : le fichier existe alors et `--apply` le refusera. Supprimer ce fichier après vérification, puis relancer, ou relancer avec `--backup <autre fichier>`. Ne jamais restaurer depuis un fichier incomplet. Équivalent SQL à lancer en lecture seule : `select count(*) from mandate_corrections where decision = 'information_fausse' and source_url is null;`
- `--restore` rétablit l'état de la sauvegarde pour les entrées requalifiées ; refusé si une entrée n'est plus dans l'état requalifié. Combinaison `--restore --dry-run` refusée (la restauration écrit).
- `DATABASE_URL` doit être passée explicitement : le script ne charge pas le `.env` racine (prod), et affiche l'hôte visé.
- Points à vérifier par Mathieu : les dates de début de deux élus (décret du 5 novembre, autre date du 3 circulant) ne concordent pas avec le décret ; `start_date` n'est pas touchée par ce script. Seul le décret du premier élu a été relu sur Légifrance.
- Constat du 18/12/2026, base de dev : les 10 mandats existent (même `an_id` et même début), mais les corrections n'ont pas les ids du ticket et sont déjà en `mission_validee` sans lien (requalification #522). Le script refuse donc sur dev ; il ne s'applique qu'à une base qui est encore en `information_fausse`.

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

L'étape `senat-votes` écrit aussi `votes.seat_number` depuis le `siege` de chaque scrutin (place du sénateur le jour du vote). Elle tourne dans le DAG `ingest-votes` (étape `votes-senat`, quotidienne), pas dans `ingest-senat`. Valide = entier de 1 à 348, unique dans le scrutin, sinon null. Un vote existant ne reçoit que le siège qui manque ou diffère (mise à jour groupée par scrutin, `seat_number` seul) ; sa position n'est jamais réécrite, et un siège source absent n'efface jamais un siège connu. Pas de commande de rattrapage : chaque passe quotidienne relit les sessions 2020 à 2026. Le compte `updated` de l'étape additionne votes créés et sièges complétés (un siège complété déclenche le rebuild du site) ; une seconde passe n'écrit rien. Le résumé et le journal indiquent le nombre de sièges complétés (`seats filled`).

Accepte `--only`, `--skip`, `--help`.

L'étape `senateurs` écrit `officials.full` seulement pour les fiches sans `an_id`. Pour une fiche AN+Sénat, `full` reste le JSON AN ; le JSON Sénat est archivé dans `data_provenance` (`source_table` = `senateurs`, clé = matricule). Avant #486, `full` était remplacé à chaque run.

### `ingest:senat:restore-an-full` — réparation AN+Sénat (#486)

```bash
yarn --cwd packages/ingest ingest:senat:restore-an-full --dry-run   # liste les fiches, n'écrit rien
yarn --cwd packages/ingest ingest:senat:restore-an-full --apply     # écrit full = JSON AN (data_provenance)
```

Restaure `officials.full` des fiches ayant `an_id` et `senat_id` depuis la provenance AN (`source_table` = `officials`, source « Assemblée nationale - Open Data »). Fiches sans provenance AN : non touchées, listées. Idempotent. Exige `--dry-run` ou `--apply` (sinon erreur) et affiche l'hôte visé. `DATABASE_URL` doit viser la branche voulue : le `.env` de la racine pointe vers la prod, ne pas lancer `--apply` sans l'avoir vérifié. Pas de sauvegarde ni de `--restore` : la trace du JSON Sénat est dans `data_provenance` (`senateurs`), le JSON AN écrasé n'est plus conservé hors de `full` après un run `--apply`.

### `ingest:communes` — Référentiel des communes (COG Insee, #642)

Commande annuelle lancée à la main (pas de DAG). Lit le Code officiel géographique de l'Insee et écrit `communes` et `commune_slug_redirects`. Ne charge pas le `.env` racine : `DATABASE_URL` doit être dans l'environnement.

```bash
DATABASE_URL=<url de dev> yarn --cwd packages/ingest ingest:communes --dry-run
DATABASE_URL=<url de dev> yarn --cwd packages/ingest ingest:communes
DATABASE_URL=<url de dev> yarn --cwd packages/ingest ingest:communes --millesime 2026 --dir <dossier hors dépôt>
```

- `--millesime` : défaut 2026. Un millésime sans article connu (`COG_ARTICLE_IDS`, `sources/insee-cog.ts`) exige `--dir`.
- `--dir` : dossier contenant `v_commune_<m>.csv`, `v_commune_comer_<m>.csv`, `v_departement_<m>.csv`, `v_region_<m>.csv`. Sans `--dir`, téléchargement depuis l'Insee.
- `--dry-run` : lit, compare et compte, sans écrire.
- Contrôles : en-têtes exacts (sinon échec, rien n'est écrit), codes valides, commune mère présente, jointure département et région, au moins 30 000 communes (fichier tronqué). Une nature de collectivité inconnue fait échouer la commande.
- Écriture : clé (`code_insee`, `type`). Une déléguée peut garder le code de sa commune nouvelle (584 cas). Un changement de nom d'une commune crée la redirection de l'ancien slug (les déléguées, associées et arrondissements n'en ont pas). Une ligne absente du millésime passe `is_active = false`, jamais supprimée. Communes d'outre-mer : seules les `COM` sont importées (CIR, DIS, CDM, CPT exclues et comptées).
- Rapport (JSON sur la sortie) : fichiers (taille, SHA-256), comptes par type, plan (insertions, mises à jour, désactivations), couverture des maires en exercice (codes sans ligne, codes sur commune déléguée ou associée, communes sans maire).
- Idempotence : une seconde exécution sur le même millésime ne prévoit aucune écriture.
- Tables : `communes`, `commune_slug_redirects` (écrites) ; `mandates` (lue, maires en exercice, `erroneous = false`).

### `ingest:email:purge` — purge des inscriptions e-mail (M32T4, #658)

Pas de source externe : lit et supprime dans `email_subscriptions`, `email_addresses` (adresses sans inscription restante). Lancée à la main, pas de DAG pour l'instant. Ne charge pas le `.env` racine : `DATABASE_URL` doit être dans l'environnement.

```bash
DATABASE_URL=<url de dev> yarn --cwd packages/ingest ingest:email:purge --dry-run
DATABASE_URL=<url de dev> yarn --cwd packages/ingest ingest:email:purge
DATABASE_URL=<url de dev> yarn --cwd packages/ingest ingest:email:purge --alerte-last-send 2027-04-10
DATABASE_URL=<url de dev> yarn --cwd packages/ingest ingest:email:purge --announced 2027-03-01
DATABASE_URL=<url de dev> yarn --cwd packages/ingest ingest:email:purge --abandoned
```

- Règles (`EMAIL_RETENTION`, `packages/shared/src/email-subscription-utils.ts`) : non confirmée depuis 7 jours après le consentement ; désinscrite (supprimée à cette purge, l'empreinte d'opposition reste) ; alerte confirmée, 30 jours après `--alerte-last-send` ; liste d'attente : supprimée si `--abandoned`, sinon 12 mois après `--announced`. Sans `--alerte-last-send`, aucune alerte n'est purgée (`alertePending` dans le rapport) ; sans `--announced` ni `--abandoned`, la liste d'attente n'est pas purgée (`waitlistPending`).
- `--alerte-last-send AAAA-MM-JJ` : date du dernier envoi de la campagne d'alerte, à renseigner à la clôture. Toute alerte confirmée est alors supprimée 30 jours après cette date, y compris une inscription faite après la clôture (décision à valider avant #662).
- Adresses sans inscription : supprimées seulement si non touchées depuis 24 heures (grâce, choix technique, voir `docs/DOMAINS.md`).
- `--dry-run` applique les mêmes critères, sans écrire. Sortie : nombre par règle et adresses orphelines. Code 1 sur erreur de base ou d'option.
- Tables : `email_subscriptions`, `email_addresses` (écrites) ; `email_opt_outs` (jamais purgée).
- Fréquence proposée : une fois par jour, en fin de journée, en DAG Dagu (à décider, non créé).

### `ingest:maires` — Maires

```bash
yarn --cwd packages/ingest ingest:maires
yarn --cwd packages/ingest ingest:maires --only maires
```

5 étapes (`MAIRES_STEP_NAMES` dans `src/cli.ts`) : `maires`, `maires-addresses`, `maires-photos`, `maires-elections`, `maires-social-scrape`

L'étape `maires-elections` (municipales 2008 à 2026) lit les mêmes deux CSV data.gouv.fr que l'étape `elections` de `ingest:an`, via `sources/elections-agregees.ts`. Source, licence et volumétrie : `docs/DATA-LICENSES.md`.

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
yarn --cwd packages/ingest ingest:parrainages          # toutes les élections configurées avec une adresse (2017 + 2022)
yarn --cwd packages/ingest ingest:parrainages 2022      # une seule année
yarn --cwd packages/ingest ingest:parrainages 2022 --dry-run                          # lit la base, compte, n'écrit rien en base (rapport et --list sont écrits)
yarn --cwd packages/ingest ingest:parrainages 2022 --report <fichier.json>            # rapport (compteurs, taux de rattachement)
yarn --cwd packages/ingest ingest:parrainages 2022 --list <fichier absolu hors dépôt> # lignes non rattachées (CSV, noms : hors dépôt)
```

Argument optionnel : année d'élection. Sans argument, ingère toutes les élections configurées dans `PARRAINAGES_ELECTIONS`. `--report` et `--list` exigent une année ; `--list` refuse un chemin relatif ou situé dans le dépôt.

Une élection configurée sans adresse (`url: null`, 2027 avant publication) n'est ni lue ni écrite : avertissement dans le journal, code de sortie 0, rapport avec `notPublished: true`. Le DAG `dagu-dags/ingest-parrainages-2027.yaml` n'a pas de planification (voir `docs/INGESTION-SCHEDULE.md`).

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

### `ingest:conseillers-municipaux` — RNE, tous les conseillers municipaux

```bash
yarn --cwd packages/ingest ingest:conseillers-municipaux --dry-run   # télécharge et parse (~65 Mo), affiche les volumes et les adjoints par rang, aucune connexion DB ni écriture
yarn --cwd packages/ingest ingest:conseillers-municipaux             # écrit (prod : exécuté le 20/12/2026, planifié trimestriellement, voir ci-dessous)
```

Une étape (`conseillers-municipaux`) : ~510 000 lignes, ~509 500 mandats `conseiller_municipal` après dédoublonnage (maire + maire délégué d'une commune nouvelle). Tous les conseillers sont ingérés, sans filtre de cumul ; les maires reçoivent un mandat de plus sur leur fiche. Écriture par lots de 1 000 lignes avec point de reprise (`~/.elupedia/checkpoints/upsert-conseillers-municipaux.json`) : un run interrompu se relance tel quel tant que le fichier source est inchangé (checkpoint lié à une empreinte du fichier ; un fichier différent repart du début).

**Exécution prod et planification.** Premier run en prod le 20/12/2026 (go de Mathieu, ce run seulement), après une branche de sauvegarde `prod-pre-cm-566` : 527 876 fiches (437 532 créées), 509 472 mandats `conseiller_municipal` au premier passage, 5 min 24 s, code 0, 0 rejet ; second passage : 8 mandats de plus, soit 509 480 au total. 11 mandats ignorés par la contrainte unique `(official, type, start_date)` (homonymes ou donnée source à vérifier), journalisés par le run ; voir `docs/KNOWN-ISSUES.md`. Planifié trimestriellement par `dagu-dags/ingest-conseillers-municipaux.yaml` (15 janvier, avril, juillet, octobre, 12:00 UTC, voir `docs/INGESTION-SCHEDULE.md`). Chaque run relit le fichier entier : les mandats d'une personne ou d'une commune présentes dans le fichier, mais dont le couple n'y figure plus, sont clôturés (règles dans `docs/DOMAINS.md`).

**Cible de la base et checkpoint.** Le checkpoint est aussi lié à la base cible : son `source` porte une empreinte de l'hôte et du nom de base de `DATABASE_URL` (`targetFingerprint`, `utils/checkpoint.ts` : hachée, sans identifiants ni hôte en clair). Un checkpoint posé sur la branche dev est donc ignoré par un run sur la prod (et réciproquement) : le run repart de zéro, avec un avertissement journalisé. Le fichier checkpoint reste local (HOME de la machine), il n'est pas une donnée de base : ne pas le considérer comme une protection contre une mauvaise cible. **Toujours passer `DATABASE_URL` explicitement** dans la commande : le `.env` racine pointe vers la prod et est chargé par défaut.

#### Lectures en une requête

Limite : le driver Neon HTTP refuse toute réponse au-delà de 64 MiB (erreur 507 « response is too large »). Une lecture sans limite de ~500 000 lignes (fiches `officials`, mandats d'un type) dépasse cette limite : c'est ce qui cassait tout second run dès que la base contenait les conseillers (constat sur la branche dev, 2026-12-20).

Helper : `utils/paged-select.ts`, `selectAllById(fetchPage, pageSize)`. Pagination keyset sur `id` croissant (`where id > curseur order by id limit n`), 20 000 lignes par page (`DEFAULT_PAGE_SIZE`, quelques Mo par page). Garde-fous : une page non triée, ou qui ne commence pas après le curseur (ORDER BY ou filtre oublié), fait échouer le run ; une ligne sans id aussi. `upsertConseillersMunicipaux` accepte `pageSize` pour les tests.

Appliqué (#575) : `reconcile-elections.ts` (officials et mandates), les upserts maires, conseillers départementaux, régionaux, arrondissement, EPCI, fde, membres-assemblee et membres-afe, ainsi que `main-decorations.ts`, `main-reconcile-decorations.ts`, `run-official-slug-repair.ts` et `backfill-mayor-history.ts`. Restent en une requête, sous la limite aujourd'hui : la liste est dans `docs/KNOWN-ISSUES.md`, entrée « Lectures non paginées ». Pour une nouvelle lecture de `officials` ou `mandates`, utiliser `selectAllById` avec `where(afterId === null ? undefined : gt(...))`, `orderBy(id)`, `limit(limit)`. Le filtre SQL prime quand il suffit (par type, par département).

Clé en double (#575) : quand deux fiches ont la même clé (même nom, prénom, naissance, ou même `anId`), la fiche dont l'`id` est le plus petit gagne. Règle commune : `putIfAbsent(map, clé, fiche)` (`utils/paged-select.ts`), premier écrit gagnant, l'ordre de lecture étant l'ordre d'`id` croissant. Avant #575, le dernier écrit gagnait, et l'ordre physique de la table décidait. Le résultat ne change que pour les clés réellement doubles (11 groupes sur dev, 22 fiches, déjà connus de `merge:duplicate-officials`). Les lectures de priorité 3 qui construisent une map par clé devront appliquer la même règle quand elles seront migrées. Le résolveur de rattachement (`official-resolver.ts`) n'est pas concerné : il ne choisit une fiche que si elle est seule. Les lignes rejetées (trop courtes, champ clé vide) sont comptées et journalisées, et leurs titulaires ne sont pas clôturés ; règles de clôture dans `docs/DOMAINS.md`. Hors du run complet `ingest` : seul le DAG `ingest-conseillers-municipaux` (`dagu-dags/`, trimestriel) l'exécute, ou la commande à la main. Détail et volumes dans `docs/DOMAINS.md`, « Source conseillers municipaux ».

Rang d'adjoint (#560) : `parseAdjointRank` (`sources/rne-conseillers-municipaux.ts`) lit le rang dans « Libellé de la fonction » (« 1er », « 2ème », variantes de casse, accents, féminin). Le dry-run affiche « Adjoints : N lignes (répartition par rang : 1e:… 2e:…) » sur les lignes valides du fichier (avant dédoublonnage) et « Adjoints au rang non reconnu : N lignes », avec les 10 premiers libellés distincts non reconnus s'il y en a. Constat au relevé du 2026-12-20 : 116 836 lignes d'adjoint, rangs 1 à 36, 0 libellé non reconnu. Le dry-run n'écrit rien.

Mandats d'adjoint (#561) : la même passe écrit un mandat `adjoint_maire` pour chaque ligne d'adjoint (même fiche et même commune que le mandat de conseiller, `rank` = rang lu, `start_date` = début de la fonction, à défaut début du mandat de conseiller). Le mandat de conseiller reste. Règle exacte : date de début de la fonction postérieure à celle du mandat en base (changement de rang ou de date) : clôture de l'ancien mandat à cette date et ouverture d'un nouveau, dans une même transaction. Date égale ou antérieure (rang corrigé, date corrigée, libellé de commune modifié) : mise à jour en place, sans nouveau mandat (une même date de fonction est une correction de donnée, pas un changement de mandature). Fonction perdue (fiche et commune présentes dans le fichier, pas de ligne d'adjoint pour le couple) : clôture à la date du run. Garde de clôture propre aux adjoints : on compte les lignes d'adjoint du fichier (rang reconnu), globalement (seuil 50 % des adjoints actifs) et par département (seuil 50 % des adjoints actifs du département) ; fichier sans aucune ligne d'adjoint lisible : aucune clôture, avertissement. Une ligne d'adjoint retirée du fichier clôt le mandat ; si elle revient à la passe suivante (même début), le mandat clos est rouvert, sans doublon ni oscillation.
Provenance : `data_provenance` n'est pas écrite par ce pipeline, comme pour les conseillers (alignement, pas de provenance propre aux adjoints). Les lectures des fiches et des mandats sont paginées (`selectAllById`). Les mandats d'adjoint sont publics depuis le retrait de la garde #573 par #562 (PR #584) (publication du 21/12/2026). Run prod des 20 et 21/12/2026 : 116 822 mandats `adjoint_maire` créés en 3 min 42 s ; second passage sans écriture. Répartition par rang en base : 1 : 34 673 ; 2 : 31 544 ; 3 : 21 634 ; 4 : 11 140 ; … ; 36 : 1. Écart de 14 lignes sur les 116 836 du dry-run : deux lignes d'adjoint pour le même couple (fiche, commune) ; une seule fonction par couple est retenue, la plus récente (règle révisée après revue ; explication des 14 couples dans `docs/DOMAINS.md`, « Source conseillers municipaux »).

### `ingest:senat:seats` — places dans l'hémicycle du Sénat (#511)

```bash
yarn --cwd packages/ingest ingest:senat:seats --dry-run                 # lit, compte, n'écrit rien
yarn --cwd packages/ingest ingest:senat:seats                           # écrit dans senate_seats
yarn --cwd packages/ingest ingest:senat:seats --accept-large-change     # renouvellement sénatorial
```

Lit `senateurs.json` (voir `docs/DOMAINS.md`, « Places dans l'hémicycle du Sénat »). Depuis #797, le site et les vidéos ne lisent plus cette table : les places affichées viennent de `votes.seat_number`. Idempotent : une seconde exécution sans changement donne 0 insérée, 0 supprimée.

Garde-fous (abandon avant toute écriture, message explicite) :

- moins de 300 sénateurs rattachés à une fiche (`officials.senat_id`) : bloquant, sans dérogation. Un `senat_id` vide ne vide donc jamais `senate_seats` ;
- plus de 20 suppressions et plus de 10 % des lignes actuelles : refusé, sauf `--accept-large-change` (un renouvellement sénatorial peut légitimement dépasser ce seuil) ;
- réponse non 2xx, tronquée, vide, ou moins de 300 places valides à la lecture : erreur, rien n'est écrit. Délai de la requête : 30 s.

En dry-run, les garde-fous sont signalés sans bloquer.

**Pourquoi le script ne charge pas `../../.env`** : c'est un choix délibéré. Les autres scripts `ingest:*` chargent la racine `.env`, qui pointe la base de production (ticket #447). Celui-ci lit `DATABASE_URL` uniquement dans l'environnement du processus : une exécution sur la base de dev se fait en passant la variable à la commande, sans fichier chargé. Ne pas ajouter `--env-file-if-exists` à ce script.

Branché dans le DAG `ingest-senat` (`dagu-dags/ingest-senat.yaml`, #517), le mardi à 01:30 UTC, juste après `ingest:senat`. Sans `--accept-large-change` : un changement massif arrête l'étape, à traiter à la main. Premier run en base : fait le 18/12/2026, 348 places insérées.

### `ingest:senat:candidacies`, `ingest:senat:resultats` — Sénatoriales 2026

```bash
yarn --cwd packages/ingest ingest:senat:candidacies   # pré-scrutin : candidatures
yarn --cwd packages/ingest ingest:senat:resultats     # post-scrutin : résultats, nouvelles fiches, mandats
```

Chaîne : candidatures (tour 1) → résultats (tour 2 + élus) → ouverture des mandats au 1er octobre et clôture des sortants → `ingest:senat` complète ensuite matricule et date de naissance.

Rattachement (#609, #762) : la source ne donne ni date de naissance ni matricule. Un élu n'est ni rattaché ni créé sur une clé nom + prénom ambiguë (plusieurs élus homonymes dans la source, ou plusieurs fiches en base sans sortant unique) : compteur `élus non rattachés`, journal `Non rattaché`. Une clé unique en base sans sortant au matricule n'est pas rattachée d'office, faute de date de naissance (compteur `non rattachés faute de date de naissance`, à rattacher par `ingest:senat` ou à la main). Un sortant réélu (marqué « (sortant) » sur la page des résultats) se rattache par son matricule Sénat et son mandat actif dans le département, même si son nom est partagé ; seul ce rattachement ferme le mandat de député de la fiche. Un sortant homonyme d'un élu non rattaché n'est pas clos (`sortants laissés ouverts`). `ingest:senat` (`upsert/senators.ts`) refuse aussi le repli sur slug quand la naissance diverge ou manque (compteur `non rattachés`).

### `ingest:senat:audit-homonymes` — audit des homonymes sénat (#609)

```bash
DATABASE_URL=<url de dev> yarn --cwd packages/ingest ingest:senat:audit-homonymes            # comptes seuls
DATABASE_URL=<url de dev> yarn --cwd packages/ingest ingest:senat:audit-homonymes --list <fichier hors dépôt>
```

Lecture seule, aucune écriture en base. `DATABASE_URL` passée explicitement (le `.env` racine pointe vers la prod, non chargé ici) ; sans elle, la commande s'arrête avec une erreur. Compte les clés nom + prénom partagées par plusieurs fiches, les mandats sénateur actifs et les mandats de député clos au 1er octobre 2026 qui touchent ces clés.

`--list <fichier>` écrit dans ce fichier, une ligne par fiche sur clé partagée seulement (les fiches sur une clé unique ne sont pas listées) : identifiant, clé nom + prénom, date de naissance, indicateurs. La sortie standard ne porte que les logs. Le fichier doit être neuf (refus s'il existe) et hors du dépôt (refus si le chemin est sous la racine du dépôt). Ce sont des noms : ne jamais les verser au dépôt ni au ticket.

### `ingest:senat:repair-homonymes` — réparation des rattachements sénateur ambigus (#617)

```bash
DATABASE_URL=<url de dev> yarn --cwd packages/ingest ingest:senat:repair-homonymes --list <fichier hors dépôt>                       # dry-run (défaut) : rien n'est écrit
DATABASE_URL=<url de dev> yarn --cwd packages/ingest ingest:senat:repair-homonymes --apply --backup <fichier hors dépôt> --list <fichier hors dépôt>
DATABASE_URL=<url de dev> yarn --cwd packages/ingest ingest:senat:repair-homonymes --restore <fichier de sauvegarde>
```

Répare les rattachements faits avant #609 sur clé nom + prénom. Source : état civil du Sénat (`ODSEN_GENERAL.json`, data.senat.fr, lecture). Deux règles, toutes leurs conditions requises ; un cas qui ne les remplit pas est listé « intact » avec sa raison et n'est pas touché.

- **mandat-erroné** : une fiche sans matricule Sénat porte un mandat sénateur ouvert ; sa naissance ne correspond à aucun sénateur de la clé ; la clé a un seul sénateur actif dans la source ; la fiche de ce sénateur (matricule, naissance concordante, mandat sénateur ouvert) existe. Retire les mandats sénateur ouverts de la fiche erronée. Une fiche qui reste sans aucun mandat est **listée comme orpheline** (comptes et fichier `--list`), sans être supprimée ni modifiée.
- **doublon** : la clé a un seul sénateur actif ; la fiche au matricule a une naissance qui diverge de la source de 7 jours au plus ; une seule fiche sans matricule ni AN ni europarl de la clé porte la naissance **exacte** de la source ; cette fiche n'a pas de mandat sénateur ouvert ; les deux fiches partagent un mandat (même type, même date de début). Le mandat commun seul ne suffit pas : c'est la naissance exacte de la source qui départage les homonymes, une naissance différente rend le cas intact. Fusion de la fiche sans matricule dans celle au matricule (`merge-duplicate-officials.ts`, option `pairs`), la fiche conservée reprend le slug final (`finalSlug`), sa naissance est corrigée à la source, et **les anciens slugs redirigent vers elle** (`official_slug_redirects`, #504). Pas de redirection si le slug final est déjà redirigé (pas de chaîne) ni si un ancien slug redirige déjà vers une autre fiche.

Dry-run par défaut : compte par règle et par raison d'ignorance, redirections prévues, fiches orphelines. Le dry-run simule la fusion et retire d'avance les paires qu'elle ignorerait (conflit d'identifiants, proposition bloquante) : ses comptes (fusions, redirections, mandats) sont ceux de l'apply. `--apply` exige `--backup` : la sauvegarde (état avant chaque mandat et chaque fiche fusionnée, avec ses lignes dépendantes et les redirections prévues) est écrite d'abord, en fichier neuf hors du dépôt. Une paire que la fusion ignore (conflit d'identifiants, proposition bloquante) n'est ni fusionnée, ni redirigée, ni corrigée : elle est comptée dans le bilan et inscrite dans la liste avec sa raison ; le code de sortie reste 0, le message de fin le signale. `--restore` supprime les redirections créées, puis remet l'état (upsert par identifiant, fiche conservée avant le doublon). Écritures non transactionnelles (driver HTTP Neon), appliquées paire par paire : retrait des mandats erronés, puis pour chaque doublon : fusion, puis naissance corrigée et redirections, avant la paire suivante. Reprise après interruption, exactement :

- Relançables sans réserve : le dry-run, `--list`, et `--restore` (upsert par identifiant et suppression des seules redirections de la sauvegarde : rejouable).
- Interruption avant la première fusion (seuls les retraits de mandats sont faits) : relancer `--apply` avec un nouveau `--backup` complète le run ; les retraits déjà faits ne sont pas rejoués, les doublons restants sont planifiés.
- Interruption après au moins une fusion : la reprise n'est PAS garantie. Entre la fusion d'une paire et sa naissance corrigée, un crash laisse un doublon supprimé que la planification ne voit plus : ni la naissance ni les redirections ne seraient complétées. Marche à suivre : `--restore <sauvegarde du run interrompu>` (remet fiches, lignes et mandats, supprime les redirections créées), puis `--apply --backup <nouveau fichier>`.
- Ordre des retraits et de la prédiction : en apply, les mandats erronés sont retirés avant les fusions ; le dry-run simule les fusions avant ce retrait. Pas de divergence attendue : la fiche dont le mandat est retiré n'est ni la fiche conservée (elle porte le matricule) ni le doublon (le planificateur écarte un doublon qui porte un mandat sénateur ouvert). Les propositions bloquantes ne lisent que les mandats du doublon.
  Sauvegarde et liste contiennent des noms et des dates : ne jamais les committer. Application en prod faite par Mathieu après relecture de la liste.

Lignes supprimées par la fusion : les lignes du doublon dont la clé naturelle (`NATURAL_KEYS`) existe déjà sur la fiche conservée (presse : même `source_url` ; intérêts : même type, entité, date ; mandats : même type et date de début). Les autres sont réaffectées.

### `ingest:mandats:repair` — plages vides et doublons sénateur (#759)

```
DATABASE_URL=<url de dev> yarn --cwd packages/ingest ingest:mandats:repair --rule plages-doublons --list <fichier hors dépôt>   # dry-run (défaut) : rien n'est écrit ; affiche le nombre d'opérations et l'empreinte du plan
DATABASE_URL=<url de dev> yarn --cwd packages/ingest ingest:mandats:repair --rule plages-doublons --apply --backup <fichier hors dépôt> --expect <n> --expect-hash <sha256>   # n et sha256 : relus dans le dry-run
DATABASE_URL=<url de dev> yarn --cwd packages/ingest ingest:mandats:repair --restore <fichier de sauvegarde>
```

`--apply` refuse, avant toute écriture, si le plan relu ne compte pas `--expect` opérations ou n'a pas l'empreinte `--expect-hash` : le plan n'a pas changé depuis le dry-run. Il écrit la sauvegarde, la relit et vérifie qu'elle contient les lignes prévues, puis supprime dans une seule transaction (`db.batch`). Si une suppression touche 0 ligne (garde refusée entre-temps), la commande s'arrête avec un message : les autres suppressions sont validées, le retour arrière est `--restore`.

Causes établies (base de dev, copie du 2027-01-01 ; source Sénat `ODSEN_ELUSEN` relue le même jour ; AN relu dans `officials.full`) :

- **47 mandats de maire à plage vide** (fin = début, mars et juin 2026) : `upsert/mayors.ts` clôt le prédécesseur à la date de prise de fonction du successeur, sans vérifier qu'elle est postérieure au début du prédécesseur. Quand les deux dates coïncident, la clôture donne une plage vide. Un seul cas de la base reste hors de cette règle (secrétaire d'État, 2016), traité par le circuit gouvernemental, non touché.
- **3 mandats de sénateur à plage vide** (2020) : la source `ODSEN_ELUSEN` publie elle-même trois lignes fin = début. Vérifié sur la source.
- **Chevauchements de mandats sénateur** : pas une ligne en double à la source. L'AN et le Sénat décrivent le même mandat avec des dates de début différentes (AN : souvent le 1er octobre ; Sénat : date réelle). Les deux lignes coexistent, car aucun rapprochement ne compare les mandats clos de deux sources. Sur 201 paires qui se chevauchent de plus de 30 jours (mandats de la base) : 8 sont des doublons nets (même fin, début à 10 jours près, un terme du Sénat publié tel quel) ; 187 lignes chevauchent un terme publié par le Sénat sans doublon net (fin ou début différents) ; 6 paires n'entrent dans aucune règle.

Règles de la réparation :

- `plage-vide` (maire et sénateur) : ligne supprimée, sauf si elle est référencée par `mandate_corrections` ou `mandate_proposals`, ou si la fiche n'aurait plus aucun mandat (listée « intacte »).
- `doublon-senat` : ligne sénateur qui ne correspond à aucun terme publié par le Sénat, face à un terme publié exactement (même fin, début à 10 jours près) : supprimée, même garde-fous.
- `chevauchement-senat` : non traité. Les 187 cas sont listés « intacts » avec la raison ; décision à prendre (voir ci-dessous).

**Pourquoi supprimer les lignes maire à plage vide plutôt que les clôturer en « fin constatée » (#778)** : une clôture à la date du constat donnerait à ce mandat une durée (début → date de la passe) qui chevaucherait le mandat du successeur, pris en fonction le même jour. Deux maires sur la même période seraient faux, et aucune date de fin n'est vérifiable : la source ne dit pas quand le prédécesseur a cessé. La ligne ne porte donc aucune information que le successeur ne couvre déjà. La suppression tient dans la durée : l'ingestion ne recrée une ligne maire que pour le titulaire RNE actuel (un seul par commune), et la garde de clôture ne produit plus de plage vide (voir « Ingestion corrigée » ci-dessous). Les lignes supprimées figurent dans la sauvegarde.

Tables qui référencent `mandates` : `mandate_corrections` (`mandate_id`, clé étrangère) et `mandate_proposals` (idem), sans cascade ; `data_provenance` (`source_table` = `mandates`, `source_record_id` = identifiant du mandat, sans clé étrangère). Une ligne citée par l'une de ces tables est refusée. Les autres tables ne portent pas d'identifiant de mandat.

Sauvegarde (`--apply` exige `--backup`) : fichier neuf hors dépôt, état complet de chaque ligne supprimée, empreinte de l'hôte de la base (jamais l'hôte lui-même). `--restore` réinsère les lignes et refuse une base dont l'empreinte ne correspond pas. Liste `--list` : identifiants et dates, sans nom.

Répétition sur la base de dev (2027-01-01, code de la tête de #779, `91b7d8f4`) : dry-run 44 plages + 8 doublons + 187 intacts ; `--apply` avec `--expect` faux (51 au lieu de 52), puis avec `--expect-hash` faux : refusés, sans sauvegarde ni écriture ; `--apply` avec sauvegarde : 52 lignes supprimées, `mandates` de 778 765 à 778 713 (maires 70 197 → 70 154, sénateurs 3 939 → 3 930) ; seconde passe : 0 à traiter ; `--restore` sur une base d'autre empreinte : refusé ; `--restore` : 52 lignes rétablies, empreinte de la table `mandates` identique à l'état de départ ; `--apply` final pour laisser la base réparée. `check:coherence` : « fin avant ou égale au début » 51 → 7 (6 intacts et un secrétaire d'État hors périmètre), chevauchements de mandats 260 → 252, total 820 → 765. Transaction : une instruction invalide au milieu d'un lot de deux clôtures n'applique rien (vérifié sur dev). Seconde passe de l'ingestion : `ingest:senat --only senateurs` (7 min) : 0 créé, 0 mis à jour, dry-runs à 0. Ce run réécrit `updated_at` des 3 732 mandats sénateur (comportement existant, sans effet sur les sitemaps, qui lisent `officials.updated_at`) : une empreinte de `mandates` ne se compare pas après une ingestion. L'AN et le RNE (maires) n'ont pas été rejoués : collecte longue.

Ordre en production (Mathieu, une étape après l'autre, base de production, hors ingestion en cours) :

1. `--rule plages-doublons --list <fichier hors dépôt>` (dry-run) : relire les comptes (référence dev : 44 plages, 8 doublons, 187 intacts ; la prod peut différer) et noter `n` et `sha256` affichés.
2. `--rule plages-doublons --apply --backup <fichier hors dépôt> --expect <n> --expect-hash <sha256>`.
3. Relancer le dry-run de l'étape 1 : 0 à traiter.
4. Garder le fichier de sauvegarde hors dépôt. Retour arrière : `--restore <fichier de sauvegarde>` (réinsère les lignes supprimées ; relancer sans effet).

La réparation ne fait pas de réouverture : elle ne touche que les lignes listées. Ne pas lancer une ingestion pendant l'application.

**Décision à prendre (non traitée par le code)** : faut-il retenir le Sénat comme source des mandats sénatoriaux (suppression des lignes AN qui chevauchent un terme publié par le Sénat) ? Les 187 lignes n'ont pas été touchées.

Ingestion corrigée (#759) : `upsert/mandate-match.ts` (règle 1 bis, sénateur clos à 10 jours près, rapprochement « tolérant » : la date de début n'est pas réécrite par l'AN) ; `upsert/officials.ts` et `upsert/senators.ts` (un intervalle vide publié par la source n'est pas écrit) ; `upsert/mayors.ts` (#778) : quand la prise de fonction du successeur n'est pas postérieure au début du prédécesseur, le prédécesseur est clos à la date du constat (passe du jour, où il ne figure plus au RNE), avec une ligne de provenance « fin constatée » (`data_provenance`, `source_table` = `mandates`, `rawData.motif` = `fin-constatee`, compteur `summary.endedConstatee`). Le successeur ne crée ainsi jamais deux maires en cours. Seul cas restant : prédécesseur commencé le jour même du constat, non clos, compté en `summary.skippedZeroLength` ; il se clôt à la passe suivante. Le rattrapage des lignes existantes reste la commande ci-dessus.

### `ingest:mandats:repair --rule deces` — mandats ouverts après décès (#760)

```
DATABASE_URL=<url de dev> yarn --cwd packages/ingest ingest:mandats:repair --rule deces --list <fichier hors dépôt>   # dry-run (défaut)
DATABASE_URL=<url de dev> yarn --cwd packages/ingest ingest:mandats:repair --rule deces --apply --backup <fichier hors dépôt> --expect <n> --expect-hash <sha256>
DATABASE_URL=<url de dev> yarn --cwd packages/ingest ingest:mandats:repair --restore <fichier de sauvegarde>
```

Règle : un mandat sans fin, d'un élu dont la fiche porte une date de décès, commencé avant ce décès, est clôturé à la date de décès. La ligne reste (mise à jour, pas de suppression). Un mandat commencé après le décès n'est pas touché (listé « intact »).

Cas de la base de dev (2027-01-01) : 3 mandats ouverts d'élus décédés, 3 lignes à clôturer (un mandat de chargé de mission commencé en 2002, un mandat de membre d'assemblée à statut particulier et un mandat de conseiller départemental, commencés en 2021). Dates de décès vérifiées dans la source : AN (`etatCivil.dateDeces` du dernier instantané `officials.full`) pour les trois, Sénat (`Date_de_deces`, `ODSEN_GENERAL`) pour le conseiller départemental, qui a aussi un matricule. Le RNE ne publie pas de date de décès. Les dates de décès de la base coïncident avec ces sources.

Ingestion (révisée #779) : `upsert/officials.ts` (`ingest:an`, étape `deputes`) ne clôt plus automatiquement un mandat que l'AN publie en cours pour un élu décédé. Un tel mandat est signalé dans le journal (« non clos automatiquement »). `endDateAfterDeath` ne rouvre jamais un mandat déjà clos d'un élu décédé (clôture par cette commande, ou postérieure au décès) : l'AN le republiant ouvert ne le rouvre pas (le rapprochement par date de début réécrivait `end_date` à vide). `upsert/senators.ts` ne rouvre pas un mandat clos (la fin déjà en base est conservée). Les upserts RNE (conseillers, membres d'assemblée) ne rapprochent que les mandats ouverts : ils ne rouvrent pas un mandat clos, et une même date de début tombe sur la contrainte unique (ligne ignorée, comptée).

Contrôle : `check:coherence`, règle `active_mandate_after_death` (existante), signale un mandat actif après décès (tolérance de 2 jours pour un mandat clos). Aucune fermeture automatique : un nouveau cas se traite par cette commande, après vérification des dates.

Répétition sur la base de dev (2027-01-01, code de la tête de #779) : dry-run 3 ; `--expect` faux (2 au lieu de 3) puis `--expect-hash` faux : refusés, sans écriture ; `--apply` avec sauvegarde : 3 clôtures à la date de décès ; seconde passe : 0 à traiter ; `--restore` : 3 lignes rétablies, empreinte de la table `mandates` identique à l'état de départ ; `--apply` final. `check:coherence`, règle « mandat encore actif après décès » : 7 → 4. Les 4 restants sont des mandats clos plus de 2 jours après le décès (trois mandats de maire, un de conseiller communautaire), hors de ce ticket, non touchés : à traiter à part.

Ordre en production (Mathieu) : 1) dry-run `--rule deces --list <fichier hors dépôt>`, vérifier les trois cas, noter `n` et `sha256` affichés ; 2) `--rule deces --apply --backup <fichier hors dépôt> --expect <n> --expect-hash <sha256>` ; 3) `check:coherence` : plus aucun mandat ouvert après décès (les cas restants sont des mandats clos plus de 2 jours après le décès, voir la répétition ci-dessus) ; 4) garder la sauvegarde hors dépôt. Retour arrière : `--restore <fichier de sauvegarde>`.

### `ingest:press:maires`, `ingest:press:conseillers-dep` — Presse, tous mandats

```bash
yarn --cwd packages/ingest ingest:press:maires --limit 1500
yarn --cwd packages/ingest ingest:press:maires --department 94
yarn --cwd packages/ingest ingest:press:maires --type conseiller_departemental
```

Malgré son nom, couvre tous les types de mandat (1500 élus vivants aléatoires par défaut, les moins récemment vérifiés d'abord via `officials.press_checked_at`).

### `ingest:photos`, `ingest:hatvp-status`, `ingest:decorations`, `ingest:factchecks`, `ingest:madada`, `ingest:wikipedia`

```bash
yarn --cwd packages/ingest ingest:photos        # sauvegarde S3 des photos officielles (hôtes en liste blanche `PHOTO_HOSTS`, redirections revalidées, jpeg/png/webp/gif et 5 Mo maximum : voir DOMAINS.md)
yarn --cwd packages/ingest ingest:hatvp-status  # statut de publication des déclarations HATVP (scraping)
yarn --cwd packages/ingest ingest:decorations   # Légion d'honneur, ONM, Médaille militaire (base Léonore) ; rattachement sur nom + date de naissance
yarn --cwd packages/ingest reconcile:decorations   # revérifie les rattachements existants (dry-run ; --apply, --backup, --restore)
yarn --cwd packages/ingest ingest:factchecks    # Google Fact Check API (clé GOOGLE_FACTCHECK_API_KEY requise)
yarn --cwd packages/ingest ingest:madada        # demandes CADA par commune via MaDaDa.fr (cache madada-cache.json)
yarn --cwd packages/ingest ingest:wikipedia     # lien Wikipédia via Wikidata (SPARQL) ; --dry-run affiche les correspondances sans rien écrire
```

`ingest:decorations` fait une recherche Léonore par nom de famille distinct (~46 000) plus une requête par fiche candidate. La cadence est volontairement lente — 250 ms entre deux recherches, 200 ms entre deux fiches — donc un run complet dure plusieurs heures. Un refus d'accès du service (401, 403, 429) n'est pas traité comme l'échec d'un nom : après cinq refus consécutifs le run s'arrête, écrit les noms déjà cherchés dans `.decorations-progress.json` (ignoré par git) et le run suivant reprend là. L'état est abandonné au bout de 7 jours, pour qu'un run interrompu une fois ne fasse pas sauter ces noms indéfiniment. Léonore refuse l'accès depuis le 1er décembre 2026 : voir `KNOWN-ISSUES.md`.

`ingest:wikipedia` ne cherche plus élu par élu. Il récupère en une dizaine de requêtes SPARQL sur `query.wikidata.org` l'index des Français ayant exercé une fonction (P39) et disposant d'un article frwiki, avec leur date de naissance — ~18 000 personnes nées entre 1900 et 2009 — puis rapproche en mémoire (`sources/wikidata-fr-articles.ts` et `wikipedia-match.ts`). Jusqu'au 3 décembre 2026, c'étaient deux appels à l'API action par élu, soit ~160 000 requêtes et ~24 h par run ; un run complet prend maintenant cinq à dix minutes selon la forme de WDQS. Deux points qui ne sont pas des détails :

- **Le découpage par décennie de naissance.** En une seule requête, WDQS répond en ~50 s… ou coupe le flux en laissant un HTTP 200 au corps tronqué. `parseSparqlArticles` refuse un corps illisible au lieu de rendre un index partiel — sans ce garde-fou, un run « réussi » pourrait n'avoir vu qu'une partie de Wikidata. Le cas se produit une à deux fois par run, pas en théorie. Une tranche qui échoue encore après son rejeu est coupée en deux, jusqu'à l'année (`fetchSlice`) : certaines tranches échouent de façon déterministe, et sans ce découpage une seule décennie ferait échouer tout le run. Détail dans `KNOWN-ISSUES.md`.
- **La date de naissance est obligatoire pour rapprocher.** Le nom seul se trompait quatre fois sur cinq : mesuré sur la tranche 1950-1969, 15 articles retenus dont 12 portaient une autre date de naissance que l'élu (un footballeur, un musicologue, un illustrateur, un rugbyman, un homme d'affaires). Les élus sans date de naissance — 1 sur 79 289 — ne sont donc jamais rapprochés, et un nom menant à deux articles de même date est écarté plutôt que tranché au hasard.

Demander le titre de l'article (`schema:name`) ou le libellé Wikidata (`rdfs:label`) triple le temps de requête : le nom vient du dernier segment de l'URL de l'article, qui est ce titre à l'encodage près.

Rendement attendu : faible. Le périmètre restant est surtout composé de maires de petites communes et de conseillers communautaires, qui n'ont pas d'article — 9 correspondances pour 79 289 élus sans lien au 3 décembre 2026 (run à blanc de 9 min 36 s, 0 ambiguïté, 1 élu sans date de naissance). Un run qui trouve peu n'est donc pas une panne. `--dry-run` interroge et rapproche sans écrire ni liens ni rapport de changements : c'est la façon de relire les correspondances avant de les poser en base.

### `ingest:photos:credits` — crédit des photos Commons (#727)

```bash
DATABASE_URL=<url de dev> yarn --cwd packages/ingest ingest:photos:credits                                  # dry-run (défaut) : rien n'est écrit
DATABASE_URL=<url de dev> yarn --cwd packages/ingest ingest:photos:credits --limit 200 --apply --backup <fichier hors dépôt>
DATABASE_URL=<url de dev> yarn --cwd packages/ingest ingest:photos:credits --restore <fichier de sauvegarde>
```

Lit, dans l'API Commons par lots de 50 titres (une pause de 1 s entre lots, trois tentatives par lot), l'auteur, la licence et son adresse, et la page du fichier de chaque fiche dont `photo_url` est Commons. Écrit `officials.photo_credit_*` seulement. La photo et la copie S3 ne sont pas touchées. Toutes les fiches Commons sont relues : une valeur déjà à jour n'est pas réécrite, une valeur fausse (auteur supposé par Commons) est corrigée. `--limit n` borne l'échantillon lu (dry-run et apply ; sans effet sur `--restore`). `--apply` exige `--backup` : valeurs avant écriture et valeurs écrites, fichier neuf hors du dépôt. `--restore` remet les valeurs d'avant, fiche par fiche, seulement si la fiche porte encore la valeur écrite par `--apply` ; une fiche modifiée depuis, ou absente, est laissée telle quelle et comptée. Un lot en échec ou un fichier absent de Commons ne touche pas sa fiche : relancer le script la reprend. Le User-Agent est générique (`Elupedia/1.0 (https://www.elupedia.fr)`), sans contact personnel. La liste des fiches n'est jamais journalisée, seuls les compteurs. Le script ne lit pas `.env` : `DATABASE_URL` doit venir de l'environnement. La même lecture est faite à l'ingestion des maires (`upsert/mayor-photos.ts`).

Application en prod faite par Mathieu, après un dry-run et un apply sur dev : `DATABASE_URL=<url de prod> yarn --cwd packages/ingest ingest:photos:credits --apply --backup <fichier hors dépôt>`. Durée attendue : quelques secondes de lecture Commons et une écriture par fiche (moins d'une minute pour les 218 photos Commons de la base de dev du 2026-12-31).

### `ballot-themes` — classification thématique des scrutins (M23T4)

```bash
yarn --cwd packages/ingest ballot-themes:seed        # synchronise le référentiel de thèmes (idempotent) ; avant tout classement
yarn --cwd packages/ingest ballot-themes --dry-run   # mesure seule : taux de scrutins classés par chambre, échantillon pour contrôle
yarn --cwd packages/ingest ballot-themes             # écrit ballot_themes (method = 'keyword'), en remplaçant les seuls liens calculés précédemment
```

Périmètre AN, Sénat et Parlement européen (`src/run-ballot-themes.ts`, référentiel `packages/shared/src/themes.ts`). Commande manuelle, hors DAG. Détail dans `docs/DOMAINS.md`, « Présidentielle 2027 : propositions et votes ».

### Outils de maintenance

```bash
yarn --cwd packages/ingest reconcile                     # rattache candidats et parrainages aux élus ; marque le reste no_match / ambiguous (laisse intact le no_official posé dans l'admin)
yarn --cwd packages/ingest reconcile --dry-run           # idem sans rien écrire ; compte par règle (district, department, department_alias, sole_candidate) et par motif de rejet
yarn --cwd packages/ingest dedupe:committees --dry-run   # fusionne « nom » et « nom (abrégé) »
yarn --cwd packages/ingest check:coherence               # contrôles métier, lecture seule
yarn --cwd packages/ingest merge:duplicate-officials     # dry-run : fiches en doublon (même nom + naissance)
yarn --cwd packages/ingest merge:duplicate-officials --apply   # fusionne : garde la fiche la plus sourcée, supprime l'autre
yarn --cwd packages/ingest merge:duplicate-officials --apply --slug exemple-elu   # une seule paire (slug d'une des deux fiches)
# Correction des slugs élus (#504, lot 2). Périmètre : écarts « ç → nn », « ñ », « À », tirets finaux. Exclus et listés « à trancher » : 12 cibles déjà occupées, 2 cas nom/slug, 2 fiches à parenthèse dans last_name, et toute cible qui est un ancien slug de `official_slug_redirects` (#608, lue par le runner, une requête par run ; jamais réattribuée). Une fiche dont le slug courant est déjà un ancien slug redirigé est aussi listée à trancher, sans écriture (garde #608 : sinon l'insertion de l'alias viole la clé primaire et le run s'arrête). Les suffixes orphelins restent intacts.
# DATABASE_URL doit être dans l'environnement : le script ne charge pas le .env racine (prod).
yarn --cwd packages/ingest ingest:official-slugs --dry-run   # liste corrections et cas à trancher, n'écrit rien ; affiche le nombre et l'empreinte (sha256)
yarn --cwd packages/ingest ingest:official-slugs --dry-run --list <liste>   # idem, plus la liste TSV (fichier hors dépôt, refus s'il existe)
yarn --cwd packages/ingest ingest:official-slugs --apply --journal <journal> --expect <n> --expect-hash <sha256> [--list <liste>]   # refus sans rien écrire si le plan ne compte pas <n> corrections ou si son empreinte diffère ; <journal> (et <liste>) absents, écrit avant la première correction ; une transaction par fiche : alias dans official_slug_redirects + officials.slug
```

Les options d'écriture du lot 2 ont le même sens et les mêmes refus que celles des suffixes (`--journal`, `--expect`, `--expect-hash` exigent `--apply` ; `--apply` exige les trois). `--journal` et `--list` doivent être hors du dépôt git et absents : le script refuse un chemin situé dans un dépôt. Un journal du lot 2 se restaure avec `--restore <journal>` (section suffixes ci-dessous) : l'ancien slug est remis, l'alias créé par l'application est retiré, et une fiche modifiée depuis est signalée sans être touchée.

Suffixes orphelins (#553) : fiche « base-N » dont la base est libre. Mode `--suffixes` de la même commande (sans `--suffixes` : lot 2, ci-dessus). Règles : base libre (ni `officials.slug` ni `official_slug_redirects`), base = `officialSlug(prénom, nom)` exactement, un seul candidat pour la base (sinon ambigu, rien n'est écrit).

Attribution des slugs (#608) : toute création de fiche passe par `packages/ingest/src/upsert/slug-pool.ts`, qui considère comme pris les slugs de `officials` et les anciens slugs de `official_slug_redirects`. Un ancien slug redirigé n'est donc plus réattribué (suffixe `-1`, `-2`… à la place). Une lecture de `official_slug_redirects` par run, jamais une requête par fiche. Le test `slug-pool.test.ts` est une vérification par expressions régulières sur le texte, pas une garde AST. Il lit les fichiers `upsert/*.ts` (sauf `slug-pool.ts` et les tests), les `run-*.ts` et `backfill-mayor-history.ts`, et échoue si : (a) un de ces fichiers déclare `uniqueSlug` ou `uniqueSlugInDb` (fonction, `const`, `let` ou `var`) ; (b) une variable dont le nom contient « slug » est initialisée par `new Set`, sauf `new Set(await loadRedirectSlugs(…))` ou `loadTakenSlugs(…)` ; (c) un fichier qui appelle `uniqueSlug` ou `uniqueSlugInDb` n'importe pas `slug-pool.js` ou n'appelle pas `loadTakenSlugs(`, `loadRedirectSlugs(` ou `uniqueSlugInDb(`. Il ne détecte donc pas un ensemble local dont le nom ne contient pas « slug » (ex. `taken`), ni un allocateur écrit sous un autre nom. La levée de la mention « ne pas lancer `--apply` » de #553 suppose cette livraison ; l'application en prod reste soumise à la validation de Mathieu (procédure ci-dessous).

Suspendre les DAG d'ingestion (Dagu, voir `docs/INGESTION-SCHEDULE.md`) pendant toute l'application : aucune allocation ne doit avoir lieu entre le dry-run et la fin des vérifications.

Commandes :

Dry-run, lecture seule : plan, comptes par catégorie, empreinte sha256. N'écrit rien. `<liste>` ne doit pas exister.

```bash
yarn --cwd packages/ingest ingest:official-slugs --suffixes --dry-run --list <liste>
```

Application : refus, sans rien écrire, si le plan ne compte pas `<n>` corrections ou si son empreinte diffère de `<sha256>`. `<journal>` et `<liste>` ne doivent pas exister ; le journal est écrit avant la première correction.

```bash
yarn --cwd packages/ingest ingest:official-slugs --suffixes --apply --journal <journal> --expect <n> --expect-hash <sha256> --list <liste>
```

Restauration, dry-run par défaut : relit le journal et l'état courant, n'écrit rien. Un journal abîmé (JSON invalide, empreinte absente ou différente de ses corrections, fiche figurant deux fois) est refusé sans rien écrire. Le journal peut venir du lot 2 ou des suffixes.

```bash
yarn --cwd packages/ingest ingest:official-slugs --restore <journal>
```

Contrôle de cible : l'hôte noté dans le journal doit être celui de `DATABASE_URL`. Sinon, `--restore <journal> --apply` refuse avant toute écriture (hôtes affichés sans identifiants) ; le dry-run n'affiche qu'un avertissement. Un journal sans hôte est traité de même : la cible ne peut pas être vérifiée.

Restauration écrite : les fiches signalées par le dry-run ne sont pas touchées ; les autres sont restaurées. Codes de sortie : 0 si toutes les fiches sont traitées ; 2 si des fiches signalées restent à traiter à la main (le message en donne le nombre) ; 1 en cas d'erreur d'écriture, avec le nombre de fiches restaurées et le nombre restant à traiter. Une relance de la même commande termine le travail.

```bash
yarn --cwd packages/ingest ingest:official-slugs --restore <journal> --apply
```

**Statut : appliqué en production le 2027-01-01** (par Mathieu, lot 2 puis suffixes). Lot 2 (#504) : 104 corrections à 12:50 UTC. Suffixes (#553) : 1 310 corrections à 12:55 UTC. `official_slug_redirects` : 2 lignes avant, 1 416 après ; 0 doublon de slug, 0 alias en conflit, 0 alias orphelin. Sauvegarde : branche Neon `prod-avant-slugs-2027-01-01`. Contrôle HTTP : 20 redirections tirées au hasard, toutes en 301 vers la bonne fiche, puis 200. Restent non corrigés : 29 cas du lot 2 (25 dont la cible est portée par une autre fiche, 2 parenthèses dans le nom, 2 écarts nom/slug), 2 suffixes ambigus, 11 non tranchés. Les étapes ci-dessous restent la procédure de référence, pour un rejeu ou un retour arrière.

Ordre complet de la mise en production (#504 lot 2, puis #553 suffixes), par Mathieu. Ne rien lancer avant les prérequis.

- P0. Prérequis : #750 fusionnée et déployée sur la prod (elle corrige les slugs en dur de la présidentielle 2027 ; sans elle, une correction casse des liens) ; #751 fusionnée.
- P1. Suspendre les DAG d'ingestion (étape 2 ci-dessous), puis créer la branche Neon de sauvegarde (étape 3). Une seule fois, avant tout `--apply`.
- P2. Lot 2 (sans `--suffixes`) : dry-run prod, relecture de la liste, comptage des alias N0, `--apply` avec un journal `journal-504-prod-<k>.json`, puis vérifications (alias = N0 + `<n>`, requêtes HTTP de l'étape 8). Référence dev relue le 2027-01-01 : 104 corrections, 29 à trancher, empreinte `514c97a6383b7e00fc1198fce9fc3deba58f6fffe38b6a3483ecd10725d6a5e0`. Ces valeurs ne valent que pour la copie de dev : le dry-run prod fait foi.
- P3. Suffixes (#553) : les étapes 1 à 12 ci-dessous, avec N0 recompté après le lot 2 (il inclut les alias du lot 2). Chaque `--apply` est précédé de son dry-run, relu.
- P4. Retour arrière : ordre inverse de l'application. D'abord les journaux des suffixes, puis ceux du lot 2. Chaque journal : dry-run de la restauration, relecture, puis `--restore <journal> --apply`. Contrôle du compte d'alias à la fin.

Le lot 2 reprend les mêmes garde-fous et la même forme de commandes (`--journal`, `--expect`, `--expect-hash`, `--list` hors dépôt) :

```bash
DATABASE_URL=<prod> yarn --cwd packages/ingest ingest:official-slugs --dry-run --list <liste-504>
DATABASE_URL=<prod> yarn --cwd packages/ingest ingest:official-slugs --apply --journal <journal-504-prod-k> --expect <n> --expect-hash <sha256> --list <liste-504>
```

Étapes du lot des suffixes (#553) : `<prod>` désigne la `DATABASE_URL` de prod, passée sur la ligne de commande seulement ; aucun fichier ne doit la contenir. Chaque tentative d'application a son propre journal : `journal-553-prod-1.json`, puis `-2`, etc. Un journal n'est jamais réutilisé ni supprimé avant la dernière étape.

1. Relire la liste du dry-run de dev. Comptes mesurés sur la copie de dev à la répétition du 2027-01-01 : 1 310 corrigeables, 43 044 base prise, 2 ambigus, 52 non tranchés, 0 déjà redirigé (la valeur 43 046 de l'ancienne copie ne se retrouve plus). Sur ces 52 non tranchés, 41 sont corrigées par le lot 2 (#504) appliqué avant ; il en reste 11, constatées en prod après application (voir le statut en tête de section). Ces chiffres sont une référence seulement : l'empreinte de référence est celle du dry-run **prod** relu par Mathieu à l'étape 5, pas celle du dry-run de dev (elles ne coïncident que si la prod n'a pas bougé depuis la copie). Sans validation, ne rien écrire.

2. Suspendre les DAG d'ingestion (Dagu).

3. Créer une branche Neon de sauvegarde depuis la prod (console Neon) et noter son identifiant.

4. Compter les alias avant l'application. Noter la valeur N0 :

   ```sql
   SELECT count(*) FROM official_slug_redirects;
   ```

5. Dry-run prod. Noter le nombre de corrections et l'empreinte : ce sont les valeurs de référence `<n>` et `<sha256>`. Si elles diffèrent de l'étape 1 sans raison connue, arrêter.

   ```bash
   DATABASE_URL=<prod> yarn --cwd packages/ingest ingest:official-slugs --suffixes --dry-run --list <liste>
   ```

6. Application, avec `<journal>` = `journal-553-prod-<k>.json` (nouveau numéro à chaque tentative). Le journal est écrit avant la première correction. Si la commande échoue, elle indique combien de corrections ont été validées. Ne pas la relancer telle quelle : les garde-fous ne correspondent plus. Refaire les étapes 5 et 6 avec le nouveau journal ; le journal précédent reste, et sera utilisé par la restauration si besoin.

   ```bash
   DATABASE_URL=<prod> yarn --cwd packages/ingest ingest:official-slugs --suffixes --apply --journal <journal> --expect <n> --expect-hash <sha256> --list <liste>
   ```

7. Compter les alias après l'application. La valeur doit être N0 + `<n>`. Pour quelques anciens slugs du journal, aucune ligne ne doit être renvoyée :

   ```sql
   SELECT count(*) FROM official_slug_redirects;
   ```

   ```sql
   SELECT id FROM officials WHERE slug = '<ancien slug>';
   ```

8. Vérification HTTP sur un exemple du journal (`<base>` = nouveau slug, `<base>-N` = ancien). Le cache CDN peut garder une ancienne réponse jusqu'à une heure : si un résultat semble faux, attendre l'expiration avant de conclure. Quatre requêtes, une par bloc :

   ```bash
   curl -sI https://www.elupedia.fr/elus/<base>
   ```

   Attendu : 200.

   ```bash
   curl -sI https://www.elupedia.fr/elus/<base>-N
   ```

   Attendu : 301, `Location` vers `/elus/<base>`.

   ```bash
   curl -sI https://www.elupedia.fr/elus/<base>-N/embed
   ```

   Attendu : 301 vers `/elus/<base>/embed`.

   ```bash
   curl -sI https://www.elupedia.fr/api/og/official/<base>-N.png
   ```

   Attendu : 301 vers `/api/og/official/<base>.png`. Ouvrir aussi la fiche `<base>` dans un navigateur : la page doit afficher l'élu.

9. Tests e2e : repérer les slugs suffixés codés en dur, mettre à jour ceux qui figurent dans le journal, puis lancer les e2e. Fait dans la PR de mise à jour de la doc (slugs courants dans `packages/e2e/tests/` et `packages/site/src/lib/presidentielle-2027.ts`). Sur la base de dev, ces e2e ne passent qu'après recopie depuis la prod (la dev porte encore les anciens slugs).

   ```bash
   grep -rnE "/elus/[a-z0-9-]+-[0-9]+" packages/e2e/tests
   ```

10. Mettre à jour `docs/KNOWN-ISSUES.md` : l'entrée « Suffixes orphelins » est à retirer une fois la prod vérifiée, et les chiffres de cette page sont à réviser.

11. Relancer les DAG d'ingestion.

12. Dernière étape, après la période de vérification (au minimum une heure pour le cache CDN, et les e2e de l'étape 9 passés) : supprimer tous les journaux et la liste. Ils contiennent des noms encodés dans les slugs, et ils restent la référence du retour arrière tant que la vérification n'est pas close.

    ```bash
    rm <journal-1> <journal-2> <liste>
    ```

Adapter la liste des journaux au nombre de tentatives.

Retour arrière, si une vérification échoue ou si l'application s'interrompt.

Comportement du code : chaque fiche est décidée avant la première écriture. L'alias n'est retiré que si la fiche porte l'ancien slug au moment de la suppression (même lot que la remise) : une fiche modifiée entre la lecture et l'écriture garde son alias. Une fiche dont l'ancien slug a été repris par une autre fiche, ou dont aucun slug ne la désigne (fiche modifiée depuis l'application), est signalée et n'est ni restaurée ni modifiée ; les autres sont restaurées. Le dry-run liste ces fiches. L'écriture se fait ensuite fiche par fiche : une panne en cours laisse un état partiel. Relancer la même commande de restauration termine le travail (idempotent : une fiche déjà restaurée ne donne plus que la suppression de son alias, et une redirection déjà supprimée à la main est sans effet).

Les fiches corrigées par deux tentatives successives sont disjointes : chaque journal se restaure séparément, avec sa propre commande. Ordre du retour arrière complet : les journaux des suffixes (`journal-553-prod-*`) d'abord, puis ceux du lot 2 (`journal-504-prod-*`), chacun avec son dry-run relu avant le `--apply`.

1. Dry-run de la restauration, pour chaque journal. Relire la liste.

   ```bash
   DATABASE_URL=<prod> yarn --cwd packages/ingest ingest:official-slugs --restore <journal-1>
   ```

   ```bash
   DATABASE_URL=<prod> yarn --cwd packages/ingest ingest:official-slugs --restore <journal-2>
   ```

2. Écriture, pour chaque journal. Si une fiche est signalée (ancien slug repris ou fiche modifiée), elle n'a pas été touchée : trancher à la main, ou restaurer la branche de sauvegarde (étape 3 de l'application).

   ```bash
   DATABASE_URL=<prod> yarn --cwd packages/ingest ingest:official-slugs --restore <journal-1> --apply
   ```

   ```bash
   DATABASE_URL=<prod> yarn --cwd packages/ingest ingest:official-slugs --restore <journal-2> --apply
   ```

3. Vérifier que le compte d'alias revient à N0 :

   ```sql
   SELECT count(*) FROM official_slug_redirects;
   ```

Autres outils de maintenance :

```bash
yarn --cwd packages/ingest rebuild:site --report ingest-report-an.json   # lance le workflow rebuild-site (GitHub) si le rapport a des changements
yarn --cwd packages/ingest debug:group-directories       # valide la config des annuaires de groupes (src/config/group-directories.ts) et liste les sources activées ; lecture seule, sans réseau
yarn --cwd packages/ingest debug:group-directories:match # télécharge les listes de membres, rapproche avec la base et affiche le taux par groupe ; lecture seule (réseau + SELECT)
yarn --cwd packages/ingest ingest:group-directories --dry-run   # calcule les liens à écrire sans rien écrire
yarn --cwd packages/ingest ingest:group-directories     # écrit les liens en pending (external_links, data_provenance)
```

### Contrôle de cohérence : fiches élu sans mandat (#556)

`yarn --cwd packages/ingest check:coherence` (lecture seule, `src/check-coherence.ts`) compte et liste les fiches `officials` sans aucune ligne dans `mandates`. Clé : `official_without_mandate`.

- **Sens** : le site répond 404 à une fiche sans aucune ligne de mandat (#551), et l'exclut des sitemaps (#552). Une fiche de ce type n'est donc jamais servie ; elle est invisible sauf dans l'admin. La règle est un garde-fou : toutes les ingestions créent l'élu avec ses mandats.
- **Critère** : anti-jointure `not exists (select 1 from mandates m where m.official_id = o.id)`. Aucun filtre sur les dates : un mandat échu ou dont toutes les dates sont erronées est une ligne, donc la fiche n'est pas signalée (même règle que le site).
- **Sortie** : compte exact (`count(*) over ()` dans la même requête) et liste de 200 fiches au plus. Chaque ligne donne le slug (dérivé du nom, mais sans nom affiché), l'id, la date `updated_at` au jour et la source. `officials` n'a pas de `created_at` : `updated_at` en tient lieu, et il se décale à chaque ré-ingestion de la fiche. Il ne date donc pas la création.
- **Source** : déduite des identifiants open data (`an_id`, `senat_id`, `europarl_id`), pas stockée. « aucune (RNE ou saisie) » signifie seulement qu'aucun de ces trois identifiants n'est renseigné. `data_provenance` n'est pas jointe, car ses `source_record_id` ne sont pas l'id de la fiche.
- **Base lue** : `check:coherence` charge le `.env` de la racine s'il existe (comportement antérieur, inchangé), qui pointe vers la prod. Pour viser une autre base (par exemple la branche de dev), passer `DATABASE_URL` dans l'environnement de la commande : une variable déjà définie n'est pas remplacée par le `.env`. Exemple : `DATABASE_URL='<url de la branche>' yarn --cwd packages/ingest check:coherence`. Ne pas écrire l'URL dans un fichier.
- **Gravité** : comme les autres contrôles comptés, il n'y a pas de niveau. Toute fiche signalée fait sortir la commande en code 1.
- **Coût** : une seule requête, sans chargement en mémoire. Mesure locale sur un Postgres 16 jetable (528 k fiches, environ 780 k mandats) : comptage d'environ 170 ms. Sur la base de dev (#758, 2027-01-01) : 1,3 s à 2,2 s pour l'ensemble des contrôles, soit la moitié de la version précédente (qui faisait une seconde requête de comptage).
- **Que faire si elle signale quelque chose** : ne rien supprimer ni rattacher à la main. Identifier l'origine (fiche d'une ingestion interrompue, fusion de doublons, purge de mandats). Le traitement (suppression, fusion, rattachement) relève d'un ticket séparé, validé par Mathieu selon le volume et l'origine.

### Contrôles de cohérence : règles, tolérances et comptage (#758)

Chiffres mesurés sur la base de dev (copie de la prod du 2026-12-30), par requêtes de lecture seule. Chaque règle donne un total exact ; seuls les cas comptés entrent dans le total et dans le code de sortie. Un cas hors total (`counted: false`) est affiché avec la mention « hors total », jamais seulement par sa couleur.

| Clé                               | Règle                                                                                                                          | Comptée          | Audit 2027-01-01 (total avant) | Après #758 |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | ---------------- | ------------------------------ | ---------- |
| `overlapping_mandates`            | Deux mandats de même type qui se recoupent. Tolérance : deux mandats de **député** qui se recoupent au plus 3 jours            | oui              | 680                            | 260        |
| `mandate_chronology`              | Fin ≤ début                                                                                                                    | oui              | 51                             | 51         |
| `active_mandate_after_death`      | Mandat actif après le décès. Tolérance : mandat **clos** dans les 2 jours suivant le décès ; un mandat ouvert remonte toujours | oui              | 9                              | 7          |
| `commune_conflict`                | Deux maires actifs sur une même commune                                                                                        | oui              | 0                              | 0          |
| `sponsorship_without_mandate`     | Parrainage sans mandat à la date, alors qu'un mandat de l'élu avait déjà commencé                                              | oui              | 8 385 (historique compris)     | 236        |
| `sponsorship_without_history`     | Parrainage sans mandat à la date, et **aucun** mandat de l'élu ne commence avant la date : historique absent                   | non (hors total) | inclus ci-dessus               | 8 149      |
| `sponsorship_department_mismatch` | Département du parrainage différent de celui du mandat, libellés du même territoire exclus ; mandat au département vide compté | oui              | 596                            | 266        |
| `decoration_outside_lifetime`     | Décoration hors de la vie de l'élu                                                                                             | oui              | 0                              | 0          |
| `official_without_mandate`        | Fiche sans aucune ligne de mandat                                                                                              | oui              | 0                              | 0          |

Total après #758 : 820 incohérences comptées (260 + 51 + 7 + 236 + 266), hors 8 149 cas d'historique absent. Avant : 9 721 (tous cas), 660 affichés.

- **Historique absent** : critère par élu, pas par source. Un parrainage est « historique absent » quand aucune ligne de `mandates` de l'élu ne commence au plus tard à la date de publication. La base ne peut alors rien dire de ce moment (maires antérieurs à mai 2020, par exemple). Si un mandat a commencé avant la date sans la couvrir, l'écart reste une incohérence comptée (236 cas, dont des députés et sénateurs). Limite : si tous les mandats en base d'un élu commencent après la date, un parrainage rattaché à tort à cet élu (homonyme mal rattaché) est aussi classé « historique absent ». Il sort du total ; seule la liste hors total le montre (200 exemples au plus, par règle, dans l'admin et la commande).
- **Départements** : comparaison après normalisation (`normalizeSearchText` de `packages/shared`, article « la » retiré). Correspondances de territoire en sens unique dans `DEPARTMENT_ALIASES` : Français établis hors de France ← Français de l'étranger ; Collectivité européenne d'Alsace ← Bas-Rhin, Haut-Rhin ; Corse ← Haute-Corse, Corse-du-Sud ; Métropole de Lyon et Rhône hors métropole ← Rhône. Ces correspondances retirent 330 cas de libellé. Restent comptés : 63 mandats au département vide (chaîne vide, non nul) et 203 autres écarts, dont ceux sans aucun lien de territoire. Un mandat au département `NULL` n'est pas comparé (comportement inchangé ; 163 mandats sur la base de dev, selon l'audit). Un mandat au département vide (chaîne vide) est compté comme écart : ce n'est pas un libellé de territoire, c'est une donnée absente.
- **Période invalide** : une fin antérieure au début donne une plage NULL (`mandatePeriodSql`) au lieu de faire échouer `daterange` et toute la commande. Ces mandats sont signalés par `mandate_chronology`, et ne couvrent ni ne chevauchent rien dans les autres règles.
- **Durée** : une requête par règle, donc une requête de moins pour `official_without_mandate` (comptage séparé supprimé).

### Contrôles de cohérence : sièges de député et sénateurs (#761)

Règles ajoutées à `check:coherence`, lecture seule. Mesures sur la base de dev (copie de la prod du 2027-01-01, 21 h 31), relevées le 2027-01-01 vers 22 h 30.

| Clé                          | Règle                                                                                                                                  | Comptée | Mesure     |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | ------- | ---------- |
| `deputy_seat_two_holders`    | Circonscription (département + `district`) avec deux députés différents en cours (personnes distinctes ; mandats `depute` non erronés) | oui     | 0          |
| `deputy_seat_without_holder` | Circonscription de la législature en cours sans député en cours : message « sans titulaire en base »                                   | oui     | 12         |
| `senate_seat_count`          | Nombre de sénateurs en cours (personnes distinctes) différent de 348 ; le compte est l'écart absolu                                    | oui     | écart de 1 |

- **Siège de député** : couple (`department`, `district`) des mandats `depute`. Aucun référentiel des 577 circonscriptions n'existe dans le dépôt (ni fichier, ni table) : la base seule sert de référence. Un siège n'est donc vu que s'il a déjà un mandat en base. Les circonscriptions d'outre-mer et des Français établis hors de France sont dans le périmètre (elles portent un `department` et un `district` comme les autres).
- **Législature en cours** : `deputy_seat_without_holder` ne retient que les sièges dont un mandat commence depuis le 2024-06-10 (`CURRENT_LEGISLATURE_START` dans `check-coherence.ts`, constante locale). Ce n'est pas l'ouverture officielle du 18/07/2024 : des mandats de la 17e commencent en base entre le 10 juin et le 17 juillet 2024. Avec la borne du 18/07, les 12 cas disparaîtraient (mesure du 2027-01-01 : 0). Sans ce filtre, 45 sièges sans député en cours remontent : 12 retenus, 33 antérieurs au 2024-06-10 (circonscriptions supprimées par le découpage de 2012, ex. 4e d'Allier, dernier mandat clos le 2012-06-19).
- **Prochaine législature** : la borne est à mettre à jour à chaque législature (2029, ou après une dissolution). Si elle reste en place, la règle continue de compter les sièges dont un mandat commence depuis 2024-06-10 : un siège d'une législature suivante sans député en cours remonte bien, mais un siège dont le seul mandat date d'avant 2024-06-10 ne remonte jamais.
- **Ce que la règle ne voit pas** : seuls les sièges déjà présents en base sont examinés (`deputy_seat_*`). Il n'y a pas de référentiel des 577 circonscriptions dans le dépôt : un siège jamais ingéré, ou sans aucun mandat depuis 2024, n'est pas compté. Le total ne prouve donc pas que les 577 sièges sont couverts.
- **Formats** : mesuré sur la base de dev (mandats `depute` non erronés) : toutes les circonscriptions ont la forme « 1re circonscription », « 2e circonscription », etc., sans zéro en tête, et chaque département a un seul libellé (outre-mer, Français établis hors de France compris). La règle à deux députés compare des personnes distinctes sur le couple (département, circonscription) tel quel ; une forme différente d'un même siège ferait un faux négatif, non observé aujourd'hui.
- **« Sans titulaire en base »** : la base ne porte aucune mention de vacance, ni de motif de fin de mandat. Le message ne dit donc pas « vacant ». Il ajoute « un ancien titulaire a un mandat de sénateur en cours » quand un ancien titulaire du siège a un mandat de sénateur en cours (3 cas sur 12).
- **Sénateurs** : comparaison au total seulement : le compte est le nombre de personnes distinctes (mandats `senateur` non erronés en cours). Le message indique « dépassement » ou « déficit » ; le compte du total reste l'écart absolu. La base n'a pas de nombre de sièges par département (`senatorial_elections.sieges_a_pourvoir` est le nombre à pourvoir au scrutin, pas l'effectif). Mesure du 2027-01-01 : 349 personnes avec un mandat `senateur` en cours (349 mandats, tous sans date de fin), 348 lignes dans `senate_seats` (snapshot de 348 personnes). Une seule personne en cours n'a pas de place ; son mandat commence en octobre 2026. Aucune autre fiche ne porte le même nom et prénom ni la même date de naissance ; une ligne de `senate_seats` porte le même nom de famille. Cause non établie : fiche en double possible (à contrôler à la main, fusion dans l'admin) ou mandat en trop.
- **Maires** : la règle `commune_conflict` (deux maires actifs sur une même commune) existe déjà. Elle ignore désormais les mandats erronés (`erroneous`) des deux côtés. 0 cas sur la base de dev : aucune règle ajoutée.
- **Cause des 12 sièges sans titulaire** : 3 cas où l'ancien titulaire a un mandat de sénateur en cours, 9 cas où aucun mandat en cours n'apparaît sans autre signal. La base ne distingue ni un suppléant non ingéré, ni une élection partielle, ni un siège vacant. Le portail de données de l'Assemblée nationale (`data.assemblee-nationale.fr`) répondait une page de maintenance au 2027-01-01 : l'archive AMO30 n'a pas pu être lue, la cause n'est donc pas établie par la source (voir le ticket #761).

### Annuaires de groupes parlementaires (M25)

Config `src/config/group-directories.ts` (ticket #274) : pour chaque groupe, l'URL de la page et les sélecteurs CSS. 8 groupes activés (RN, EPR, SOC, DR, Dem, HOR, LIOT, UDR). LFI-NFP, EcoS, GDR et les non-inscrits n'ont pas de liste de membres exploitable et sont absents.

- Liste des membres : la page du groupe ne contient pas la liste, elle est chargée en AJAX (`sources/group-directory-member-list.ts`).
- Extraction et normalisation des liens : `sources/group-directory-social-links.ts` (x.com, facebook, instagram, youtube, tiktok, linkedin, bluesky, mastodon ; comptes de l'Assemblée exclus ; liste d'exclusion possible).
- Rapprochement avec les élus : `group-directory-matching.ts` (`exact`, `probable`, `unresolved`). Un élu rapproché n'est jamais écrit sans fiche unique.
- Écriture : `upsert/group-directory-links.ts`, en `pending`, avec priorité des sources (`link-source-priority.ts`, voir `docs/ARCHITECTURE.md`).
- Orchestration : `run-group-directories.ts` ; CLI `main-group-directories-ingest.ts`.

Planification : DAG Dagu `dagu-dags/ingest-group-directories.yaml`, le 1er de chaque mois à 03:00 UTC, déclenchement manuel possible. Le DAG est isolé des autres ingestions.

Résultat du debug au 12/11/2026 (`debug:group-directories:match`) : 358 entrées rapprochées sur 377 (95 %). RN 121/122, EPR 91/91, SOC 69/69, DR 47/47, Dem 38/38, HOR 36/36, LIOT 25/25. UDR 0/18 : aucune fiche active avec le libellé UDR dans la base. Voir `docs/KNOWN-ISSUES.md`.

`merge:duplicate-officials` ignore une paire (sans rien écrire, en le signalant) quand une proposition `mandate_proposals` (quel que soit son statut) pointe sur un mandat de la fiche AN qui serait supprimé : la personne qui valide les propositions tranche. Corrige un héritage : avant le rapprochement nom + prénom + date de naissance entre sources, un sénateur décrit à la fois par l'open data Sénat et par le jeu AMO30 de l'AN recevait deux fiches. La fiche Sénat est conservée ; elle reçoit les identifiants source de l'autre (`an_id`, `europarl_id`), les champs qu'elle n'avait pas et toutes les lignes dépendantes, sauf celles qu'elle possède déjà (même clé naturelle par table, voir `NATURAL_KEYS` dans `src/merge-duplicate-officials.ts`) ; un mandat en doublon lui cède tout de même sa date de fin si elle l'avait laissée vide, et son lien de décret JORF (`decree_url`, #538) si elle n'en a pas. Si les deux mandats appariés (même type, même date de début) portent des liens différents, la fiche conservée garde le sien (#538, lot 3) : la sortie, dry-run comme `--apply`, écrit une ligne « lien de décret différent » par couple, avec l'identifiant du mandat conservé, celui du mandat en doublon et les deux URL, sans nom d'élu. Le lien écarté disparaît avec le mandat en doublon et n'est plus en base : conserver cette sortie si l'écart doit être tranché à la main. Le slug de la fiche supprimée disparaît, sauf s'il est la forme canonique de celui conservé (`exemple-elu` vs `exemple-elu-1`), que la fiche conservée reprend alors.

Le même outil sert aux doublons d'autres origines (fiche d'eurodéputé face à une fiche AN, deux écritures RNE du même élu local). `--slug <slug>` limite le run à la paire dont une des deux fiches porte ce slug : les 12 paires du 20/11/2026 représentent près de 1000 lignes déplacées, à fusionner une par une après vérification plutôt qu'en bloc.

`dagu:verdict` (#763) est l'étape finale des DAG d'ingestion, après `rebuild:site` : il relit le suivi des étapes (`packages/ingest/.dagu-steps/<DAG_RUN_ID>`, écrit par `scripts/dagu-step.sh`) et sort en 1 si une étape d'ingestion a échoué. Le DAG est alors en échec sans empêcher les étapes suivantes. Code et règles dans `utils/dagu-steps.ts` et `docs/INGESTION-SCHEDULE.md`, « Une étape en erreur fait échouer le DAG ». Le rapport ignore les données d'un autre run (`runId`).

`rebuild:site` est l'étape finale de chaque DAG Dagu : il lit les rapports `ingest-report-*.json` passés en `--report` et, si l'un d'eux a `hasChanges`, lance le workflow GitHub `rebuild-site.yml` (dispatch sur `main`, jeton `GITHUB_REBUILD_TOKEN`) pour reconstruire et déployer les pages statiques du site. Pas plus d'un déclenchement par 20 minutes : une demande plus rapprochée est mise en attente (`pendingSince`) et exécutée par `rebuild:site:pending` (DAG `rebuild-site-pending`, toutes les 20 min, #764). État dans `.rebuild-site-state.json`, ignoré par git ; variable absente — ou laissée au gabarit `${GITHUB_REBUILD_TOKEN}` par un DAG Dagu, voir `envValue` dans `packages/shared` — ou rapport illisible = simple avertissement ; seul un échec (appel HTTP, ou état du rebuild inaccessible) fait sortir en erreur.

## Rafraîchir le site après une mise à jour

- Relance : `yarn --cwd packages/ingest rebuild:site --report <rapport>.json` lance le workflow `rebuild-site.yml` (`GITHUB_REBUILD_TOKEN`). Il n'y a déclenchement que si le rapport signale des changements, et au plus un par 20 minutes (`MIN_INTERVAL_MINUTES`, un build dure environ 5 min) ; sinon l'état est `no_changes` ou `throttled`, et la demande reste en attente. `yarn --cwd packages/ingest rebuild:site:pending` exécute la demande en attente (DAG `dagu-dags/rebuild-site-pending.yaml`).
- Pages statiques : reconstruites par ce build.
- Pages à la demande (SSR) : expiration seule, aucune purge automatique. Fiche élu, `/gouvernement`, `/deputes`, `/senateurs`, `/eurodeputes` (#554), scrutins, commissions : `s-maxage=3600`, `stale-while-revalidate=86400`. `/elus`, `/api/annuaire-elus` et `/api/recherche-elus` : `s-maxage=300`, `stale-while-revalidate=600`. Erreur de lecture (base injoignable) sur `/gouvernement`, `/elus`, `/deputes`, `/senateurs`, `/eurodeputes` : statut 503 et `Cache-Control: no-store`, jamais mis en cache par le CDN ; une recherche sans résultat reste en 200. Sitemaps (index, élus, statique, scrutins) : `s-maxage=86400`. Après chaque déploiement de production (job `deploy` de `ci.yml` et `rebuild-site.yml`), `scripts/prechauffage-sitemaps.mjs` (#640) lit l'index et appelle une fois chaque sitemap listé, même hôte seulement (redirections comprises), 2 appels à la fois au plus, 30 s au plus par appel, une reprise sur l'index et sur les adresses en délai ou en 5xx, budget global de 120 s ; échec ou lenteur = avertissement, jamais un échec du déploiement. Les fiches ne sont pas pré-chauffées.
- Purge immédiate du CDN : depuis le tableau de bord Vercel du projet, action manuelle de Mathieu. Le pipeline ne purge rien.

## Planification

L'ingestion est planifiée par des DAGs Dagu (`dagu-dags/`), voir `docs/INGESTION-SCHEDULE.md`. Il n'y a plus de cron GitHub Actions d'ingestion.

Les parrainages et signatures RIP sont des ingestions one-shot manuelles.
