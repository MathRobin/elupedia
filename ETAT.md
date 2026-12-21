# État du projet

Mémoire du chef de projet Claude Code. Lu au démarrage, mis à jour par `/cloture`. Fichier public : aucun secret, aucune donnée personnelle, aucun jugement sur un élu.

## Dernière mise à jour

- Date : 2026-12-21
- Session : milestone M28 « Adjoints au maire » : ingestion en prod des conseillers municipaux et des adjoints, pagination des lectures Neon (#575), publication des ~437 000 fiches (retrait du garde, #562), sitemap en index (#570), recherche d'accueil à la demande (#571), annuaire `/elus` paginé côté serveur (#572), limite de débit et index de tri (#583), docs de fin de milestone (#564), tests globaux (#565)

## En cours

- M28 : 12 tickets sur 15 en Done (#559, #560, #561, #562, #563, #564, #570, #571, #572, #573, #575, #583). Restent :
  - #565 (tests globaux) : lint, format, typecheck, tests unitaires et `vitest` racine verts sur `main` (2 664 + 775 tests). Il manque l'e2e complet, à lancer en local par Mathieu (site en dev sur :4321, base de dev).
  - #566 (premier run planifié des conseillers municipaux) : reste In Progress jusqu'au 2027-01-15 12:00 UTC, première exécution du DAG `ingest-conseillers-municipaux`.
  - #586 (RGPD : mentions et procédure de retrait pour les conseillers municipaux et adjoints) : en Backlog, deux décisions à prendre (voir Questions ouvertes).
- #542 (portraits des membres du gouvernement) : lot 2 livré (silhouette neutre). Le lot 3 attend une autorisation écrite (ticket manuel #544, sans suivi actif).
- #546 (objet de la mission affiché sur la fiche) : lot 1 livré (colonne `mission_subject`, migration 0055, saisie dans l'admin). Lot 2 : renseigner l'objet des 10 décrets déjà liés (textes à fournir par Mathieu, Légifrance refuse l'accès automatisé). Lot 3 : affichage sur la fiche publique.
- #504 : lots 1 et 2 mergés ; exécution en prod du script de correction des slugs encore à faire.
- Deux PR ouvertes hors M28, non suivies par ce chef de projet (voir ci-dessous).

## PR en attente de merge

- #588 : durcissement de l'authentification et des actions serveur de l'admin (ouverte le 2026-12-21, hors session de pilotage : revue et vérification non faites ici, CI verte).
- #558 : mise à jour des dépendances par Dependabot (23 paquets, ouverte le 2026-12-19, CI verte, mergeabilité non déterminée par GitHub).

## Décisions

- Source de vérité des tickets : GitHub Project (Backlog, Ready, In Progress, In Review, Done).
- Une branche et une PR par ticket, pas de push direct sur `main`. Un seul agent écrit à la fois dans le worktree de session (garde-fou) : les tickets s'enchaînent.
- Ticket Done au merge de la PR quand elle le ferme ; une PR « Refs » laisse le ticket ouvert.
- Mission parlementaire (« en mission ») : mandat requalifié en `charge_de_mission` (`mission_validee`) sur la foi du décret individuel du JORF, lien conservé dans `mandate_corrections.source_url`. Plus aucune décision `information_fausse` en prod ; cette décision exige désormais un `source_url` (contrainte en base, #513).
- Légifrance et les sites des ministères refusent l'accès automatisé (blocage anti-bot, jamais contourné) : les textes des décrets sont collés à la main par Mathieu.
- Pages d'information du site : lieu de naissance masqué (JSON-LD compris), consentement via tarteaucitron à compléter (Vercel Analytics à brancher comme service, ticket #540), mention légale de l'éditeur et de l'hébergeur (#533 mergée).
- Portraits du gouvernement : pas de collecte automatisée sur info.gouv.fr ni sur les sites ministériels sans autorisation écrite (option b) ; silhouette neutre pour tout élu sans photo, sur toutes les surfaces.
- Migrations en deux PR quand le code lit ou écrit la colonne (expand puis code) ; `drizzle.config.ts` pointe sur `schema/index.ts`.
- M28, ingestion : option A de Mathieu (tous les conseillers municipaux en prod, publication différée). Runs prod du 2026-12-20, vérifiés en lecture seule : 90 344 → 527 876 fiches, 509 480 mandats `conseiller_municipal` (509 472 au premier passage, 8 au second), 116 822 mandats `adjoint_maire` (rang 1 à 36, colonne `mandates.rank`, migration 0056), second passage sans écriture. Règle des doublons d'adjoints : la fonction la plus récente l'emporte ; changement de rang avec date de début postérieure = historisation, sinon mise à jour en place. Pas de `data_provenance` pour les adjoints, comme pour les conseillers.
- M28, lectures Neon : le driver HTTP plafonne chaque réponse à 64 MiB ; les lectures de `officials` et `mandates` passent par une pagination keyset (`utils/paged-select.ts`, #575). Aucune lecture non paginée sur ces tables.
- M28, publication : garde d'exposition temporaire retirée par #562 (PR #584, 2026-12-21), ~437 000 fiches de conseillers municipaux et d'adjoints publiques. Licence RNE validée par Mathieu le 2026-12-21 (Licence Ouverte 2.0, base RGPD art. 6.1.e, voir `docs/DATA-LICENSES.md`). Année de naissance seule affichée (« Né en 1968 »), année de décès uniquement dans le JSON-LD. Sitemap des élus en index de 11 parties de 50 000 URL au plus.
- M28, recherche : recherche d'accueil à la demande (endpoint `/api/recherche-elus`, index de nom, migration 0057, plafond de 1 500 candidats : les noms très courants renvoient « trop de résultats ») ; annuaire `/elus` en SSR paginé par curseur, filtre `q` par préfixe sur le nom (la recherche libre sur circonscription et département est abandonnée, les filtres de département la remplacent) ; index de tri `officials(last_name, first_name, id)` (migration 0058).
- M28, abus : limite applicative de 60 requêtes par minute et par IP sur les deux endpoints de recherche (par instance, clé `x-vercel-forwarded-for`). La règle de pare-feu Vercel équivalente (60 requêtes par 60 s par IP, action « deny ») est à appliquer par Mathieu, étapes dans `docs/ARCHITECTURE.md`.
- Dagu : les DAG lisent le checkout principal ; il faut un `git pull --ff-only` après chaque merge qui change un DAG. DAG conseillers municipaux : cron `0 12 15 1,4,7,10 *` UTC, `timeout_sec: 1800` (snake_case obligatoire), étape finale de relance du site.
- Cache : pages à la demande en CDN (fiches 3 600 s puis 86 400 s de rafraîchissement en arrière-plan, annuaire et APIs 300 s, sitemaps 86 400 s) ; relance du site par `rebuild:site` (Deploy Hook) ; purge immédiate depuis le tableau de bord Vercel, à faire par Mathieu.
- Branche Neon de dev recopiée depuis la prod le 2026-12-18 ; accès à sa chaîne de connexion uniquement par variable d'environnement, jamais dans un fichier ni un journal.
- Branches Neon de sauvegarde et de test de M28 à supprimer après accord de Mathieu : `prod-pre-cm-566`, `prod-pre-adj-561`, `dev-pre-cm-566`, `test-566-rerun`, `test-566-reprise`.

## Questions ouvertes

- #586 : base légale des fiches de conseillers municipaux (art. 6.1.e ou 6.1.f RGPD, la page `/donnees-personnelles` et `docs/DATA-LICENSES.md` divergent) et avis juridique externe ou non.
- Règle de pare-feu Vercel de limite de débit : à appliquer par Mathieu (la commande en ligne de commande de la doc est marquée « à vérifier avant usage »).
- #565 : e2e complet à lancer par Mathieu.
- Écart non expliqué après le run manuel de `ingest:maires` du 2026-12-21 : 1 fiche et 3 mandats de moins qu'au relevé précédent (527 875 fiches, 778 768 mandats, 509 479 mandats de conseiller municipal). Des DAG ont tourné entre les deux relevés.
- Cas « trop de résultats » de la recherche d'accueil pour les noms très courants : deux options notées dans #583 (tri par pertinence sur le préfixe exact, ou plafond relevé à 3 000), non traitées.
- Valeurs de l'éditeur et de l'hébergeur de #533 : à confirmer après déploiement.
- Dates de deux décrets de mission différentes de celles de la base : à trancher par Mathieu, hors #535.
- Tickets #523 (pages d'information, valeurs Neon à confirmer) et #457 (page gouvernement, PR mergée) : encore In Review / In Progress alors que leurs PR sont mergées ; à passer en Done si Mathieu confirme.
- Rattachement des candidats aux législatives par nom + date de naissance (ticket rédigé, non créé).
- Source des résultats d'élections (#541) et consentement des tiers (#540) : en Backlog, à planifier.
- #537 (contrôle des 36 mandats / JORF) créé sans validation préalable : à garder ou fermer.
- Attribution Font Awesome (CC BY 4.0) absente de `docs/DATA-LICENSES.md` (site et admin).
- `docs/ADMIN-VERCEL.md` présente encore comme todolist une mise en place déjà faite.
- Trailer des commits des agents : certains portent « Claude Haiku 5.5 » au lieu de « Claude Sonnet 5.5 » (cosmétique, non résolu).
