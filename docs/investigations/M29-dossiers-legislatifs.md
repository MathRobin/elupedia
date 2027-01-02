# M29 : investigation des dossiers législatifs (AN et Sénat)

Ticket #595. Investigation seule : aucun code d'ingestion, aucun changement de schéma, aucune écriture en base. Mesures du 30/12/2026.

## Statut de la mesure

L'archive AN `Dossiers_Legislatifs.json.zip` (XVIIe législature) n'a pas pu être lue : les quatre URL testées (17e, 14e, 15e, 16e, et la page `data.assemblee-nationale.fr/travaux-parlementaires/dossiers-legislatifs`) répondent HTTP 200 avec une page « Site en cours de maintenance » de 562 octets, à chaque tentative (5 essais sur environ 3 minutes). Les points 1 à 5 ne sont donc mesurés que sur la base de dev (ce que l'ingestion actuelle a déjà écrit) et sur le code existant. Ce qui relève de l'archive elle-même est marqué **supposé**. Le point 6 (Sénat) est mesuré.

Légende : **[M]** mesuré, **[B]** mesuré sur la base de dev (lecture seule, agrégats), **[C]** lu dans le code ou la doc du dépôt, **[S]** supposé, non vérifié.

## 1. Volumétrie

- [M] Archive AN : non mesurée (maintenance, voir ci-dessus). Taille et durée de parsing : inconnues.
- [C] `sources/an-dossiers.ts` télécharge l'archive entière et l'extrait dans un dossier temporaire, même pour quelques dossiers demandés (commentaire d'en-tête : « plusieurs dizaines de Mo », non mesuré ici).
- [B] Ce que l'ingestion a déjà rattaché aux scrutins : 135 dossiers distincts (`ballots.dossier_ref`), 4 680 scrutins avec dossier. 4 656 sont de forme `DLR5L17N…` (XVIIe), 24 autres de même forme (législature antérieure, non décomposé). Toutes les références suivent la forme `^DLR5L[0-9]+N[0-9]+$`.
- [B] Répartition des scrutins par dossier : 1 scrutin pour 41 dossiers ; 2 à 5 pour 24 ; 6 à 20 pour 33 ; plus de 20 pour 37.
- [S] Nombre total de dossiers et de PPL / propositions de résolution dans l'archive 17e : non connu. Les PPL et PR ne se distinguent pas par un fichier séparé ici, il faut lire le type du dossier dans le JSON (non mesuré).

## 2. Auteurs et cosignataires

- [C] Chemin lu aujourd'hui : `dossierParlementaire.initiateur.acteurs.acteur[].acteurRef` (identifiant `PAxxxx`). `acteur` est un objet ou un tableau selon le nombre d'auteurs (convention XML→JSON de l'AN, déjà gérée dans `an-dossiers.ts`).
- [B] Entrées auteurs déjà écrites dans `ballots.proposers` (JSON : `officialId`, `name`, `group`) : 8 123 entrées pour 4 680 scrutins avec dossier. Nombre d'auteurs par scrutin : 1 pour 2 753 ; 2 pour 740 ; 3 pour 1 040 ; 4 pour 128 ; 9 pour 2 ; 30 pour 8 ; 0 pour 1 ; 8 scrutins non résolus (`proposers` nul).
- [B] 160 élus distincts apparaissent comme auteurs. Aucune entrée sans `officialId`.
- [B] 6 741 entrées sur 8 123 (83 %) n'ont pas de groupe renseigné. 50 dossiers ont au moins un auteur sans groupe. Cause non vérifiée : rattachement au mandat en cours ou absence de mandat de député actif.
- [S] Cosignataires : absents de `initiateur`, supposés présents dans le document déposé (texte, champ de cosignature). Non lu. Une ligne de l'archive par cosignataire ou une liste ? Inconnu.
- [S] Distinction auteur principal / cosignataire : non déterminable sans lecture de l'archive.

## 3. Rapporteurs

- [M] Non mesuré sur l'archive.
- [C] Le dépôt ne lit aucun rapporteur de dossier. `committees.role` (dont « Rapporteur ») concerne une fonction dans un organe, pas un texte (ticket).
- [S] Les désignations de rapporteur seraient dans les actes législatifs du dossier (nomination de rapporteur en commission, rapporteur pour avis), avec un `acteurRef` et un `organeRef` `POxxxx` à recouper avec `committees.an_uid`. Qualités, dates et nombre : inconnus.

## 4. Statut et suite d'un texte

- [M] Non mesuré (archive).
- [S] Étapes (dépôt, renvoi en commission, adoption, promulgation) supposées dans la liste d'actes du dossier, avec dates. Lien vers la page AN et le PDF supposé dans les données du texte. À vérifier.

## 5. Législatures passées (XIVe à XVIe)

- [M] Les URL `repository/14`, `repository/15`, `repository/16` suivent le même motif que la 17e. Elles répondent HTTP 200 mais servent la même page de maintenance : format et contenu non mesurés.
- [C] Pour les scrutins historiques, `skills/assemblee-senat` indique que la 14e est un fichier agrégé unique et que les clés du décompte varient selon les législatures. Ce n'est pas une mesure faite ici.
- Limite : l'historique des auteurs 14 à 16 n'est pas accessible tant que l'archive ne répond pas.

## 6. Sénat : équivalent sur data.senat.fr

- [M] Source : base DOSLEG, page `data.senat.fr/dosleg/`, exports `data.senat.fr/data/dosleg/`. Tailles (HEAD, `Content-Length`) :
  - `dosleg.zip` : 16,5 Mo (complet, présenté comme dump PostgreSQL 8.4 en zip)
  - `dossiers-legislatifs.csv` : 3,7 Mo
  - `ppl.csv` : 3,9 Mo (propositions de loi déposées au Sénat)
  - `rapports.csv` : 5,2 Mo
  - `promulguees.csv` : 1,3 Mo
  - `orgdos2sen.csv` : 4,8 Ko (correspondance organes DOSLEG ↔ organes sénateurs)
- [M] Lecture des en-têtes (2,5 Ko par fichier, plage HTTP) : séparateur `;`, champs entre guillemets, encodage Windows-1252 (accents corrompus si lu en UTF-8). Colonnes de `dossiers-legislatifs.csv` : titre, type de dossier, date initiale, URL du dossier, état, décision du CC, dates, numéro de loi, thèmes. Pas de colonne rapporteur.
- [M] `ppl.csv` : colonne « Auteurs » en texte libre (noms séparés par des virgules), sans identifiant ni date de naissance. Un rattachement à un élu ne peut donc pas se faire sur ces données seules (règle : nom normalisé ET date de naissance).
- [C] Licence : `data.senat.fr/licence/` reprend la licence ouverte data.gouv, attribution au Sénat obligatoire. Déjà décrite dans `docs/DATA-LICENSES.md`.
- [C] `skills/assemblee-senat/SKILL.md` affirme que « le Sénat ne publie ni dossier législatif ni demandeur du scrutin » : vrai pour les JSON de scrutin, faux pour la base DOSLEG. À corriger dans la skill si le sujet est repris (proposition, non appliquée ici).
- [S] Nombre de lignes par CSV : non mesuré (il faut télécharger les fichiers complets).

## Proposition de schéma (non implémentée)

Colonnes en anglais, snake_case, clés `id` UUID, `created_at` et `updated_at`.

- `legislative_dossiers` : `id`, `source` (`an` ou `senat`), `source_ref` (`dossierRef` AN ou identifiant DOSLEG), `title`, `text_type`, `status`, `legislature` (int, nullable), `url_page`, `url_pdf`, `created_at`, `updated_at`. Clé unique `(source, source_ref)`.
- `dossier_participants` : `id`, `dossier_id` (FK), `role` (`author`, `cosigner`, `rapporteur`), `official_id` (FK nullable, rattachement par nom normalisé ET date de naissance), `source_actor_ref` (`PAxxxx` ou nom brut), `organ_id` (FK `committees` nullable), `organ_source_ref` (`POxxxx`), `is_primary` (bool), `designated_at` (date nullable), `group_label`, `created_at`, `updated_at`. Clé unique `(dossier_id, role, source_actor_ref)`.
- `ballots.dossier_ref` et `ballots.proposers` restent tels quels dans un premier temps ; migration vers `legislative_dossiers` à décider.

Aucune migration n'est proposée ici : elle relève d'un ticket d'implémentation validé par Mathieu.

## Découpage proposé pour la suite de M29 (non créé)

Tickets d'environ 20 à 30 min chacun, à valider avant création :

1. Relever la mesure AN (taille, nombre de dossiers par type, formes de `initiateur`, cosignataires, actes de rapporteur) dès que l'archive répond. Ticket d'investigation, sans code.
2. Schéma `legislative_dossiers` et `dossier_participants` (Drizzle, migration à valider).
3. Parseur AN des dossiers (lecture de l'archive, `acteur` objet ou tableau, tests sur fixtures).
4. Upsert auteurs et cosignataires AN, rattachement par `an_id` et date de naissance.
5. Rapporteurs AN, rattachement à `committees.an_uid`.
6. Extraction DOSLEG Sénat (CSV Windows-1252, pas de rattachement sans date de naissance).
7. Affichage « textes déposés » sur la fiche d'un élu (agent `front`).
8. Historique XIVe à XVIe (après la mesure du point 1).
9. Mise à jour de `docs/DOMAINS.md`, `docs/INGEST.md`, et de la skill `assemblee-senat`.

## Décisions attendues de Mathieu

- D1 : Attendre que l'archive AN réponde pour mesurer (A), ou valider les tickets 2 et 6 dès maintenant sans attendre la mesure (B).
- D2 : Périmètre des tickets d'implémentation : 17e seule (A), ou 17e puis historique 14 à 16 (B).
- D3 : Cosignataires affichés sur la fiche (A), ou auteur principal seul (B). À trancher après la mesure du point 2.
- D4 : Source des rapporteurs : archive AN (A), ou aucun rapporteur tant que la source n'est pas confirmée (B).
- D5 : Auteurs Sénat (texte libre, sans date de naissance) : non rattachés (A), ou réconciliation manuelle comme pour les nouveaux sénateurs (B).
