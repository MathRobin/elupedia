# M31T5 : temps de réponse hors cache des fiches élus et des sitemaps

Investigation du ticket #639. Mesure en lecture seule sur la production publique, sans modification du site, sans purge de cache, sans redéploiement, sans appel à l'API Vercel qui modifie quoi que ce soit. Aucune liste nominative : les fiches sont désignées par leur famille et leur numéro. Les URL testées et les réponses brutes restent hors dépôt, dans le scratchpad de la session.

Mesures faites dans la nuit du 2026-12-30 au 2026-12-31 (en-têtes `date` des réponses : de 23:56:50 à 00:01:46 UTC). Lieu : une seule machine, une requête à la fois, au moins 2 s entre deux requêtes, `User-Agent: elupedia-mesure/1.0`. Edge Vercel observé sur l'index des sitemaps : `cdg1` (Paris), région de fonction `fra1`.

## 1. Méthode

- Sitemaps lus dans l'ordre : `sitemap-index.xml`, puis la première partie de chaque famille (`parlementaires`, `maires`, `autres`). Les URL des fiches sont tirées au hasard, graine fixe, dans ces trois fichiers.
- Une requête `curl` par fiche, avec `-w` pour `time_starttransfer` (TTFB) et `time_total`, et lecture des en-têtes `x-vercel-cache`, `age`, `cache-control` et `date`.
- Budget : 90 requêtes au total, dont 7 sur les sitemaps. Une requête a été perdue à cause d'un bug de mon script de relevé (corps de réponse supprimé), d'où le second passage sur les trois sitemaps parlementaires, maires et autres, enregistré comme tel.
- Une seule requête par URL : pas de paire « froid / suivant » pour les fiches (voir la limite 4.3).

## 2. Agrégats

Fiches (une requête par fiche, secondes) :

| Famille                                                  | n   | TTFB médiane | TTFB p95 | TTFB min–max | Temps total médiane | Cache `x-vercel-cache` |
| -------------------------------------------------------- | --- | ------------ | -------- | ------------ | ------------------- | ---------------------- |
| Parlementaire                                            | 28  | 0,598        | 0,978    | 0,463–1,014  | 0,700               | 28 MISS                |
| Maire                                                    | 28  | 0,695        | 1,065    | 0,514–1,103  | 0,783               | 28 MISS                |
| Conseiller municipal (sitemap `autres`, voir limite 4.4) | 27  | 0,533        | 0,832    | 0,449–0,910  | 0,559               | 27 MISS                |
| Ensemble                                                 | 83  | 0,601        | 0,917    | 0,449–1,103  | 0,689               | 83 MISS                |

Le p95 est calculé par rang (95e centile, méthode du plus proche rang) sur 27 à 28 valeurs : il est proche du maximum et ne vaut que comme ordre de grandeur.

Sitemaps (une requête à froid, puis une relecture quelques secondes plus tard) :

| Fichier                  | Froid : TTFB / total (s) | Taille  | Relecture : TTFB (s) | Relecture : cache |
| ------------------------ | ------------------------ | ------- | -------------------- | ----------------- |
| Index                    | 4,21 / 4,21              | 1 266 o | non relu             | MISS              |
| Parlementaires, partie 1 | 2,86 / 3,05              | 678 Ko  | 0,18                 | HIT (age 18 s)    |
| Maires, partie 1         | 4,32 / 4,71              | 8,7 Mo  | 0,27                 | HIT (age 19 s)    |
| Autres, partie 1         | 1,00 / 1,56              | 9,5 Mo  | 0,26                 | HIT (age 18 s)    |

Les sitemaps « froid » sont les premières requêtes de la nuit, et leur relecture est servie par le cache de l'edge.

## 3. Constats

1. Les fiches sont servies par la fonction à chaque requête : 83 sur 83 en `MISS`, `age` 0. Sur un échantillon d'une lecture par URL, le temps à froid tient autour de 0,6 s (médiane) et reste sous 1,1 s. Aucune fiche ne dépasse 1,2 s de TTFB.
2. Sur 90 requêtes, aucune réponse 5xx ni délai dépassé : toutes en 200.
3. Les sitemaps sont nettement plus lents à froid que les fiches : 1,0 à 4,3 s de TTFB, contre 0,4 à 1,1 s pour une fiche. Le cache de l'edge ramène la relecture à 0,2–0,3 s : il fonctionne sur les sitemaps.
4. L'en-tête `cache-control` reçu vaut `public` seul, sur les fiches comme sur les sitemaps, alors que le code annonce `s-maxage` (86 400 s pour l'index). Le `s-maxage` n'apparaît donc pas dans la réponse vue depuis l'extérieur. Le HIT observé sur les sitemaps montre que l'edge applique une durée de cache, mais la durée des fiches (1 h annoncée dans le ticket) n'est pas vérifiée : il faut une seconde requête sur une fiche pour le voir.
5. En-tête `x-vercel-id` de l'index : `cdg1::fra1`, soit une fonction en `fra1`. `docs/KNOWN-ISSUES.md` (section Trafic des robots) note une fonction en `iad1` lue le 2026-12-29. Un seul en-tête, une seule date : à vérifier avant de conclure sur la région.

## 4. Limites

1. Mesure ponctuelle, depuis une seule machine, une fois, de nuit. Ce n'est pas une mesure de charge et elle ne dit rien du comportement sous trafic de robots.
2. Le ticket demandait 30 fiches par famille (90). Les 7 requêtes de sitemaps ont réduit le plan à 28, 28 et 27 fiches.
3. Pas de mesure « premier appel à froid contre appels suivants » sur les fiches : une requête par URL. Le cache des fiches n'est donc pas mesuré au second appel.
4. La famille `autres` regroupe adjoints, conseillers et autres mandats. Elle est étiquetée « conseiller municipal » par commodité. Le mandat principal de chaque fiche n'a pas été vérifié. Seule la partie 1 de ce sitemap (sur dix) est échantillonnée.
5. Compte SQL d'une fiche de maire et d'une fiche de député sur la branche Neon de dev, et liste des cinq requêtes les plus lentes : non fait. Cela exige de lancer le site en local, ce qui était exclu cette nuit (la machine est chargée). Reste à faire.
6. Cause des cinq erreurs 5xx du relevé du 2026-12-29 : non établie. La liste d'URL attendue (M31T1) n'est pas dans le dépôt ; aucune 5xx n'a été reproduite sur 90 requêtes ; les journaux d'exécution Vercel n'ont pas été consultés.
7. Les temps mesurés dépendent de la charge de la production à ce moment-là et du chemin réseau depuis la machine de mesure. Les chiffres ne se comparent qu'entre eux dans cette nuit.

## 5. Questions ouvertes pour Mathieu

1. Autoriser une seconde série de requêtes sur quelques fiches (par exemple une à une minute d'écart, puis une à une heure), pour confirmer la durée du cache des fiches et le cache à la deuxième visite ? Combien de requêtes ?
2. Autoriser la lecture des journaux d'exécution Vercel (lecture seule) pour les cinq 5xx, ou fournir la liste d'URL de M31T1 ?
3. Faire le comptage SQL sur dev dans un créneau où le site local peut tourner ?

## 6. Recommandations (non tranchées)

- Pour M31T6, la durée de cache des sitemaps est le levier mesuré le plus net : un cache à froid de 1,0 à 4,3 s, un cache relu à 0,2–0,3 s. Une durée plus longue ne change que les premières requêtes de chaque heure ou de chaque jour.
- Pour les fiches, à froid, 0,6 s de médiane : un allongement du cache (de 1 h à 24 h, par exemple) n'aidera que les visites répétées. Un robot qui lit une adresse une seule fois ne bénéficiera pas du cache, quel que soit sa durée. Le coût utile se joue donc sur le temps de rendu à froid, pas sur la durée du cache seul.
- Les requêtes SQL à regrouper restent à compter (point 5 des questions). Ne pas chiffrer le gain avant ce comptage.
