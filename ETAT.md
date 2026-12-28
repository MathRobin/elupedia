# État du projet

Mémoire du chef de projet Claude Code. Lu au démarrage, mis à jour par `/cloture`. Fichier public : aucun secret, aucune donnée personnelle, aucun jugement sur un élu.

## Dernière mise à jour

- Date : 2026-12-27 (seconde session du jour)
- Session : #608 livré (PR #613, fusionnée par Mathieu), #609 livré (PR #614, audit exécuté sur la dev, fusionnée) ; #618 (`/cloture` : contrôle du changelog et de la feuille de route, en lecture seule) fusionnée, #540 repris puis gelé (Bursae), mises à jour de dépendances (PR #594 remplacée par #615, fusionnée sans `@playwright/test`), branche Neon de dev recopiée de nouveau. Série précédente de la même journée : huit PR fusionnées (#597, #598, #599, #600, #603, #604, #606, #607) ; session du 2026-12-24 : clôture de M28 et trois tickets d'administration (#590, #588, #592).

## En cours

- #540 (tiers sans consentement), PR #605 en brouillon, non fusionnée. Livré et approuvé par `revue` à la troisième relecture (commit 94133b7), puis deux retouches mineures non relues (d0b5756) : Inter et Font Awesome servis par le site ; Vercel Analytics et iframe Bursae chargés après accord (`no-referrer` sur l'iframe, contrôle d'origine de l'URL Bursae, plus de `preconnect` vers l'Assemblée nationale) ; page « Données personnelles » à deux services soumis à accord ; test garde-fou `consentement-tiers.test.ts` lancé par la CI. Non constaté : build du site, e2e, parcours Bursae après accord. Bursae est gelé (décision de Mathieu du 2026-12-27) : la PR reste en brouillon et le ticket In Progress.
- #553 (slugs à suffixe orphelin) : l'outil est sur `main` (`ingest:official-slugs --suffixes`, `--restore`, garde-fous `--expect` et `--expect-hash`). #608 est livré : l'application en prod n'est plus gelée, mais le compte de 1 310 fiches corrigeables date d'avant #608 et d'avant la garde sur les slugs redirigés. À refaire : dry-run sur la base de dev, relecture de la liste et application par Mathieu (procédure dans `docs/INGEST.md`). Ni l'application ni le retour arrière n'ont été exécutés sur une base.
- #608 (attribution des slugs et `official_slug_redirects`) : livré, PR #613 fusionnée par Mathieu (commit 4e5a4ce). Ticket fermé et Done (« Closes #608 »).
- #609 (sénatoriales 2026 sans date de naissance) : livré, PR #614 fusionnée. Audit exécuté le 2026-12-27 sur la dev (recopiée de la prod à 18:02 UTC, donc avant le correctif) : 27 430 clés nom + prénom partagées ; 51 sénateurs actifs sur une clé partagée, dont 32 ouverts en 2026 ; 0 mandat de député clos au 2026-10-01 (à confirmer). Le correctif n'agit que sur les nouveaux rattachements : la réparation des existants est le ticket #617 (Backlog). Relancer l'audit après le prochain déploiement.
- Suite, non commencée : #595 (investigation des dossiers législatifs AN, sans code d'ingestion), #481 puis #458 (documentation), #462 puis #447 (admin). Tickets créés : #619 (montée de Playwright en 1.66, Backlog) et #617 (réparation des rattachements ambigus de sénateurs, Backlog). Proposé, non créé (validation de Mathieu requise) : durcissement des homonymes (repli `bySlug` des sénateurs, 404 sans redirection dans `merge-duplicate-officials.ts`, alias orphelin).
- M28 : restent #565 (tests globaux, e2e complet à lancer), #566 (premier run planifié des conseillers municipaux, In Progress jusqu'au 2027-01-15 12:00 UTC) et #586 (RGPD des conseillers municipaux, deux décisions à prendre).
- #542 (portraits des membres du gouvernement) : lot 2 livré ; le lot 3 attend une autorisation écrite (ticket manuel #544, sans suivi actif).
- #546 (objet de la mission) : lot 1 livré ; lot 2 (textes à fournir par Mathieu) et lot 3 (affichage public) à faire.
- #504 : lots 1 et 2 mergés ; exécution en prod du script de correction des slugs encore à faire (la table `official_slug_redirects` est vide en prod au 2026-12-27). #608 est livré, et `planSlugRepairs` laisse désormais « à trancher » une cible ou un slug courant déjà redirigé : relancer le dry-run sur dev avant application.
- Projet Vercel de l'admin en pause depuis le 2026-12-22 : `admin.elupedia.fr` répond 503, les déploiements de l'admin sont bloqués et le contrôle « Vercel » échoue sur toutes les PR (sans rapport avec leur contenu). Les changements d'admin fusionnés depuis (#593, #606) ne sont pas en ligne.

## PR en attente de merge

- #605 : #540, brouillon, gelé (Bursae). Ne pas fusionner.
- #614 et #618 : fusionnées le 2026-12-27 (voir ci-dessus).

## Décisions

- Source de vérité des tickets : GitHub Project (Backlog, Ready, In Progress, In Review, Done).
- Une branche et une PR par ticket, pas de push direct sur `main`. Un seul agent écrit à la fois dans le worktree de session (garde-fou) : les tickets s'enchaînent.
- Ticket Done au merge de la PR quand elle le ferme ; une PR « Refs » laisse le ticket ouvert.
- Série du 2026-12-27 : Mathieu a autorisé le chef de projet à fusionner lui-même une PR une fois approuvée par `revue` et la CI verte (`ci` et « Régression visuelle (Playwright) »). Autorisation donnée pour cette série ; à confirmer pour les sessions suivantes. Seconde session du jour : Mathieu a fusionné #613 lui-même ; #615 (remplaçante de #594) a été fusionnée par une session déléguée sur sa décision explicite ; #616 (correctif du déploiement après #615) a aussi été fusionnée par cette session déléguée. Mathieu a ensuite demandé de fusionner #618 et #614 « quand c'est prêt » : fait par le chef de projet après approbation de `revue` et CI verte (`ci` et régression visuelle ; le contrôle Vercel de l'admin reste rouge, projet en pause).
- Fiches élu (#551) : un slug inconnu ou une fiche sans aucune ligne de mandat répond 404 (page « Page introuvable ») ; une fiche dont tous les mandats sont erronés reste servie ; les anciens slugs redirigés répondent 301.
- Page `/gouvernement` (#470) : une personne à plusieurs mandats gouvernementaux apparaît une fois, avec un bloc par mandat.
- Cartes de liens (#534) : carte « Site web » pour un élu non maire qui a un site officiel, carte « Mairie » inchangée pour les maires ; les sous-titres de carte sont rendus en texte (plus d'injection HTML possible par une URL).
- JSON-LD (#555) : construction du `Person` dans un module testé ; sérialisation échappée sur tout le site (`serializeJsonLd`), un test interdit le retour à `JSON.stringify` nu. Le groupe politique est dans `affiliation`, `memberOf` ne porte que les commissions actives, `sameAs` contient la fiche officielle de l'assemblée et exclut le site de la commune. Aucune date ni lieu de naissance.
- Sitemaps des élus (#552) : trois familles (parlementaires, maires, autres élus locaux), 50 000 URL au plus par fichier, `lastmod` = `officials.updated_at` (ne bouge pas quand seul un mandat est ajouté), fiches sans mandat exclues. Les anciennes URL `sitemap-elus-N.xml` répondent 404, `sitemap-elus.xml` renvoie vers les nouvelles. Mesure en prod à froid : 4 à 13 s par fichier, puis cache CDN de 24 h.
- Pages `/deputes`, `/senateurs`, `/eurodeputes` (#554) : liste complète en liens, par département (députés, sénateurs) ou par groupe (eurodéputés), ordre alphabétique, groupe écrit en texte. Pagination de `/elus` en liens suivables sans JavaScript, par curseur (pas de `?page=N`) ; sans JavaScript le lien de retour s'appelle « Première page ». Pages 2 et suivantes canoniques sur elles-mêmes, pages filtrées canoniques sur `/elus`. Le test e2e garde un plancher au lieu de 577 députés (voir Questions ouvertes).
- Cohérence (#556) : règle `official_without_mandate` dans `check:coherence` (lecture seule). 0 cas en prod au 2026-12-27.
- Consentement (#540, décision de Mathieu du 2026-12-27) : l'iframe Bursae (budget de commune) ne se charge qu'après accord ; les images externes (photos des assemblées et des communes, Wikimedia Commons) sont une exception écrite dans la page « Données personnelles ». Vercel Analytics est conservé derrière le bandeau (décision du 2026-12-18).
- Slugs (#553) : une correction n'est proposée que si la base est libre (fiches et redirections), correspond au nom et n'a qu'un candidat ; les homonymes ne sont jamais départagés automatiquement. La liste nominative des corrections reste hors dépôt.
- Mission parlementaire (« en mission ») : mandat requalifié en `charge_de_mission` (`mission_validee`) sur la foi du décret individuel du JORF, lien conservé dans `mandate_corrections.source_url`. Plus aucune décision `information_fausse` en prod ; cette décision exige un `source_url` (contrainte en base, #513).
- Légifrance et les sites des ministères refusent l'accès automatisé (blocage anti-bot, jamais contourné) : les textes des décrets sont collés à la main par Mathieu.
- Portraits du gouvernement : pas de collecte automatisée sur info.gouv.fr ni sur les sites ministériels sans autorisation écrite ; silhouette neutre pour tout élu sans photo.
- Migrations en deux PR quand le code lit ou écrit la colonne (expand puis code) ; `drizzle.config.ts` pointe sur `schema/index.ts`.
- M28, ingestion : tous les conseillers municipaux en prod (option A). Règle des doublons d'adjoints : la fonction la plus récente l'emporte. Pas de `data_provenance` pour les adjoints ni les conseillers.
- M28, lectures Neon : le driver HTTP plafonne chaque réponse à 64 MiB ; lectures de `officials` et `mandates` par pagination keyset (`utils/paged-select.ts`).
- M28, publication : licence RNE validée le 2026-12-21 (Licence Ouverte 2.0, base RGPD art. 6.1.e, voir `docs/DATA-LICENSES.md`). Année de naissance seule affichée, année de décès uniquement dans le JSON-LD.
- M28, recherche : recherche d'accueil à la demande (plafond de 1 500 candidats), annuaire `/elus` en SSR paginé par curseur, filtre `q` par préfixe sur le nom.
- M28, abus : limite applicative de 60 requêtes par minute et par IP sur les deux endpoints de recherche ; la règle de pare-feu Vercel équivalente reste à appliquer par Mathieu.
- Dagu : les DAG lisent le checkout principal ; `git pull --ff-only` après chaque merge qui change un DAG. Aucun DAG n'appelle `check:coherence`.
- Cache : fiches 3 600 s puis 86 400 s de rafraîchissement en arrière-plan, annuaire et APIs 300 s, sitemaps 86 400 s ; relance du site par `rebuild:site` ; purge immédiate depuis le tableau de bord Vercel, par Mathieu.
- Déploiement du site : il ne tourne que sur `main`, après fusion (pas d'aperçu par PR). Deux fusions rapprochées annulent le premier déploiement, le second contient les deux.
- Admin, authentification (#588) : compte relu en base à chaque session ; base injoignable = session fermée.
- Admin, rôles (#592, option A) : les modérateurs gardent l'écriture sur `/programmes`.
- Le build Vercel de l'admin vérifie aussi les types des fichiers de test : contrôle local par `yarn tsc -p packages/admin/tsconfig.json --noEmit`.
- Branche Neon de dev recopiée depuis la prod une seconde fois le 2026-12-27 (18:02 UTC, comptes identiques à la prod au contrôle : 527 875 `officials`, 778 768 `mandates`, 0 `official_slug_redirects`) ; l'état d'avant est conservé sous `dev-avant-recopie-2026-12-27-b` et `-c`, en plus de `dev-avant-recopie-2026-12-27`. Accès à la chaîne de connexion uniquement par variable d'environnement, jamais dans un fichier ni un journal.
- Slugs (#608) : un slug est pris s'il est porté par une fiche ou figure dans `official_slug_redirects` (module `packages/ingest/src/upsert/slug-pool.ts`, utilisé par toutes les ingestions). `planSlugRepairs` traite une cible redirigée, et un slug courant déjà redirigé, comme cas à trancher. Sénateurs : un ancien slug redirigé donne une fiche suffixée (pas de rattachement par la redirection) ; risques documentés dans `docs/KNOWN-ISSUES.md` (doublon si l'appariement échoue, repli `bySlug` sans contrôle de naissance).
- Sénatoriales (#609) : une clé nom + prénom ambiguë (plusieurs fiches, ou plusieurs élus homonymes dans la source) n'est ni rattachée ni créée. Audit en lecture seule par `ingest:senat:audit-homonymes`, `--list <fichier>` écrit hors dépôt, refusé si le fichier existe ou s'il est sous la racine du dépôt.
- Bursae gelé (décision de Mathieu du 2026-12-27) : plus aucun travail ni vérification sur l'iframe Bursae tant qu'il ne rouvre pas le sujet.
- Dépendances : PR #594 de Dependabot remplacée par #615 (mêmes 24 paquets sans `@playwright/test`, qui reste en 1.65.2 avec l'image CI `v1.65.1-noble`). Une commande `@dependabot ignore` posée pendant l'opération peut encore masquer Playwright 1.66 : à lever quand le ticket de montée sera pris.
- Branches Neon à supprimer après accord de Mathieu : `prod-pre-merge-dati`, `prod-pre-cm-566`, `prod-pre-adj-561`, `dev-pre-cm-566`, `test-566-rerun`, `test-566-reprise`, `dev-avant-recopie-2026-12-27`, `dev-avant-recopie-2026-12-27-b`, `dev-avant-recopie-2026-12-27-c`.

## Questions ouvertes

- Projet Vercel de l'admin en pause : question de budget, à trancher par Mathieu. Après réactivation, redéployer `main` et vérifier la connexion.
- #555 : test des résultats enrichis de Google sur une fiche de député, à faire à la main par Mathieu (noté sur le ticket).
- #540 : Bursae gelé. Restent non constatés : build du site et e2e de la PR #605, comportement réel de Vercel Analytics après accord en production, parcours Bursae après accord, licence et CGU de Bursae (absentes de `docs/DATA-LICENSES.md`). L'admin charge encore Font Awesome depuis un CDN tiers.
- Députés : 565 mandats en cours en prod pour 577 sièges, et 350 sénateurs en cours pour 348 sièges (dont 2 sans groupe politique). Écarts non expliqués, à examiner (données, pas affichage).
- `check:coherence` signale 660 incohérences sur la base de dev (règles existantes, parrainages notamment) : non examinées.
- Suite e2e complète contre la base de dev : quelques échecs présents aussi sur `main` (`mandate-types`, `decret-mission`, un test instable de la fiche élu), non analysés ; à traiter avec #565.
- Tests à délai de 5 s instables quand toute la suite tourne (`packages/ingest` : `zip.test.ts`, parfois `mayors.test.ts` et `paged-select.test.ts`) : ils passent seuls.
- `/gouvernement` et `/elus` répondent 200 avec un message quand la base ne répond pas (les pages de parlementaires répondent 503) : à aligner.
- `lastmod` des sitemaps ne reflète pas l'ajout d'un mandat seul.
- Noms de personnes réelles encore présents dans des tests et des docs antérieurs à cette session (`official-slug-repair.test.ts`, `docs/INGEST.md`, `docs/KNOWN-ISSUES.md`, un commentaire de `upsert/senat-mandats-2026.ts`) : à remplacer par des exemples fictifs.
- #590 : le schéma de recherche contient `site:https://…` ; si Google ne le comprend pas, retirer `https://`. À vérifier par Mathieu.
- #588 : une erreur 500 possible sur `/login` pendant une panne de base n'a pas été vérifiée à l'exécution. Les points F3 à F5 de la revue de sécurité ne sont pas couverts.
- Échec du DAG de régression visuelle du 2026-12-21 à 04:00 UTC : non analysé.
- #586 : base légale des fiches de conseillers municipaux (art. 6.1.e ou 6.1.f RGPD) et avis juridique externe ou non.
- Règle de pare-feu Vercel de limite de débit : à appliquer par Mathieu.
- Cas « trop de résultats » de la recherche d'accueil pour les noms très courants : deux options notées dans #583, non traitées.
- Dates de deux décrets de mission différentes de celles de la base : à trancher par Mathieu, hors #535.
- #523 (pages d'information) : repassé en In Progress le 2026-12-27 (PR #525 et #533 mergées). Points encore ouverts : consentement, éditeur, licence des textes législatifs, accessibilité.
- Rattachement des candidats aux législatives par nom + date de naissance (ticket rédigé, non créé).
- Source des résultats d'élections (#541) : en Backlog, à planifier.
- #537 (contrôle des 36 mandats / JORF) créé sans validation préalable : à garder ou fermer.
- `docs/ADMIN-VERCEL.md` présente encore comme todolist une mise en place déjà faite.
- Trailer des commits des agents : certains portent un nom de modèle différent de celui attendu (cosmétique, non résolu).
- #609 : confirmer le zéro mandat de député clos au 2026-10-01 et les dates de début des mandats de data.senat.fr ; relancer l'audit après déploiement ; valider le ticket #617 avant tout travail dessus.
- Montée de Playwright en 1.66 : ticket #619 (Backlog), à lever avec le `@dependabot ignore`. `/api/og/default.png` vérifié en production (200, image/png) après #616.
