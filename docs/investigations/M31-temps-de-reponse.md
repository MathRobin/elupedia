# M31T5 : temps de réponse hors cache des fiches élus et des sitemaps

Investigation du ticket #639. Mesure en lecture seule sur la production publique, sans modification du site, sans purge de cache, sans redéploiement, sans appel à l'API Vercel qui modifie quoi que ce soit. Complément SQL en local sur la base de dev (section 3bis). Aucune liste nominative : les fiches sont désignées par leur famille et leur numéro. Les URL testées et les réponses brutes restent hors dépôt, dans le scratchpad de la session.

Mesures de production faites dans la nuit du 2026-12-30 au 2026-12-31 (en-têtes `date` des réponses : de 23:56:50 à 00:01:46 UTC). Lieu : une seule machine, une requête à la fois, au moins 2 s entre deux requêtes, `User-Agent: elupedia-mesure/1.0`. L'en-tête `x-vercel-id` de l'index des sitemaps indique `cdg1::fra1` : edge à Paris, fonction en `fra1`. Un seul en-tête : voir 3.5.

## 1. Méthode

- Sitemaps lus : `sitemap-index.xml`, puis la première partie de chaque famille (`parlementaires`, `maires`, `autres`). Les URL des fiches sont tirées au hasard, graine fixe, dans ces trois fichiers.
- Une requête `curl` par fiche, avec `-w` pour `time_starttransfer` (TTFB) et `time_total`, et lecture des en-têtes `x-vercel-cache`, `age`, `cache-control` et `date`.
- Décompte des 90 requêtes de production : 83 fiches, plus 7 requêtes sur les sitemaps, index compris. Les 7 sitemaps sont : l'index (1), puis trois sitemaps (parlementaires, maires, autres) demandés une première fois, puis demandés une seconde fois. Mon script de relevé avait supprimé le corps de ces trois premières réponses, d'où la seconde passe. Les deux passes ont été enregistrées et sont comptées. Aucune autre requête n'a été envoyée au site public.
- Une seule requête par URL de fiche : pas de paire « premier appel / appel suivant » sur les fiches (limite 4.3).

## 2. Agrégats de production

Fiches (une requête par fiche, durées en secondes). Les 83 réponses sont en HTTP 200, `age` 0 et `x-vercel-cache` `MISS` : c'est le premier appel de chaque URL, il est servi par la fonction.

| Famille                                                                         | n   | TTFB médiane | TTFB p95 | TTFB min–max | Temps total médiane | Cache `x-vercel-cache` |
| ------------------------------------------------------------------------------- | --- | ------------ | -------- | ------------ | ------------------- | ---------------------- |
| Parlementaire                                                                   | 28  | 0,598        | 0,978    | 0,463–1,014  | 0,700               | 28 MISS                |
| Maire                                                                           | 28  | 0,695        | 1,065    | 0,514–1,103  | 0,783               | 28 MISS                |
| Conseiller municipal (sitemap `autres`, mandat principal non vérifié par fiche) | 27  | 0,533        | 0,832    | 0,449–0,910  | 0,559               | 27 MISS                |
| Ensemble                                                                        | 83  | 0,601        | 0,917    | 0,449–1,103  | 0,689               | 83 MISS                |

Le p95 est calculé par rang (méthode du plus proche rang) sur 27 à 28 valeurs : il est proche du maximum et ne vaut que comme ordre de grandeur.

Sitemaps (une requête à froid, puis une relecture quelques secondes plus tard, une seule par fichier) :

| Fichier                  | Froid : TTFB / total (s) | Taille  | Relecture : TTFB (s) | Relecture : cache |
| ------------------------ | ------------------------ | ------- | -------------------- | ----------------- |
| Index                    | 4,21 / 4,21              | 1 266 o | non relu             | MISS              |
| Parlementaires, partie 1 | 2,86 / 3,05              | 678 Ko  | 0,18                 | HIT (age 18 s)    |
| Maires, partie 1         | 4,32 / 4,71              | 8,7 Mo  | 0,27                 | HIT (age 19 s)    |
| Autres, partie 1         | 1,00 / 1,56              | 9,5 Mo  | 0,26                 | HIT (age 18 s)    |

Les « froid » sont les premières requêtes de la nuit (première passe) ; les relectures sont celles de la seconde passe.

## 3. Constats

1. Les 83 fiches répondent en `MISS` au premier appel. Le TTFB médian est de 0,6 s, le maximum de 1,10 s. Aucune fiche ne dépasse 1,2 s de TTFB. Le relevé ne dit rien d'un second appel.
2. Sur les 90 requêtes de production : 90 réponses HTTP 200 (index, 6 sitemaps, 83 fiches). Aucune 5xx, aucun délai dépassé.
3. Les sitemaps sont plus lents à froid que les fiches : 1,0 à 4,3 s de TTFB contre 0,4 à 1,1 s. Sur une relecture unique par fichier, l'edge sert la réponse en 0,2 à 0,3 s en `HIT` : le cache fonctionne sur les sitemaps, observé une fois par fichier.
4. Le code annonce `Cache-Control: public, s-maxage=…` : `s-maxage=86400` (24 h) sur `sitemap-index.xml`, `sitemap-elus.xml`, `sitemap-scrutins.xml` et `sitemap-static.xml`, et `s-maxage=3600` sur la fiche `elus/[slug]` (1 h, `stale-while-revalidate=86400`). L'en-tête reçu, sur les fiches comme sur les sitemaps, vaut seulement `public` : `s-maxage` n'apparaît pas à l'extérieur. Le HIT des sitemaps montre que l'edge applique une durée de cache ; la durée réelle des fiches reste non vérifiée (il faut un second appel sur une fiche).
5. `x-vercel-id` de l'index : `cdg1::fra1`. `docs/KNOWN-ISSUES.md` (section Trafic des robots) note une fonction en `iad1`, lue le 2026-12-29. Un seul en-tête, une seule date, aucun en-tête de fiche relevé : la région de fonction n'est pas établie.

## 3bis. Complément SQL en local (base de dev)

Mesure faite depuis la même machine, sur un serveur de développement local (port 4322) connecté à la branche Neon de dev, et non à la production. Instrumentation temporaire, non commitée, retirée avant ce commit : elle enveloppe le client SQL et enregistre, pour chaque requête, sa durée et sa forme (paramètres `$n`, aucune valeur). Le serveur a été arrêté après la mesure.

Deux fiches (une de maire, une de député) tirées dans les sitemaps. Deux passages chacune : le second donne les chiffres ci-dessous (le premier chargeait le code à la demande).

| Fiche         | Requêtes SQL | Somme SQL (ms) | Requête HTTP locale (ms) | Part du SQL | Requête la plus lente (ms) | Médiane (ms) |
| ------------- | ------------ | -------------- | ------------------------ | ----------- | -------------------------- | ------------ |
| Maire         | 26           | 1 106          | 1 173                    | 94 %        | 262                        | 28           |
| Parlementaire | 21           | 1 021          | 1 093                    | 93 %        | 272                        | 29           |

Les cinq requêtes les plus lentes (forme sans valeur de paramètre) :

| Rang | Fiche de maire (ms, part du SQL)                                      | Fiche de député (ms, part du SQL)                                     |
| ---- | --------------------------------------------------------------------- | --------------------------------------------------------------------- |
| 1    | `parliamentary_activity` par `official_id`, tri par date : 262 (24 %) | `parliamentary_activity` par `official_id`, tri par date : 272 (27 %) |
| 2    | `municipal_candidates` par `official_id` : 145 (13 %)                 | `municipal_candidates` par `official_id` : 145 (14 %)                 |
| 3    | `votes` joint à `ballots` par `official_id`, tri par date : 54 (5 %)  | `votes` joint à `ballots` par `official_id`, tri par date : 60 (6 %)  |
| 4    | `decorations` par `official_id`, tri par date de décret : 32 (3 %)    | `officials` (colonne `full`) par `id` : 53 (5 %)                      |
| 5    | `committees` par `official_id`, tri par date de début : 31 (3 %)      | `decorations` par `official_id`, tri par date de décret : 32 (3 %)    |

Lecture : deux requêtes (`parliamentary_activity` et `municipal_candidates`) font à elles seules 407 ms sur la fiche de maire et 417 ms sur la fiche de député. Les temps locaux (1,1 à 1,2 s) sont plus élevés que le TTFB de production (0,6 s médian) : ce serveur de dev, son cache et sa connexion ne sont pas la production. Seules les parts relatives et les formes de requêtes sont à retenir.

## 4. Limites

1. Mesure de production ponctuelle, depuis une seule machine, une fois, de nuit. Ce n'est pas une mesure de charge, et elle ne dit rien du comportement sous trafic de robots.
2. Le ticket demandait 30 fiches par famille (90 requêtes). Les 7 requêtes sur les sitemaps ont réduit le plan à 28, 28 et 27 fiches, pour rester à 90 requêtes au total.
3. Pas de paire « premier appel / appel suivant » sur les fiches : une requête par URL. La durée de cache effective des fiches n'est donc pas mesurée.
4. La famille `autres` regroupe adjoints, conseillers et autres mandats principaux. Elle est étiquetée « conseiller municipal » par commodité ; le mandat principal de chaque fiche n'a pas été vérifié. Seule la partie 1 de ce sitemap (sur dix) est échantillonnée.
5. Mesure SQL faite sur la base de dev, depuis cette machine, sur deux fiches. Elle n'est pas la base de production. Deux fiches, une famille chacune : pas de moyenne.
6. Cause des cinq erreurs 5xx du relevé du 2026-12-29 : non établie. La liste d'URL attendue (M31T1) n'est pas dans le dépôt et n'a pas été retrouvée ; aucune 5xx n'a été reproduite sur 90 requêtes ; les journaux d'exécution Vercel n'ont pas été consultés.
7. Rapprochement avec le temps moyen vu par Google (M31T1) : non fait. Le relevé de M31T1 n'est ni dans le dépôt ni accessible depuis cette session, donc aucune comparaison n'est possible. Une mesure de la latence de la production ne donne pas à elle seule le temps vu par Google.
8. Les temps dépendent de la charge de la production à ce moment-là et du chemin réseau depuis la machine de mesure. Les chiffres ne se comparent qu'entre eux, dans cette nuit.

## 5. Questions ouvertes pour Mathieu

1. Autoriser une seconde série de requêtes sur quelques fiches (par exemple un appel une minute après le premier, puis une heure après), pour mesurer la durée réelle du cache des fiches et le taux de `HIT` au second appel ? Combien de requêtes ?
2. Autoriser la lecture des journaux d'exécution Vercel (lecture seule) pour les cinq 5xx, ou fournir la liste d'URL de M31T1 hors dépôt ?
3. Fournir le relevé de temps moyen de M31T1 pour le rapprochement (limite 7) ?

## 6. Propositions chiffrées pour M31T6 (options, non tranchées)

Les valeurs ci-dessous sont des options à trancher par Mathieu. Aucune n'est décidée ici.

Décision du 2027-01-01 (#640) : sitemaps en option C (24 h plus pré-chauffage après déploiement), script `scripts/prechauffage-sitemaps.mjs`. Fiches : statu quo (1 h), pas de pré-chauffage des fiches.

Nota du 2027-01-01 : le décompte « 15 URL » de l'option C date d'avant #637 (famille `autres` à 10 parties). Après #637, dev compte 3 parties `autres` (tableau de `docs/DOMAINS.md`). L'index public lu le 2027-01-01 liste 6 adresses de sitemap (static, parlementaires 1, maires 1, autres 1 et 2, scrutins), soit 2 parties `autres` : écart avec dev à expliquer côté données, le script suit l'index et n'a pas besoin de liste à jour.

Durées de cache des sitemaps (code actuel : `s-maxage=86400`) :

- A. Statu quo, 24 h. Un premier appel par heure et par edge paie le froid (1,0 à 4,3 s).
- B. 7 jours (`s-maxage=604800`), avec `stale-while-revalidate=86400`. Le froid tombe à une fois par semaine et par edge. Ce choix n'est justifié que si les sitemaps changent peu d'un jour à l'autre (à vérifier avec le relevé des générations).
- C. 24 h, plus pré-chauffage après chaque déploiement : 15 URL à appeler une fois (index, parlementaires 1, maires 1, autres 1 à 10, scrutins, static). Coût : 15 requêtes par déploiement. Le froid est payé par le pré-chauffage, pas par un robot.

Durées de cache des fiches (code actuel : `s-maxage=3600`) :

- A. Statu quo, 1 h. Un robot qui lit une adresse une seule fois ne bénéficie pas du cache : 83 sur 83 en `MISS` au premier appel.
- B. 24 h (`s-maxage=86400`). Gain seulement sur les appels répétés dans la journée. Le gain réel ne sera chiffrable qu'après la seconde série (question 1).
- Pré-chauffage des fiches : non proposé. Les sitemaps déclarent environ 527 900 URL (3 550 parlementaires, 45 775 maires, 478 550 autres, d'après le commentaire de `lib/sitemap-elus.ts`).

Requêtes SQL à regrouper ou différer (chiffrage du point 3bis) :

- Fiche de maire : 26 requêtes par rendu ; fiche de député : 21. Les deux requêtes les plus lentes (`parliamentary_activity` puis `municipal_candidates`) font 407 à 417 ms sur 1,0 à 1,1 s de SQL local.
- Option 1 : sortir `parliamentary_activity` du rendu à froid (chargement différé, ou cache de 1 h distinct). Gain au plus de 262 à 272 ms par fiche.
- Option 2 : regrouper `municipal_candidates` avec la requête de `officials` ou de `mandates` quand elles portent sur le même `official_id`. Gain à évaluer après comptage de ces jointures.
- Ne pas chiffrer davantage avant la mesure de production sur le second appel et le relevé de M31T1.

## 7. Notes sur le code (non corrigées ici)

- En-tête de `packages/site/src/pages/sitemap-index.xml.ts` (ligne 6) : il dit « cache 5 min » pour la requête de bornes (`lib/sitemap-elus.ts`), et « Cache CDN 24 h » en fin de même commentaire. Le code de la réponse vaut 24 h (`s-maxage=86400`). Le libellé « cache 5 min » est à clarifier dans un ticket séparé ; non corrigé ici.
