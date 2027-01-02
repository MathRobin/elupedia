# Anomalies et dettes connues

Points relevés à la lecture du code lors de la passe de lisibilité d'octobre 2026. Aucun n'a été corrigé à cette occasion : chaque ligne est une piste à vérifier, pas un diagnostic confirmé. Retirer une entrée quand elle est traitée.

## La queue de modération ne peut pas montrer la cible du lien

Pour décider d'un lien détecté par l'ingestion, un modérateur a besoin de voir
la page du réseau social : c'est elle qui dit si le compte est bien celui de
l'élu. Elle n'est pas affichable en iframe. Mesuré le 04/12/2026 sur les
plateformes réellement présentes dans la file (595 liens en attente) :

| Plateforme | Part de la file | En-tête de cadrage                                                                  |
| ---------- | --------------- | ----------------------------------------------------------------------------------- |
| Instagram  | 45 % (264)      | `X-Frame-Options: DENY`, y compris sur `/<compte>/embed`                            |
| YouTube    | 35 % (208)      | `X-Frame-Options: SAMEORIGIN` sur les URL `@handle`, jusqu'au bout des redirections |
| LinkedIn   | 11 % (67)       | `frame-ancestors 'self' *.www.linkedin.com:*`                                       |
| TikTok     | 8 % (48)        | aucun en-tête sur `tiktok.com/embed/@compte` : le seul cas affichable               |

Un tiroir de prévisualisation a donc été retiré de `/moderation` : ajouté par la
PR #409, puis retiré le même jour, parce qu'il aurait montré un cadre vide pour
92 % des lignes. L'URL reste un lien sortant.

Deux pistes, aucune évaluée :

- **oEmbed avec jetons** — TikTok et YouTube exposent un oEmbed public, mais sur
  des URL de contenu, pas de profil ; Instagram exige une application Meta avec
  la permission oEmbed Read, et LinkedIn n'offre rien. Couverture partielle au
  prix de secrets supplémentaires sur l'admin.
- **Capture d'écran côté serveur** — un Chromium sans affichage rend la page et
  l'admin affiche l'image. Marche pour les quatre plateformes et sans clé, mais
  demande un service de rendu ; sur Vercel, la limite de paquet à 5 Go le permet
  désormais. À arbitrer selon le temps réellement passé sur la file.

## `merge:duplicate-officials` ne fusionne plus la population qu'il décrit

L'en-tête de `packages/ingest/src/merge-duplicate-officials.ts` décrit des
doublons entre l'open data Sénat et le jeu AMO30 de l'AN, et une règle de
conservation fondée là-dessus : matricule Sénat, sinon identifiant AN.

Le dry-run du 20/11/2026 annonce 12 paires, 989 lignes déplacées et 636
supprimées, mais **une seule des fiches à supprimer a un identifiant source**
(une fiche, `europarl_id`, fusionnée le 20/11/2026 avec `--slug`). Les
onze autres sont pour l'essentiel d'anciens ministres (noms tracés hors dépôt), vraisemblablement une fiche de mandat
gouvernemental face à une fiche de mandat local — pas le cas de figure pour
lequel la règle a été écrite.

En conséquence, l'étape `merge-duplicate-officials` du DAG `ingest-senat` tourne
sans `--apply` : elle recense les paires dans les logs du mardi, et la fusion
reste manuelle, paire par paire (`--slug <slug>`). À trancher avant de
l'automatiser : d'où viennent ces doublons, et la règle de conservation est-elle
la bonne pour eux.

## Les commissions mixtes paritaires du Sénat sont classées en délégation

`TYPE_MAP` (`packages/ingest/src/sources/senat-commissions.ts`) ne connaît pas
le libellé « Commission mixte paritaire », de loin le plus fréquent dans
`ODSEN_COMS.json` (8 468 lignes sur 21 328 au 30/11/2026) : ces appartenances
tombent donc dans le fourre-tout `delegation`. Une CMP n'est ni une délégation
ni une commission permanente, elle n'a pas d'équivalent dans la nomenclature
AN et ne vit que le temps d'un texte. Deux sorties possibles : un type dédié
`joint_committee` dans `committeeTypeEnum`, ou leur exclusion de la table si on
juge qu'elles n'ont pas leur place dans une section « Commissions & groupes ».
Le réétiquetage se fera tout seul au passage suivant d'`ingest:senat`, le type
n'étant pas dans la clé d'upsert.

Même remarque, à plus petite échelle, pour « Autres organismes » (668 lignes),
« Commission européenne » (312), « Commission du Sénat de la Communauté » (132)
et « Commission en charge de l'application des lois » (61).

## `ingest:decorations` : Léonore nous refuse l'accès (403) depuis le 1er décembre 2026

Constaté le 3 décembre 2026 : tout `archives.legiondhonneur.fr` répond `403 Forbidden / nginx` — la racine, la page de recherche, l'API Arkothèque — y compris dans un vrai navigateur avec un User-Agent normal. `www.legiondhonneur.fr` répond normalement, donc c'est bien l'hôte des archives qui refuse. Le même 403 est servi depuis un réseau sans rapport, ce qui n'exclut ni un blocage par plage d'adresses ni un durcissement général côté site.

Dernière écriture réussie dans `decorations` : 30 novembre 2026, 11 h 08 (78 046 lignes, dont 694 rattachées à un élu). Le blocage est donc postérieur.

Cause probable, non confirmée : le script tirait ~20 requêtes par seconde (`DELAY_BETWEEN_SEARCHES_MS = 50`) sur 46 325 patronymes, plus une requête de fiche par résultat, sans User-Agent — un profil qui déclenche un blocage sur un service d'archives public. Le run ne s'arrêtait pas pour autant : chaque 403 était attrapé nom par nom et la boucle continuait, donc le script martelait un service qui venait de lui fermer la porte.

Corrigé côté client le 3 décembre 2026 : User-Agent identifiant le projet, cadence divisée par cinq (`250 ms` entre deux recherches, `200 ms` entre deux fiches), `SourceAccessDeniedError` levée sur 401/403/429, abandon du run après cinq refus consécutifs, et reprise des noms déjà cherchés (`utils/decorations-progress.ts`). Cela ne rouvre pas l'accès : tant que l'hôte répond 403, le DAG `ingest-decorations` échoue vite au lieu de s'acharner.

Reste à faire : vérifier depuis une autre adresse (un téléphone en données mobiles suffit) si le blocage vise notre IP ou tout le monde ; selon le cas, demander le déblocage à la Grande Chancellerie ou changer de source. Deux pistes de repli, non évaluées : la base Léonore des Archives nationales (`leonore.archives-nationales.culture.gouv.fr`), dont la couverture est historique et non celle des décrets récents, et les décrets au Journal officiel via Légifrance.

## Le Wikidata Query Service sert des corps tronqués en HTTP 200

Constaté le 3 décembre 2026 en interrogeant `query.wikidata.org` : une réponse peut être coupée en cours de flux tout en portant un code 200. Parfois au milieu d'une chaîne JSON, parfois en y collant une trace Java de Jetty (`org.eclipse.jetty.util.thread.QueuedThreadPool.runJob…`) — c'est donc bien le serveur qui lâche, pas le réseau de la machine d'ingestion. Aucun code HTTP ne distingue ces réponses d'une réponse complète.

Deux régimes, qui demandent deux réponses différentes :

- **Coupure transitoire.** La même requête passe au second essai. Fréquence observée : une à deux tranches par run. `withRetry` suffit.
- **Coupure déterministe.** La tranche des naissances 1930-1939 a été coupée au même octet (767 133) sur trois tentatives d'affilée. Rejouer n'y change rien ; réduire le volume, oui. `fetchSlice` coupe donc en deux toute tranche qui échoue encore après son rejeu, jusqu'à l'année.

Dans les deux cas, `sources/wikidata-fr-articles.ts` refuse de parser un corps tronqué (ce n'est pas du JSON valide) et lève une erreur qui le nomme. Des logs `wikidata-sparql: attempt 1/2 failed … unreadable body (truncated?)` et `1930-1939 keeps failing, splitting it in two` sont donc attendus, pas inquiétants. Ce qu'il ne faut surtout pas faire, c'est accepter la liste partielle : elle ferait passer un index incomplet pour un index complet, et des liens manquants pour des pages inexistantes.

Non déterminé : la cause côté Wikimedia (vraisemblablement un timeout de requête Blazegraph sérialisé en cours de flux). Aucune piste de contournement autre que le découpage.

## Variables optionnelles absentes du `.env` de la machine d'ingestion

Quatre variables présentes dans `.env.example` manquent au `.env` de la machine
d'ingestion : `ELEVENLABS_MODEL_ID`, `ELEVENLABS_SPEED`, `SHORTS_OUTPUT_DIR` et
`GITHUB_REBUILD_TOKEN`. Les trois premières ont une valeur par défaut
utilisable, et `envValue` (`packages/shared/src/env-value.ts`) garantit désormais
qu'on y retombe. `GITHUB_REBUILD_TOKEN` n'a pas de défaut : tant qu'elle
manque, aucune ingestion ne déclenche la reconstruction du site, qui attend le
prochain merge. Le jeton se crée sur GitHub (fine-grained, ce dépôt seul,
permission Actions en écriture) ; voir `docs/INGESTION-SCHEDULE.md`, « Secrets requis ».

## Rapprochement d'élus (homonymes)

- Le rapprochement AN ↔ Sénat (nom + prénom + date de naissance) n'est tenté qu'à la création d'une fiche : les doublons créés avant son existence ne se résorbent pas seuls. Outil de rattrapage : `yarn --cwd packages/ingest merge:duplicate-officials` (48 paires en octobre 2026, 11 au 20/11/2026 après fusions).
- Les fichiers RNE se contredisent parfois sur la date de naissance d'une même personne (année erronée dans un fichier) : l'ingestion recréait alors un doublon à chaque passe. La table `official_aliases` (clé nom + prénom + date → fiche cible, alimentée par les fusions de l'admin et à la main depuis la fiche élu) est désormais consultée par les upserts RNE ; les upserts AN/Sénat, parrainages et candidats ne la consultent pas encore.

- Plusieurs modules rattachent une personne par nom + prénom seulement, sans date de naissance : `upsert/municipal-elections.ts`, `senat-candidacies.ts`, `senatorial-elections.ts`, `senat-resultats-2026.ts`, `senat-mandats-2026.ts`, `sponsorships.ts`, `declaration-snapshots.ts`, `interests.ts`, `legislative-elections.ts`, `reconcile-elections.ts`. En cas d'homonymie stricte, le dernier élu chargé écrase le précédent dans l'index, silencieusement. Sénatoriales 2026 (`senat-mandats-2026.ts`, #609, #762) : une clé ambiguë (plusieurs élus homonymes dans la source, ou plusieurs fiches en base sans sortant unique) n'est ni rattachée ni créée ; l'élu est signalé au journal. Depuis #762, une clé unique sans sortant au matricule n'est plus rattachée d'office (`unverified`) ; un sortant réélu, marqué « (sortant) » sur la page, est rattaché par son matricule même si son nom est partagé ; le mandat de député n'est clos que pour ce rattachement sûr. Reste ouvert : ce rattachement de sortant ne vérifie pas la date de naissance (la source n'en publie pas) ; le risque se limite à une fiche homonyme d'un même sortant dans le même département. Restent ouverts : la clôture des mandats de député journalise le compte de mandats clos, pas leur liste, et `ingest:senat:audit-homonymes --list` ne couvre que les fiches sur clé partagée ; `allOfficials` et les mandats actifs sont lus sans pagination (une lecture de toute la table `mandates` dépasse la limite de 64 Mo de la réponse Neon). Réparation #617 : les rattachements existants sur clé partagée (mandat sénateur erroné, doublons) ont été traités par `ingest:senat:repair-homonymes`, appliqué sur dev et en prod le 2026-12-28.
- Parrainages 2017 et 2022 : les lignes dont le « NOM Prénom » apparaît plusieurs fois dans la même élection (élus homonymes : 168 en 2017, 104 en 2022) ont été détachées de leur fiche `officials` en novembre 2026 ; l'ingestion ne les rattache plus. Les autres lignes restent rattachées par le nom seul, avec le risque d'homonymie décrit plus haut.
- `upsert/senat-electoral-results.ts` compare NOM|PRÉNOM en majuscules sans retirer les accents, contrairement aux autres modules (« Nédélec » ≠ « NEDELEC ») : source probable de lignes `skipped`.
- `schema/senatorial-elections.ts` : clé unique `(election_id, nom, prenom)`, deux homonymes dans un même scrutin s'écraseraient.
- `normalize()` est dupliquée à l'identique dans `main-decorations.ts`, `upsert/decorations.ts` et `reconcile-elections.ts`.

## Annuaire du livre (`packages/book`)

- Appartenances de groupe des sénateurs (`affiliations`, `kind = 'group'`, `end_date is null`) : plusieurs lignes restent ouvertes pour une même personne (anciens députés devenus sénateurs, groupes renommés). L'annuaire retient la plus récente par date de début, ce qui écarte les groupes de l'Assemblée mais laisse deux libellés pour le centre (« Union Centriste » et « Union Centriste et Indépendants », 29 et 34 sénateurs) et 3 sénateurs sans groupe. À vérifier avant impression.
- Une fiche d'élu en fonction a un nom de famille tout en majuscules : « HERVE » pour un sénateur, probablement « Hervé ». L'annuaire le met en casse de titre mais ne peut pas restaurer l'accent : à corriger dans la base. (La fiche « un élu » a disparu avec la fusion du 20/11/2026, qui a gardé la graphie de l'AN.)
- Commissions permanentes de l'Assemblée : seuls 143 des 565 députés en fonction en ont une en cours dans `committees` ; les sénateurs ont des doublons (« commission des affaires étrangères » deux fois). L'annuaire du livre n'en reprend donc pas.
- Décorations : seules 173 fiches sont rattachées (date de naissance identique), toutes à d'anciens élus ; aucun parlementaire en fonction n'a de décoration vérifiée, donc l'annuaire n'en affiche pas. Environ 6 700 anciens rattachements non confirmables (fiche décorée sans date de naissance publique) ont été détachés, dont 336 à qualité politique (maire, député, sénateur…) à examiner à la main ; la sauvegarde des rattachements détachés est dans le dossier de notes de la session du 9 novembre 2026.

## Admin (Next 16)

- Panne de base pendant la lecture de session (`lib/auth.ts`, callback `jwt`) : `@auth/core` 0.41.3 avale l'erreur, journalise et efface le cookie. Fail-closed, mais une panne de base déconnecte tous les admins. Un 500 sur /login dû à cette lecture n'est pas vérifié à l'exécution.
- Environnement de l'admin (#447) : `packages/admin/.env`, s'il existe, surcharge toutes les clés du `.env` de la racine (pas seulement `DATABASE_URL`) ; une valeur vide n'efface pas la racine. Les variables posées par `next.mjs` sont héritées par les jobs shorts (`shorts-jobs.ts`) et par le daemon : tout le paquet admin parle à la base du paquet. Next lit aussi lui-même `packages/admin/.env.local` et `.env.development` ; ils ne remplacent pas une clé déjà posée par la racine ou par `packages/admin/.env`. Le `.env` racine seul n'est donc plus la seule source pour l'admin.
- `packages/admin` doit tourner avec webpack (`--webpack` dans les scripts `dev`/`build`, via `packages/admin/scripts/next.mjs` qui charge aussi le `.env` de la racine, sauf surcharge par un `packages/admin/.env`, #447) : Turbopack, bundler par défaut de Next 16, ne réécrit pas les imports `./x.js` des paquets partagés vers `.ts` (« Can't resolve './db.js' »). Passer sur Turbopack supposerait de changer la convention d'imports de `@elupedia/shared` et `@elupedia/shorts`, ou une configuration Turbopack équivalente à `extensionAlias` quand elle existera.
- Les corrections manuelles de fiches (`/elus/[id]`) ne sont pas protégées contre l'ingestion : une passe AN/Sénat/décorations peut réécrire `birth_date`, `photo_url`, `death_date`, et le rapprochement de mandats rouvrir un mandat clos à la main. Seule la trace `data_provenance` (« Admin Elupedia ») permet de le voir. Un verrou par champ (« valeur fixée à la main ») reste à concevoir.
- Le tableau de bord des ingestions (`/ingestions`) n'interroge pas Dagu (API authentifiée, DAG du dépôt non déployés dans `/var/lib/dagu/dags` sur la machine locale) : il lit les YAML et les rapports JSON locaux. Le bouton « Lancer » met un run en file mais n'en suit pas l'avancement (UI Dagu).
- Les jobs lancés depuis l'admin (`shorts-jobs.ts`) tournent sur la machine qui héberge l'admin et supposent le dépôt complet, Yarn et les clés dans le `.env` de la racine ; un redémarrage de l'admin ne tue pas le job mais perd son suivi si `current.json` n'a pas été finalisé.

## Short du jour

- Le commentaire posté sous un short publié n'est pas épinglé : `commentThreads.insert` existe, mais l'API YouTube Data v3 n'expose aucun épinglage (pas de champ sur `comments`, pas de méthode dédiée — vérifié le 24/11/2026). Un commentaire non épinglé descend dès qu'un spectateur en laisse un autre, ce qui réduit l'intérêt de la recopie. Contournement : épingler à la main dans YouTube Studio après publication. À revoir si l'API l'ouvre.
- Le barème plafonne les scrutins ordinaires vers 35–48 points : la participation réelle (30–45 % de l'assemblée) ne rapporte que 6 à 9 points sur 20, et l'objet « amendement » vaut 0. Seuls « l'ensemble du texte », les motions, les scrutins solennels et les critères spécifiques de `scoreBonuses` atteignent 50 sans aide.
- Un short rejeté est passé en ligne : `11d9f41b-50a2-4138-bf89-e15eac863935` (« Présidentielle 2022 : qui a signé les 500 parrainages ? », short « thème ») a été rejeté en revue le 24/11/2026, puis publié le même jour à 20:00 sous `ug6eWx5zEOs`. Sa note de revue avait été effacée et son statut remis à `approved` ; `publish.ts` a donc fait son travail. Ni `review` ni l'admin n'enregistrent qui approuve ni quand, donc l'origine du changement n'est pas reconstituable. Le cas ne peut plus se reproduire pour un thème (plus rien n'en produit), mais rien n'empêche le même retournement sur un short de scrutin. Remède : journaliser les changements de statut (auteur, ancien statut, date) avant de toucher au reste.
- Un vote très serré est noté deux fois : l'écart en ratio (jusqu'à +20, saturé à 150 votants) et le bonus d'écart absolu (+15 à deux voix près) se cumulent, donc un scrutin à une voix près prend jusqu'à 35 points sur ces deux seuls critères (constaté le 23/11/2026 : amendement n° 163 du 17/11 à 49 points, dont 35 d'écart). Voulu — un vote à une voix est le fait le plus parlant qui soit — mais à revoir si les shorts d'amendement serré prennent trop de place : il suffirait de réserver le bonus aux scrutins de moins de 150 votants exprimés, là où le ratio sature.

## Lectures non paginées de `officials` et `mandates` dans les upserts RNE

Constat (commentaire de revue du 20/12/2026 sur #566) : la limite de réponse Neon HTTP est de 64 MiB. Au-delà de ~500 000 fiches `officials` (et ~500 000 mandats d'un type), une lecture en une requête échoue (erreur 507). Correctif : `utils/paged-select.ts` (voir `docs/INGEST.md`, « Lectures en une requête »). Ticket : #575.

Corrigé (lectures paginées, comportement identique, tests de pages) :

- Priorité 1 : `reconcile-elections.ts` (`officials` et tous les `mandates`). Run de réconciliation à blanc sur dev : 527 876 fiches lues, aucune erreur 507, 1 min 48.
- Priorité 2 et ajouts de revue : `upsert/committees.ts` (id + anId), `main-decorations.ts`, `main-reconcile-decorations.ts` (mandats actifs), `run-official-slug-repair.ts`, `backfill-mayor-history.ts`, `upsert/mayors.ts`, `upsert/conseillers-arr.ts`, `conseillers-dep.ts`, `conseillers-epci.ts`, `conseillers-reg.ts`, `conseillers-fde.ts`, `upsert/membres-assemblee.ts`, `upsert/membres-afe.ts` (fiches). Dry-run sur dev : `ingest:official-slugs --dry-run` (16 s), `reconcile:decorations` (12 s), sans erreur. `backfill-mayor-history` abandonne avant la lecture des fiches (pas de version historique exploitable) : lecture non exercée sur dev.
- Ce qui n'a pas de run à blanc : `ingest:maires`, `ingest:conseillers-*`, `ingest:membres-*`, `ingest:decorations` n'ont pas de `--dry-run`. Leur lecture est paginée, mais leur exécution complète sur dev n'a pas été lancée (elle écrit).

Lectures signalées par la revue (dont une migrée, une restante) :

- `upsert/municipal-elections.ts` (DAG ingest-maires, cron `0 22 */5 * *`) : migré (#575). Mesure sur dev, lecture seule, le 2026-12-20 : 527 876 fiches, colonnes id, prénom, nom, JSON de la lecture : 48,51 Mio sur la limite de 64 Mio, marge 24 %, sous le seuil de 30 % : migration. La correspondance reste par nom seul (sans naissance) : contraire à la règle nom + naissance, ticket séparé. Effet de la règle de clé en double : pour des homonymes, la fiche d'id le plus petit reçoit le rattachement.
- `run-an-full-restore.ts:42` (ligne complète avec `jsonb` de provenance, jointure `data_provenance`) : limité aux fiches AN et Sénat (`anId` et `senatId` renseignés). Pas de taille mesurée ; sous la limite tant que ce sous-ensemble reste petit. À mesurer avant tout élargissement.

Restant, non migré (priorité 3, sous la limite, ~30 à 40 Mo estimés à 527 000 fiches) : les autres lectures `from(officials)` sans filtre de l'audit #566 (par exemple `run-press.ts`, `run-press-maires.ts`, `run-social-links.ts`, `run-wikipedia.ts`, `run-factchecks.ts`, `upsert/senators.ts`, `upsert/senat-*.ts`, `upsert/meps.ts`, `upsert/an-votes.ts`, `upsert/europe-*.ts`, `upsert/officials.ts`, `upsert/sponsorships.ts`, `upsert/social-links.ts`, `upsert/upload-photos.ts`, `upsert/interests.ts`, `upsert/ballot-proposers.ts`, `upsert/campaign-accounts.ts`, `upsert/parliamentary-activity.ts`, `upsert/legislative-elections.ts`, `upsert/senatorial-elections.ts`). Les lectures `mandates` sans filtre de type (`run-mission-requalification.ts`, `main-madada.ts`, `upsert/mayor-addresses.ts`, `upsert/meps.ts`) restent aussi à vérifier. Reproduire la liste : `grep -rln "from(officials)\|from(mandates)" packages/ingest/src` puis exclure les fichiers déjà paginés (`selectAllById`). À migrer dès que la table dépasse ~500 000 fiches sur un DAG qui les lit ; l'ajout de `where` ou de `limit` suffit quand le filtre ramène peu de lignes.

Retirer cette entrée quand la liste restante est vide ou explicitement acceptée.

## Conseillers municipaux : 11 mandats ignorés au run prod du 20/12/2026 (#566)

- Le run a ignoré 11 lignes du fichier RNE : la contrainte unique `(official, type, start_date)` était déjà prise. Le run les a signalées comme homonymes ou données source à vérifier. Aucun rejet, aucune erreur.
- À trancher : retrouver ces 11 lignes dans le journal du run (commentaire du ticket #566), puis décider au cas par cas (fusion de fiches, correction de la donnée source). Pas traité par le ticket #566.
- Chaque run trimestriel rejouera ces lignes ignorées : elles resteront sans mandat tant que la donnée n'est pas corrigée.

## Site : listes d'élus embarquées

- Mesure sur la branche dev, 2026-12-20, après le run des conseillers municipaux (#566) : l'accueil passait à 149,7 Mo, que la garde #573 (PR #576) ramène à 25,3 Mo sur dev. La liste embarquée de l'accueil a été retirée (#571, recherche à la demande). Le sitemap des élus est découpé en parties de 50 000 URLs (#570) : bornes en une requête fenêtrée (cache 5 min), puis lecture par pages keyset. Coût mesuré sur dev : bornes en 1,9 s avec la garde (90 344 fiches publiques, 2 parties), 0,7 s sans garde (527 876 fiches, 11 parties) ; voir docs/DOMAINS.md, « Sitemap des élus ». `/elus` est rendu côté serveur depuis #572 (curseur, 30 élus par page), et non plus chargé en statique.
- Recherche d'élus (#571), risques ouverts : (a) limite de débit applicative par IP (#583, 60 requêtes par minute, 429 avec `Retry-After`, `lib/rate-limit.ts`) : elle compte par instance, donc c'est un plancher. Reste ouvert : la règle WAF Vercel globale, à appliquer par Mathieu (voir ci-dessous). (b) pas de repli sans JavaScript : le champ de l'accueil n'a pas de page de résultats sans script ; à ajouter (formulaire GET vers une page dédiée) si le besoin se confirme. (c) conseiller municipal simple : test e2e activé par `ELUPEDIA_E2E_CM_SIMPLE` depuis le retrait de la garde (#562, PR #584).
- Recherche d'élus (#571) : une saisie de 1 ou 2 lettres ne lance pas de requête, et une saisie qui matche plus de 1 500 fiches publiques (par exemple « mar », « jean ») demande de préciser sans résultat. Au-delà de 1 500 fiches, le classement de tous les candidats ne tient pas sous 500 ms (mesures du journal #571) ; à revoir si un classement précalculé est ajouté.

## Compteurs et retours trompeurs

- `upsert/madada-requests.ts` : avec `ON CONFLICT DO UPDATE … RETURNING`, Postgres renvoie toujours la ligne ; `updated` vaut donc toujours 0.
- `upsert/sponsorships.ts` : la clé `updated` du retour contient en fait les lignes ignorées.
- `upsert/press-mentions.ts` : `updated` n'est jamais incrémenté (insert-only).
- `upsert/campaign-accounts.ts` : `skipped` est une constante à 0.
- `upsert/commune-transparency.ts` : `created` est un total upserté (créés + mis à jour).

## Slugs élus mal translittérés et suffixes orphelins (#504, #553)

- Appliqué en prod le 2027-01-01 : lot 2 (#504) 104 corrections à 12:50 UTC, suffixes orphelins (#553) 1 310 corrections à 12:55 UTC. `official_slug_redirects` : 2 lignes avant, 1 416 après ; 0 doublon de slug, 0 alias en conflit, 0 alias orphelin. Procédure et garde-fous : `docs/INGEST.md`.
- Restent non corrigés, à trancher par Mathieu : 29 cas du lot 2 (25 dont la cible est portée par une autre fiche, 2 parenthèses dans le nom, 2 écarts nom/slug), 2 suffixes ambigus, 11 non tranchés (base ≠ slug attendu). Les upserts consultent `official_slug_redirects` via `loadTakenSlugs` (`upsert/slug-pool.ts`) : un ancien slug redirigé n'est pas réattribué.
- Les anciens permaliens corrigés répondent en 301 sur `/elus/<slug>`, `/elus/<slug>/embed` et `/api/og/official/<slug>.png`.
- Sénateurs (`upsert/senators.ts`, #608) : choix retenu, pas de rattachement via la fiche cible d'un ancien slug redirigé. Deux risques connus. (a) Si la personne est déjà une fiche AN sans `senat_id` et que l'appariement échoue (date de naissance absente ou différente), la fiche suffixée créée est un doublon. (b) Traité par #762 : le repli `bySlug` ne rattache plus qu'une fiche de même date de naissance, sans autre matricule ; sinon le sénateur est compté dans `refused`.

## Étapes d'ingestion : ce qui passe au rouge depuis #763

Depuis #763, une erreur d'étape (`StepResult.error`, ou une erreur comptée par ligne dans les mains
concernés) fait sortir le main en 1, et le DAG finit en échec (`verdict`, voir
`docs/INGESTION-SCHEDULE.md`). Avant, la plupart des mains sortaient en 0 et le DAG était vert.
Inventaire par lecture du code, sans exécution en prod : à confirmer au premier run planifié.

- `ingest-decorations` : Léonore répond 403 (section plus haut). Le run s'arrête déjà après cinq
  refus : il était rouge, il le reste, et le rebuild part désormais quand même si le rapport a des changements.
- `ingest-madada` et `ingest-decorations` : toute demande ou fiche en erreur (`errors > 0`) fait
  sortir en 1. Étaient verts avec des erreurs comptées.
- `ingest-europe` : un `upsert.errors > 0` devient une erreur d'étape (`run-europe.ts`), donc rouge.
- Toutes les ingestions à `runStep` (AN, Sénat, maires, conseillers, presse, intérêts, HATVP,
  liens sociaux, Wikipedia, réconciliation…) : une source qui échoue après ses tentatives devient rouge.
- `ingest-press` et `ingest-press-maires` : rouges seulement si tous les élus du périmètre (ou du lot)
  sont en erreur ; une erreur isolée reste journalisée sans faire échouer le DAG. `ingest-parrainages-2027`
  passe au rouge dès qu'une élection est en erreur.
- Reste vert à tort : `ingest-factchecks` sans `GOOGLE_FACTCHECK_API_KEY` (exit 0, voir « Logique
  d'ingestion »). Décision à prendre : faut-il qu'une clé absente soit une erreur ?
- Point à trancher : `merge-duplicate-officials` (recensement, `continue_on` déjà posé) est hors du
  verdict. Son échec laisse le DAG `ingest-senat` en « partiellement réussi ». Mathieu doit décider s'il
  compte dans le verdict.

## Logique d'ingestion

- `run.ts` teste `enabled('photos')` et `enabled('hatvp-status')` alors que ces noms ne sont pas dans `STEP_NAMES` : `--only photos` lève « Étape inconnue » et tout `--skip x` les exclut.
- `main-parrainages.ts` : `parseInt` d'un argument non numérique donne `NaN`, et toutes les élections sont ingérées au lieu d'une erreur.
- `main-photos.ts` : `main()` sans `.catch`, une exception sort en unhandled rejection.
- `run-factchecks.ts` : clé API absente → log puis exit 0, un run planifié « réussit » sans rien faire.
- `run-press.ts` ne met jamais à jour `officials.press_checked_at` (contrairement à `run-press-maires.ts`) : les deux scripts peuvent traiter deux fois les mêmes élus.
- `upsert/mayor-social-scrape.ts` : pas de filtre sur le type `maire` actif (anciens maires inclus dans la sélection).
- `upsert/mayors.ts` : le mandat du prédécesseur est clos avant de vérifier que le successeur a une date de début ; si la ligne RNE n'en a pas, la commune se retrouve sans maire actif.
- `upsert/affiliations-diff.ts` : `start_date`/`end_date` sont la date du run, pas celle du changement de groupe ; un député présent deux fois dans la source créerait deux affiliations.
- `upsert/senat-affiliations.ts` : la recherche d'existant ne filtre pas sur `kind`.
- `upsert/senat-votes.ts` : un sénateur présent deux fois dans un scrutin source ne garde que la première position, sans log.
- `upsert/europe-questions.ts` : clé de dédoublonnage `(official, title, date)`, l'identifiant europarl n'est pas stocké.
- `upsert/upload-photos.ts` : une photo source qui change n'est jamais rafraîchie (HEAD S3 → skip).
- Liste blanche des photos (`PHOTO_HOSTS`, `shared/src/photo-url.ts`) : les lignes `officials.photo_url` déjà en base sur un autre hôte ne sont plus copiées sur S3 (échec compté, journalisé) ni reprises par l'image Open Graph. Avant de déployer, lister les hôtes réels : `SELECT split_part(photo_url, '/', 3) AS hote, count(*) FROM officials WHERE photo_url IS NOT NULL GROUP BY 1 ORDER BY 2 DESC`. Pas de résolution DNS : la protection repose sur des hôtes publics fixes ; `scripts/generate-social-image.ts` laisse satori suivre les redirections d'un hôte autorisé (outil local). La fiche publique et l'annuaire affichent encore en `<img>` le `photo_url` brut des lignes déjà en base, quel que soit l'hôte : seules les nouvelles écritures admin sont filtrées.
- `unzipper.Extract` perd des fichiers sans erreur : `close` est émis avant la fin de l'écriture. Constaté le 08/12/2026 : environ la moitié des scrutins d'une archive, et ~4 200 organes AMO30 sur 10 834. Corrigé pour `sources/an-scrutins.ts` et `sources/assemblee-nationale.ts` (`utils/zip.ts`, répertoire central). Restent sur `Extract`, donc probablement incomplets à chaque passe : `sources/an-activite.ts`, `an-adresses.ts`, `an-commissions.ts`, `an-dossiers.ts`, `senat-activite.ts`. Remplacer le bloc `Extract` par `extractZipBuffer(buffer, extractDir)`.
- `sources/assemblee-nationale.ts` recopie le groupe **actuel** de l'élu (`groupe_sigle`) sur tous ses mandats parlementaires, anciens compris : `mandates.political_group` d'un mandat passé est faux dès que l'élu a changé de groupe (ex. Marine Le Pen affichée RN sur 2017-2022, où elle siégeait non inscrite). Le groupe au moment d'un vote est lu dans le scrutin (`votes.group_name`) ; les mandats, la frise et les affiliations restent à corriger.
- Votes PE, législature 10 : avant le correctif du 08/12/2026, un 404 transitoire de `/meetings/{id}/decisions` faisait marquer la séance comme traitée sans ses votes (`data_provenance`, `source_table = 'europarl_sittings'`). Des séances ont pu être perdues en production. À vérifier en lecture : marqueurs dont `raw_data->>'decisionCount' = '0'` sur une séance qui a eu des scrutins nominatifs (dates absentes de `ballots` de type `europarl`). Réparer suppose de supprimer ces marqueurs, puis de relancer `ingest:europe --only eurodeputes-votes` : décision du board.
- `upsert/provenance.ts` (`writeProvenanceBatch`) lit `sourceTable` sur le premier item du lot.
- `filters/partial.ts` : `getActiveOfficialNames`, `filterDeclarationsForPartial`, `logHatvpFilterStats` n'ont aucun appelant hors tests.
- `utils/change-detector.ts` redéfinit localement un sous-ensemble de `StepResult`.
- `schema/mandates.ts` : `parent_commune_code` n'est écrit par aucune ingestion mais lu par `api/commune/[code].ts`.
- `db.ts` : driver `neon-http`, pas de transaction interactive ; les upserts multi-tables ne sont pas atomiques.
- `seed.ts` non idempotent (`an_id` unique) ; ses groupes politiques ne correspondent à aucune clé de `POLITICAL_GROUP_COLORS`.
- `department-codes.ts` : Saint-Pierre-et-Miquelon (975), Métropole de Lyon et Corse absents, alors que `DOMAINS.md` renvoie à `DEPARTMENT_CODES` pour ces collectivités.

## Mandats « en mission » : repérage et décisions (#484)

- Une décision « Information fausse » (unitaire, groupée, ou depuis l'onglet « Mandats gouvernementaux » et la fiche élu, #514) n'a pas d'annulation dans l'admin : elle se défait en base.
- `markMandateInformationFausse` lit le mandat (gouvernemental, en cours, non erroné) puis appelle `applyMandateCorrection`, qui ne relit pas la fin ni le type avant son batch : si un autre admin clôt le mandat entre les deux, un mandat clos peut être marqué erroné. Fenêtre mineure, non couverte par un test en base.
- Une « ouverture » valide une proposition est une réouverture du mandat existant clos (`end_date` remise à vide), pas une création.
- Acceptation d'une proposition (`decideMandateProposal`) : un batch (une transaction Neon HTTP), proposition d'abord (verrou sur la ligne), mandat ensuite gardé par la proposition acceptée avec le même `decided_at` ; un statut relu après le batch lève « déjà décidée ». Hors batch, les contrôles de lecture (autre mandat du même type déjà en cours pour une réouverture, mandat déjà corrigé, erroné) peuvent être dépassés par une décision concurrente : fenêtre de course mineure, non couverte par un test en base.

## Dix mandats « information fausse » sans lien source (#535)

- Ticket #535 : 10 mandats `ministre` marqués `information_fausse` avant #522 (mission existante, décret LO 144) n'ont pas de `source_url`, ce qui bloque la migration 0054 de #531 en prod. Script `ingest:missions:valider-decrets` prêt, mais la dev n'est plus dans l'état attendu (corrections déjà en `mission_validee`, ids différents) : il refuse. Reste à faire : dry-run puis `--apply` sur la prod par Mathieu, après vérification de l'état prod.
- Dates de début de deux élus (décret du 5 novembre, autre date du 3 circulant) : écart entre décret et base, non tranché. `start_date` non modifiée. Seul le décret du premier élu est relu sur Légifrance.

## Missions AN enregistrées comme mandats ministériels (#522)

- Constat du 18/12/2026 sur la base de dev : 408 mandats gouvernementaux rapprochés d'une ligne MINISTERE « en mission » de l'AN (dont 11 ouverts). Décision de Mathieu (option A) : `mission_validee` en lot, type `charge_de_mission`. Dev : 408 décisions écrites le 18/12/2026, second dry-run à 0.
- Reste à faire : exécution en prod par Mathieu (`ingest:missions:requalifier --apply` avec l'URL de prod, après un dry-run). La prod n'a pas été auditée ; ce constat vaut pour la dev seulement. Retirer cette entrée une fois la prod traitée.
- Écart de 3 lignes (410 AN, 407 en base, audit du 15/12) : une ligne AN exactement dupliquée, une clé sans mandat en base (PA774954, 16/10/2026, rien à requalifier). Reste 408 mandats rapprochés, pas 407 : les lignes AN sont identiques au snapshot stocké (`officials.full`, 14/12), et l'audit n'est pas dans le dépôt. Le 408e mandat n'est pas identifié.
- Après un `--apply`, le dry-run liste les 408 mandats requalifiés comme « écartés » (« aucun mandat gouvernemental à cette date ») bruit attendu, pas une erreur. Une liste des décisions déjà prises serait plus lisible.
- Au 18/12/2026, aucune proposition `mandate_proposals` n'existe sur la dev : rien à traiter pour les 11 mandats ouverts sur ce point.

## Mandats gouvernementaux restés ouverts alors que la source AN les publie ouverts (#475)

Constat de l'audit de la base de dev du 15/12/2026 (snapshot AN du 14/12/2026, `data_provenance`) : 47 mandats `ministre` / `premier_ministre` / `secretaire_etat` sont ouverts en base. 11 n'ont qu'une entrée AN « en mission », non gouvernementale : le correctif `5fd4522` les rend éligibles à une proposition de fermeture (`mandate_proposals`) au premier run qui l'intègre, sous réserve que l'élu reste présent dans le jeu AN (voir `DOMAINS.md`). Non vérifié en base. Traitement : décision à prendre mandat par mandat dans `mandate_corrections` (#487, aucune décision automatique). Les 36 autres ont une entrée gouvernementale ouverte côté AN (sans date de fin dans le JSON AN) : aucune proposition ne les vise, la source ne les a pas retirés. À trancher : faire confiance à l'AN (ce qui est en place), ou ajouter une règle de fin de gouvernement qui ne vient pas de la source.

Renouvellement : si la source republie comme « en cours » un mandat ministériel ancien, clos en base, le mandat ouvert plus récent du même type est protégé (règle A) : aucune proposition de fermeture ne le vise tant que la source publie un mandat en cours du même type.

Limites connues de `mandate_proposals`, à traiter avec la page admin `/gouvernement` (#484) :

- une proposition en attente n'est jamais retirée ni marquée obsolète : si la source republie le mandat après la proposition, elle reste `pending` et peut être acceptée à tort ;
- l'idempotence porte sur (`kind`, `mandate_id`) : un mandat dont la fermeture a déjà été proposée puis acceptée, republié puis retiré de nouveau, ne reçoit pas de nouvelle proposition (conflit silencieux) ;
- la règle A protège par type de mandat, pas par mandat : un doublon ouvert ancien du même type reste ouvert, sans proposition ni journal ;
- un mandat gouvernemental absent de la base et publié clos par la source est inséré clos directement : ce n'est pas la fermeture d'un mandat existant. Une fin publiée sur un mandat ouvert rapproché n'est jamais écrite directement : elle devient une proposition de fermeture à la date publiée (décision de Mathieu, option B).

Code corrigé (#486) : `upsert/senators.ts` n'écrit `officials.full` que pour une fiche sans `an_id` (lignes 153-154, 187 et 230 ; le JSON AN reste dans `data_provenance`). Restent les données : les fiches AN+Sénat (fiches partagées, portant `an_id` et `senat_id`) déjà écrasées par le JSON Sénat à chaque run. Reste à jouer `ingest:senat:restore-an-full` en prod (dev : 1046 fiches restaurées le 16/12/2026). Retirer cette entrée après ce run.

## Contenu de la base (constaté le 9 novembre 2026)

Relevé lors de la vérification des chiffres du guide (`docs/livre-guide/02-chiffres.md`). Comme plus haut : des pistes, pas des diagnostics.

- `ballots` : les scrutins publics de l'Assemblée sont incomplets en décembre 2024 (22 enregistrés, contre 118 à 209 les autres mois d'octobre 2024 à mars 2025). La motion de censure du 4 décembre 2024, adoptée, est absente : toutes les motions de la base sont marquées `rejected`. Cause non cherchée.
- `mandates` (type `depute`) : 565 mandats actifs pour 565 circonscriptions distinctes, contre 577 sièges. Les 12 manquantes sont des sièges vacants ou une lacune d'ingestion.
- `mandates` (type `senateur`) : 350 mandats actifs pour 350 personnes, dont 183 débutés en 2026 pour 178 sièges renouvelés. Si le plafond légal est de 348, deux mandats sont périmés. `political_group` est vide pour 332 des 350 sénateurs.
- `europarl_attendance` (source) : Valérie Hayer (`europarl_id` 135511) n'a **aucune** signature au registre de présence du Parlement européen sur toute la législature 10, alors qu'elle a voté par appel nominal 98 des 116 jours de scrutin ; elle n'y figure ni comme présente ni comme excusée — vérifié sur l'API et sur le PDF officiel de l'annexe. Les autres eurodéputés sont entre 0 et 3 jours. Ces jours sont traités comme des anomalies de source, jamais comme des absences (cf. `docs/DOMAINS.md`). Cause non cherchée côté Parlement européen.
- `mandates` : 34 parlementaires (11 députés, 23 sénateurs) ont un mandat de maire actif débuté entre le 15 et le 30 mars 2026, aucun maire délégué. Le cumul est interdit depuis 2017 : sans doute des mandats acquis aux municipales dont la date de fin n'est pas saisie.
- `senatorial_elections` (2026) : le second tour annonce 26 sièges pour 14 départements, mais la base ne compte que 19 élus au second tour (159 au premier, 178 au total).
- `parliamentary_activity` : `status` est vide pour les 17 367 questions écrites de l'Assemblée ; la réponse se déduit de `response_date`.
- `mandates` (type `maire`) : `department` contredit parfois la commune de `district`. Repéré le 09/12/2026 en comparant les parrainages au RNE (`reconcile --dry-run`) : 37 rattachements par la commune tombaient sur une fiche au département discordant, et les trois vérifiés à la main donnaient tort à notre base — Berthelange et Le Moutherot (Doubs) classés en Haute-Saône, Anglefort (Ain) en Haute-Savoie, chaque fois sur un mandat unique. Le Conseil constitutionnel, lui, a le bon département. Volume total non mesuré, faute d'une table commune → département en base. Sans effet sur le rapprochement, qui compare la commune avant le département, mais le département affiché sur la fiche publique est faux.

## Sources

- `sources/madada.ts` : la classe de caractères `['']` contient deux apostrophes ASCII identiques, l'apostrophe typographique U+2019 n'est pas convertie ; la branche 301/302 est morte avec `fetch` (redirect: follow).
- `sources/legion-honneur.ts` : après épuisement des tentatives 5xx, lève `Error('unreachable')`. L'hôte répond 403 depuis le 1er décembre 2026 (section dédiée plus haut).
- `sources/cnccfp.ts` : les montants « retenus » ne testent que l'intitulé sans accent.
- `sources/assemblee-nationale.ts` : `groupe_sigle` (groupe actuel) est recopié sur tous les mandats historiques. Même défaut côté `sources/senat.ts` pour la circonscription.
- `sources/senat.ts` : mandat synthétique daté 2023-10-01 pour tout sénateur ACTIF sans ligne ELUSEN (heuristique).
- `sources/hatvp.ts` et `sources/google-news.ts` : une date absente ou illisible devient la date du jour.
- `sources/senat-elections.ts` : `elu.toLowerCase().includes('lu')` compterait « Non élu » comme élu.
- `sources/senat-activite.ts` : le ZIP est écrit sur disque mais l'extraction lit le buffer mémoire ; `minreplib` (ministère de réponse) est parsé puis perdu.
- `sources/senat-candidacies-2026.ts` (`splitNomPrenom`) : inversion possible si le premier mot est en capitales.
- `sources/rne-*.ts` : tout code sexe ≠ « F » devient « M », y compris vide.
- `sources/personal-website-scraper.ts` (`checkRobotsTxt`) : plusieurs `User-agent` consécutifs dans un bloc, seul le dernier est retenu.
- `sources/dila-mairies.ts` : `DEPT_PREFIXES` omet 975, 977/978, 986-988.
- `sources/parrainages.ts` : `candidateColumn` exporté mais jamais utilisé.
- `sources/wikidata-mayor-photos.ts` requête `ps:P39 wd:Q382617` sans sous-classes alors que `DOMAINS.md` parle de « sous-classes de Q382844 » : l'un des deux est faux.
- `ActivityItem` vit dans `sources/an-activite.ts` alors qu'il est partagé AN/Sénat/PE (place logique : `schemas.ts`).
- `sources/senat.ts` et `sources/senat-adresses.ts` exportent chacun un `GENERAL_URL` identique.
- `sources/senat-scrutins.ts` : un scrutin dont le JSON de votes est en erreur est sauté en entier, intitulé compris. Au 08/12/2026, 4 scrutins publiés dans l'index manquent pour cette raison (404 chez le Sénat) : n° 202 et 203 de la session 2022-2023, n° 87 et 101 de la session 2023-2024.

## Annuaires de groupes parlementaires (M25)

- UDR : 0 rapprochement sur 18 entrées (constat du 12/11/2026). Aucune fiche active n'a le libellé `UDR (UDR)` dans `affiliations`. À vérifier côté affiliations AN (`GP_FALLBACK` contient `PO847173`), puis relancer `debug:group-directories:match`.
- LFI-NFP, EcoS, GDR et les non-inscrits sont absents de la config : leur page de groupe n'a pas été relevée avec la même structure.
- Rapprochement : un élu absent de la base (ex. Mme Isabelle Delyon, RN) reste `unresolved`, rien n'est créé pour lui.
- Plateformes : le scraper dit `x`, la base `twitter` (mappé à l'écriture). `bluesky` et `mastodon` ne figurent pas dans `platformEnum` (`schema/external-links.ts`) ; à ajouter si le site doit les afficher.
- Le groupe « Rassemblement National et Apparentés (RN) » (libellé Sénat) partage le sigle RN avec le groupe AN : le sigle seul ne distingue pas les deux chambres.
- Tests d'intégration sur base de test non réalisés : le repo n'a pas de base de test configurée, `DATABASE_URL` pointe sur la base de production. Les tests de l'écriture utilisent un store en mémoire.
- Le ticket #279 demandait un workflow GitHub Actions : l'ingestion tourne sous Dagu, l'étape est donc un DAG Dagu. Son déclenchement réel n'a pas été vérifié.

## Admin

- `app/moderation/page.tsx` : le lien vers la fiche publique est construit en `prénom-nom` minuscules et non depuis `officials.slug` ; cassé pour les accents, les noms composés et les slugs suffixés (`-1`).
- `components/RequireRole.tsx` compare strictement le rôle (`userRole !== role`) : un admin ne passe pas une garde `role="moderator"` (aucune page ne le demande aujourd'hui).
- `app/elus/doublons` : le tiroir ne compare que les deux premières fiches d'un groupe et la fusion ne traite que la première « autre » fiche ; les compteurs `sponsorships` et `official_aliases` sont calculés mais pas affichés ; `getDuplicateDetails` fait 16 requêtes par fiche.
- `app/users` : suppression de compte sans confirmation.
- Autorisation en deux couches : `proxy.ts` ne fait que rediriger les anonymes vers `/login` ; les rôles ne sont vérifiés que par chaque action serveur et par `RequireRole` côté affichage (la sidebar ne filtre pas, `/elus/doublons` n'a pas de garde d'affichage).

## Site

- `components/OfficialsList.tsx` : les filtres par type de mandat sont codés en dur (14 cases, table `TYPE_FILTER_KEY`) ; `charge_de_mission` et `president` n'ont pas de case : ils passent quand toutes les cases sont cochées, et sont exclus dès qu'une case est décochée (`KEYLESS_MANDATE_TYPES`).

- `api/commune/[code].ts` : aucun en-tête `Access-Control-*` n'est posé (la doc le dit depuis #523, un CORS ouvert reste à décider) ; `selectDistinctOn([officials.id])` sans `orderBy`, le mandat renvoyé pour un cumulant est non déterministe.
- `api/og/scrutin/[id].png.ts` et `components/BallotsList.tsx` : « Adopté » = `pour > contre` sur les votes stockés, pas un résultat officiel ; une égalité est « Rejeté ».
- `pages/elus/[slug]/index.astro` : requête `communeElectionRows` redondante ; type `Interest` référencé sans import (invisible pour tsc) ; `sectionDates.votes` calculé après `slice(0, 20)` ; alt/crédit de l'icône GPS incohérents.
- `pages/elections/[type]/[id].astro` : pour les sénatoriales, candidats filtrés par année seule (`2026-2` = `2026-1`).
- `layouts/BaseLayout.astro` : import `ColorSchemeScript` de Mantine inutilisé dans le layout public (vérifier `tests/admin-mantine.test.js` avant retrait).
- `components/BallotsList.tsx` lit l'URL dès le `useState` initial (risque de mismatch d'hydratation), contrairement à `OfficialsList`.
- `components/TimelineDrawer.tsx` : deux événements ponctuels le même jour, seul le dernier est affiché.
- `components/JurisdictionMap.tsx` / `FranceDepartmentMap.tsx` : métropole uniquement, pas de message pour l'outre-mer.
- `lib/static-map.ts` : vestige sans appelant (doublon de `packages/ingest/src/services/static-map.ts`).
- `lib/election-types.ts` : `PanoramaCandidate` mélange champs français (`nom`, `prenom`, `liste`, `sortant`) et anglais.

## Places de l'hémicycle : sièges absents et disposition de la salle (#511, #795, #797, #798, #799)

Corrigé, donc retiré de cette liste : la place affichée (site et vidéos) est le `siege` du scrutin, lu dans `votes.seat_number` pour les deux chambres (#797). `senate_seats` n'est plus lue pour l'affichage. Un vote de l'Assemblée sans siège connu n'est plus posé sur un siège inventé (#798) ; il est compté à part, comme au Sénat. Constats sur la base de dev du 2027-01-02 : scrutins 1, 56 et 287 de 2026 : 0 écart avec le fichier public ; scrutin 336 de 2025 : 0 écart.

Reste ouvert :

- **Écart de 40 % entre `senateurs.json` et les `siege` des scrutins** : relevé en 2025, non expliqué. Cause probable, non établie : `senateurs.json` donne la place actuelle, les scrutins la place du jour du vote. Aucun script du dépôt ne reproduit cette comparaison. Sans effet sur l'affichage, qui ne lit plus `senateurs.json`.
- **Disposition de la salle** : `senate-layout.ts` reprend la table de Kurea/visu_senat (MIT). Le dessin est une représentation simplifiée. Le site et la vidéo le disent (« représentation simplifiée », « dessin simplifié »). Un plan numéroté publié par le Sénat existe (https://www.senat.fr/themas/infocompo_encours/infocompo_encours11.html). Contrôle du 2027-01-02 (script hors dépôt, détail sur #801) : mêmes 348 numéros, mêmes 9 rangs, même ordre de gauche à droite, mêmes allées aux mêmes numéros ; seuls diffèrent les écarts entre rangs et la largeur des allées. Écart d'angle médian entre les deux plans : 1,7 degré, maximum 6,9. Les positions du Sénat ne sont pas copiées dans le dépôt. Ne pas dire que le dessin est officiel.
- **Sièges absents, session 2026** : 40 votes sur 99 871 sans siège en base (chiffre de #806, à recouper avec les constats ci-dessous) ; comptés à part (« non placés »), jamais posés.
- **Sièges absents, Assemblée** : 122 votes sans siège sur 40 scrutins de la 17e législature (constat du 2027-01-02, base de dev). Ils sont comptés à part, jamais posés. Quatre scrutins de l'Assemblée dépassent 10 votes non placés (maximum 23) : c'est le seuil du contrôle de la revue automatique (`UNPLACED_DOUBT_MAX`), qui laisse alors le short en brouillon. Le seuil de 10 est à valider par Mathieu.
- **Sièges absents, Sénat** : sessions 2023 à 2026, tous les scrutins ont au moins un siège ; maximum 9 votes sans siège par scrutin (constat du 2027-01-02, base de dev). Ils sont comptés à part, jamais posés.
- **Scrutins sans aucun siège** : Sénat, session 2020 (190 scrutins) et session 2021 (153), tous sans siège ; session 2022, 158 des 331 scrutins (aucun `siege` dans le fichier public) ; Assemblée, législatures 14 à 16 (aucun `numPlace`, d'après le code de `an-scrutins.ts`, non mesuré en base). Pour ces scrutins, la page et la vidéo n'affichent que les chiffres.
- **Table `senate_seats`** : plus lue par le site ni par les vidéos (#797). Elle est toujours écrite par `ingest:senat:seats` (étape `ingest-senat` du DAG) et lue par `merge-duplicate-officials`. Son retrait (table, commande, étape de DAG) n'est pas décidé : à trancher par Mathieu.

## Régression visuelle : le bloc « Mandat en cours » dépend encore de l'ingestion

`packages/e2e/tests/visual.spec.ts` capture le bloc `#mandat` d'une fiche élue de référence (nom tracé hors dépôt). Les lignes de ce bloc (circonscription, département, code
postal, code INSEE, groupe politique) ne sont rendues que si la donnée existe :
une ingestion RNE qui en ajoute ou en retire une change la hauteur du bloc, donc
la taille de l'image, et le masque sur la date de récupération n'y peut rien.

C'est le dernier des sept tests visuels à dépendre des données : les six autres
capturent du texte éditorial, un contenu figé par le test, ou des zones sorties
du flux. Celui-ci résiste parce qu'il vérifie précisément le rendu d'un vrai
mandat ; le rendre insensible reviendrait à ne plus rien vérifier. À reprendre
le jour où il échoue pour de bon, avec une fiche figée ou un jeu de données de
test.

## Régression visuelle : année du pied de page (#645)

`BaseLayout.astro` écrit « © 2024–{année} » avec `new Date().getFullYear()` au rendu. Les captures pleine page (accueil, à propos, données personnelles, présidentielle desktop et mobile) contiennent donc l'année courante : elles changent chaque 1er janvier, et la CI compare à la base de production. Aucun masque n'existe pour cet élément.

Au 1er janvier 2028, à régénérer par `sh scripts/visual-regression-docker.sh --update-snapshots=all`, puis revue des captures (seule la ligne de copyright doit changer). Solution de rechange : poser un masque sur le texte « © 2024– » dans `visual.spec.ts`, ce qui change toutes ces captures une fois.

## Annuaire `/elus` à l'échelle (#572)

Mesures historiques sur la branche Neon de dev, avant le retrait de la garde #573 (#562, PR #584) : 527 876 élus, 778 785 mandats, client côté serveur, p50 / p95, 10 appels par scénario, garde active (72 174 élus avec un mandat en cours visible) :

- Filtre par défaut : 310 / 410 ms ; recherche par nom (« martin », 1 400 élus) : 640 / 950 ms ; tri par département : 350 / 410 ms ; `type=maire` : 310 / 360 ms ; pagination (10 pages suivantes) : 210 à 310 ms par page.
- Premier calcul des compteurs et listes (cache d'une heure, par instance) : environ 0,6 s ; le total des élus filtrés et les compteurs sont agrégés à part.
- Build `astro build` (dev, 27 Mo de sortie, 29 pages HTML statiques) : 31 s, 930 Mo de pic mémoire.

Écarts et limites connus :

- `page=N` n'existe plus : la pagination passe par `apres` (curseur). Les anciens liens `?page=3` affichent la première page.
- Recherche `q` de l'annuaire (#583, décision de Mathieu) : préfixe sur le nom (« nom prénom » ou « prénom nom »), même normalisation et mêmes index (0057) que la recherche d'accueil. Changement visible : la circonscription et le département ne sont plus cherchés par `q` (les filtres de département couvrent ce besoin), et une recherche par partie du nom (« ean dup ») ne trouve plus l'élu. Saisie de moins de 3 caractères : filtre ignoré (serveur et interface).
- Le tri par département prend le plus petit département des mandats visibles, pas le premier mandat par priorité de type.
- Le `count(*)` du total de `/elus` (tri par défaut, mandat en cours) reste un parcours des élus et des mandats : environ 580 ms sur dev (EXPLAIN ANALYZE, 21/12/2026). L'index `officials_name_order_idx` (migration 0058) ne le couvre pas.
- Depuis le retrait de la garde (#562, PR #584), les totaux sont ceux de la base entière (environ 530 000 élus) et non plus environ 72 000. Mesure sans garde (EXPLAIN sur dev, avant le retrait par #562 (PR #584)) : compte des élus avec un mandat en cours, environ 270 ms ; page par nom, environ 130 ms. La recherche et le tri par département n'ont pas été mesurés sans garde.
- Tests de pagination contre la base : `packages/site/src/lib/annuaire-elus.db.test.ts`, sautés sans `ANNUAIRE_TEST_DATABASE_URL` (branche de dev uniquement, lecture seule).

## Base légale et mentions : cohérence à traiter

- `docs/DATA-LICENSES.md` (RNE) cite l'article 6.1.e RGPD (mission d'intérêt public) pour le RNE.
- `packages/site/src/pages/donnees-personnelles.astro` invoque l'article 6.1.f (intérêt légitime) pour les fiches et l'année de naissance, et l'article 6.1.e pour d'autres traitements. Cette page ne mentionne pas les conseillers municipaux.
- Le droit d'opposition et la procédure de retrait ne sont pas traités (`docs/DATA-LICENSES.md`, section données personnelles).
- Décision de Mathieu en attente sur la base légale à retenir. Ticket de suite à créer. Ni la page ni la base légale ne sont modifiées par ce ticket.

## Publication des conseillers municipaux et adjoints (#584, 21/12/2026)

La garde #573 est retirée : environ 437 000 fiches sont publiques depuis le 21/12/2026. Limites connues, suivies dans le ticket #583 sauf mention contraire :

- **Cache après publication** : expiration seule, sans purge automatique (fiches une heure, `/elus` et l'API annuaire 5 min, sitemaps 24 h, pré-chauffés après chaque déploiement de production par `scripts/prechauffage-sitemaps.mjs` (#640) ; voir `docs/INGEST.md`, « Rafraîchir le site après une mise à jour »). Une purge immédiate se fait depuis le tableau de bord Vercel du projet (action de Mathieu). Les fiches ne sont pas pré-chauffées : le premier appel d'un robot sur chaque fiche reste un `MISS`.
- **Sitemap** : une partie reste sous 50 000 URLs, mais les bornes sont en cache 5 min. Si le total change entre le calcul des bornes et la lecture d'une partie, cette partie peut dépasser 50 000 URLs et répond 500 jusqu'au prochain calcul (`docs/DOMAINS.md`, « Sitemap des élus »).
- **Recherche `q=martin`** : mesuré sur dev par #584 à 1 702 ms p50 / 2 258 ms p95 (avant publication : 640 / 950 ms en #572). Corrigé par #583 : `q` en préfixe sur le nom (index 0057). Mesure API annuaire, dev, 24 requêtes à concurrence 1 : p50 2 332 ms → 232 ms, p95 5 129 ms → 1 458 ms (mesures du même serveur, IP variées, dev bruité). Index de tri `officials_name_order_idx` (migration 0058) : validée par Mathieu le 21/12/2026, appliquée en production par la CI au merge.
- **`too_broad` sur « martin »** : la saisie dépasse le seuil de 1 500 fiches publiques et renvoie `too_broad` (`packages/site/src/lib/search-elus.ts`) : l'interface demande de préciser.
- **Limite de débit** : applicative par IP sur `/api/recherche-elus` et `/api/annuaire-elus` (#583, 60 requêtes par minute, clé `x-vercel-forwarded-for`, `lib/rate-limit.ts`). Par instance, donc un plancher. La règle WAF Vercel globale est décrite dans docs/ARCHITECTURE.md, section « Limite de débit des recherches d'élus » ; son application est une action de Mathieu.
- **Adjoints : « mises à jour de rang »** : les trois mises à jour de rang relevées sur dev viennent de la convergence du second passage (mandats créés au second passage), pas de changements de rang. La règle de rang reste : date de début de fonction postérieure → historisation (clôture et nouveau mandat) ; sinon mise à jour en place (`docs/INGEST.md`, « Mandats d'adjoint »).
- **Quatorze couples à deux fonctions d'adjoint** (dev, 20/12/2026) : une seule fonction est retenue, la plus récente (`docs/DOMAINS.md`, « Source conseillers municipaux »).

## Trafic des robots et disponibilité du site (#635, #652, #653)

Relevé Vercel du 2026-11-29 au 2026-12-28 : 2 015 575 requêtes, dont 986 989 de sept robots d'IA, pour 720 de Googlebot (détail dans `docs/DOMAINS.md`, « Robots d'exploration »). Le plafond de dépenses de l'équipe Vercel a été atteint et le site mis en pause trois fois entre le 22 et le 27 décembre 2026 (environ 62 heures). Limites restantes après #652 :

- **Robots qui ignorent `robots.txt`** : 308 137 requêtes de robots que Vercel ne sait pas nommer (réseaux GTT Communications, Datacamp et M247 d'après #635). `robots.txt` ne les arrête pas : pare-feu Vercel, action de Mathieu (#653).
- **Région des fonctions** : le projet Vercel du site exécute ses fonctions en `iad1` (Washington) alors que la base Neon est en `aws-eu-central-1` (Francfort), réglages lus le 2026-12-29 dans les projets Vercel et Neon. Chaque requête SQL d'une page rendue à la demande traverse l'Atlantique. Réglage du projet Vercel, action de Mathieu (#653) ; même réglage que pour l'admin (`docs/ADMIN-VERCEL.md`). L'en-tête `x-vercel-id` lu le 2026-12-30 sur l'index des sitemaps indique `fra1` (un seul en-tête, à vérifier avant d'agir : `docs/investigations/M31-temps-de-reponse.md`, 3.5).
- **Pages rendues à chaque visite de robot** : cache CDN d'une heure sur les fiches, sans effet pour un robot qui lit chaque adresse une seule fois. Mesure du 2026-12-30 (#639, `docs/investigations/M31-temps-de-reponse.md`) : une machine, une nuit, une requête par URL ; 83 fiches sur 83 en `MISS` au premier appel, TTFB médiane 0,6 s et p95 0,9 s ; sitemaps à froid de 1,0 à 4,3 s. SQL en local sur la base de dev (pas la production) : 26 requêtes par fiche de maire, 21 par fiche de député. Reste ouverte la cause des 5xx du relevé du 2026-12-29. Suivi par #639 (mesure) et #640 (pré-chauffage des sitemaps après chaque déploiement, sans allonger le cache des fiches).
- **Plafond de dépenses commun** : il est partagé par tous les projets de l'équipe Vercel, une mise en pause touche donc aussi les autres projets.

## CI : build de déploiement (#709)

- **Le build de l'adaptateur Vercel n'est pas exercé sur les PR** : `vercel build` ne tourne qu'au push sur `main`. Le 2026-12-27 (run 52159309051), satori est passé de 0.64 à 0.67 (#615) et n'a plus dépendu de `harfbuzzjs`, alors que `includeFiles` (`packages/site/astro.config.ts`) pointait encore vers `harfbuzzjs/hb.wasm` : le déploiement a échoué avec `ENOENT`, la PR était verte. Corrigé par #616, qui a retiré `includeFiles`. Ce cas ne peut pas revenir tel quel, mais une erreur du même type (hook `astro:build:done` de l'adaptateur) resterait invisible avant la fusion. Un `astro build` du site sur les PR l'aurait montrée ; non ajouté.

## Dates de mise à jour des mandats maires (#647)

- **`mandates.updated_at` bouge à chaque passage de `ingest:maires`** : `packages/ingest/src/upsert/mayors.ts` réécrit sans condition le mandat en cours de chaque maire (`updatedAt: new Date()`), même sans changement. Toutes les 5 jours, la date de tous les mandats maires est donc neuve. Le `lastmod` des sitemaps communes n'utilise pas cette colonne (#647). À corriger : n'écrire que si district, département, date ou fin changent (`planCommuneChanges` fait déjà ce calcul pour `communes`). Même motif signalé le même soir pour `ingest:senat` (`senators.ts`, `senat-mandats-2026.ts` : `updated_at` réécrit sur 3 732 mandats de sénateur sans changement). `conseillers-municipaux.ts` écrit sous garde de changement dans le bloc vérifié ; les autres écritures de mandats n'ont pas été revues une à une.
