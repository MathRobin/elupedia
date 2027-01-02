# Licences des données

Inventaire des sources de données utilisées par Elupedia et de leurs conditions de réutilisation.

## Sources actives

### data.assemblee-nationale.fr

- **Éditeur** : Assemblée nationale
- **Licence** : Licence Ouverte / Open Licence 2.0 (Etalab)
- **Obligations** :
  - Attribution obligatoire : mentionner la source (Assemblée nationale)
  - Pas de restriction sur l'usage commercial
- **URL** : https://data.assemblee-nationale.fr
- **Jeux de données utilisés** :
  - **AMO30** — Tous les acteurs (députés historiques) : ZIP/JSON
  - **AMO10** — Députés actifs, mandats actifs, organes : ZIP/JSON (adresses et contacts)
  - **Scrutins** — votes nominatifs et décomptes par groupe, une archive par législature : 14e (`Scrutins_XIV.json.zip`), 15e (`Scrutins_XV.json.zip`), 16e et 17e (`Scrutins.json.zip`) : ZIP/JSON
  - **Questions écrites** : ZIP/JSON (~17 800 fichiers)
  - **Questions au gouvernement** : ZIP/JSON (~1 800 fichiers)
  - **Collaborateurs parlementaires** : CSV

### HATVP

- **Éditeur** : Haute Autorité pour la Transparence de la Vie Publique
- **Licence** : Licence Ouverte / Open Licence 2.0 (Etalab)
- **Obligations** :
  - Attribution obligatoire : mentionner la HATVP comme source
  - Pas de restriction sur l'usage commercial
- **URL** : https://www.hatvp.fr/open-data/
- **Jeux de données utilisés** :
  - **declarations.xml** — Déclarations d'intérêts des élus soumis à obligation : XML streaming

### data.senat.fr

- **Éditeur** : Sénat
- **Licence** : Licence Ouverte / Open Licence 2.0 (Etalab)
- **Obligations** :
  - Attribution obligatoire : mentionner le Sénat comme source
  - Pas de restriction sur l'usage commercial
- **URL** : https://data.senat.fr
- **Jeux de données utilisés** :
  - **Sénateurs en exercice** : API JSON (identité, mandats)
  - **Votes et scrutins** : lus sur senat.fr, pas sur data.senat.fr (voir « Sénat : pages HTML » ci-dessous)
  - **Groupes politiques** : API JSON (composition, appartenances)
  - **Commissions** : API JSON (`ODSEN_COMS`, `ODSEN_OFFDEL`)
  - **Questions** : ZIP (`questions.zip`, `sources/senat-activite.ts`)
  - **Collaborateurs** : non lus sur data.senat.fr ; voir « Collaborateurs des sénateurs (Regards Citoyens) » ci-dessous
  - **Adresses/contacts** : API JSON (coordonnées)
  - **Historique électoral** : fichier XLSX du ministère de l'Intérieur publié sur data.gouv.fr (résultats des sénatoriales par département), lu par `sources/senat-elections.ts` (voir la section data.gouv.fr ci-dessus)

### Places des sénateurs dans l'hémicycle (senat.fr, #511)

- **Éditeur** : Sénat
- **Fichier** : https://www.senat.fr/api-senat/senateurs.json (champ `siege`)
- **Licence** : Licence Ouverte / Open Licence (Etalab), validée par Mathieu le 2026-12-18. Le jeu data.gouv « Les Sénateurs » (producteur Sénat) porte cette licence ; l'endpoint `senat.fr/api-senat/senateurs.json` ne porte pas de mention lisible (relevé du 2026-12-18, data.senat.fr non joignable à ce moment).
- **Base légale RGPD** : mission d'intérêt public (art. 6.1.e), place liée au mandat, validée par Mathieu le 2026-12-18. Pas d'avis juridique externe.
- **Statut** : actif. Étape `ingest-senat` hebdomadaire (mardi, DAG Dagu, commande `ingest:senat:seats`). Limite : `senate_seats` donne la place actuelle ; l'affichage des scrutins ne la lit plus depuis #797 (il lit `votes.seat_number`, voir docs/DOMAINS.md). Elle reste alimentée pour l'usage de `merge-duplicate-officials` (voir docs/KNOWN-ISSUES.md).
- **Disposition des sièges** (`packages/shared/src/senate-layout.ts`) : table reprise de https://github.com/Kurea/visu_senat (licence MIT, `index.html`), non officielle (aucune disposition officielle trouvée). « Copyright (c) 2025 Kurea » et la référence à la licence MIT figurent dans l'en-tête du fichier.

### Photos des élus (Assemblée nationale et Sénat)

- **Éditeurs** : Assemblée nationale (photos des députés), Sénat (photos des sénateurs)
- **Nature** : photos officielles, hors open data. Elles ne sont pas couvertes par les licences ouvertes des jeux de données : les pages de licence de `data.assemblee-nationale.fr` (https://data.assemblee-nationale.fr/licence-ouverte-open-licence) et de `data.senat.fr` (https://data.senat.fr/licence/) ne mentionnent pas les photos (voir la licence de chaque source ci-dessus).
- **Licence** : non trouvée à la date de consultation. Aucune licence nommée ni aucune condition de réutilisation propre aux photos n'est trouvée sur les pages consultées.
- **Conditions trouvées** :
  - Assemblée nationale : la page des mentions légales (https://www.assemblee-nationale.fr/dyn/info-site) indique que les graphismes, photographies et ressources multimédias ne peuvent être reproduits sans accord préalable. Cette règle générale ne distingue pas les portraits de députés, et aucune exception n'est écrite pour eux : c'est la seule condition trouvée, à faire confirmer. La page « Photos libres de droit » (https://www.assemblee-nationale.fr/presse/photos.asp) concerne des bâtiments et des salles, pas des élus : elle prévoit une réutilisation libre, sauf adaptation, recadrage ou retouche soumis à accord écrit préalable. Cette dernière règle n'est pas confirmée pour les portraits de députés.
  - Sénat : la page « Crédits photographiques » (https://www.senat.fr/credits-photographiques.html) indique que les photos proviennent des photographes du Sénat ou de banques d'images (Adobe Stock, Shutterstock) et que les autres contenus sont couverts par le droit d'auteur. Pour les questions de droits, elle renvoie à cellule-internet@senat.fr. La page des mentions légales (https://www.senat.fr/mentions-legales.html) indique que les travaux parlementaires ne sont couverts par aucun droit d'auteur : elle ne précise pas si cela vaut pour les photos.
- **Obligations** :
  - Attribution : non trouvée à la date de consultation pour les photos des deux sources (aucune obligation de crédit photo n'est mentionnée).
  - Usage commercial : non trouvé à la date de consultation.
  - AN (photothèque) : les photos ne doivent pas être modifiées ni recadrées sans accord écrit préalable. Condition relevée sur la photothèque libre, non confirmée pour les portraits de députés.
  - Les photos d'agences (Adobe Stock, Shutterstock) ont leur propre licence, qui peut restreindre la copie. L'origine ne peut pas être identifiée photo par photo.
- **Origine technique** (code, `packages/ingest`) :
  - AN : `https://www.assemblee-nationale.fr/dyn/static/tribun/{législature}/photos/[carre/]{id}.jpg`, `{id}` sans le préfixe `PA`, dossier `carre/` pour les 16e et 17e législatures seulement (`src/sources/assemblee-nationale.ts`, `photoUrl()`).
  - Sénat : `https://www.senat.fr/senimg/{nom}_{prenom}{matricule}_carre.jpg` en minuscules ASCII avec underscores (normalisation dans `senatSlug()`). URL reconstruite par convention, non garantie d'exister (`src/sources/senat.ts`, `photoUrl()`).
- **Statut dans Élupedia** :
  - `officials.photo_url` : URL d'origine (AN ou Sénat).
  - `officials.s3_photo_url` : copie sur S3 (`elus/pp/<id>.jpg`, bucket `MAPS_S3_BUCKET`), écrite par `src/upsert/upload-photos.ts` (étape `photos`, `ingest:photos`). Ce script copie tout `photo_url` non nul, sans filtre par source : le périmètre réel est plus large que AN et Sénat (voir « À valider »).
  - Le site affiche `s3_photo_url` en priorité, sinon `photo_url`. La copie S3 est donc une reproduction hébergée par Élupedia. La carte OG des fiches (`packages/site/src/pages/api/og/official/[slug].png.ts`) affiche la photo recadrée en carré de 240 px (`objectFit: 'cover'`).
- **Consultations** (15/12/2026) :
  - https://www.assemblee-nationale.fr/dyn/info-site (mentions légales AN)
  - https://www.assemblee-nationale.fr/presse/photos.asp (photothèque libre AN)
  - https://www.assemblee-nationale.fr/ (pied de page AN)
  - https://data.assemblee-nationale.fr/licence-ouverte-open-licence (licence AN)
  - https://www.senat.fr/credits-photographiques.html (crédits photos Sénat)
  - https://www.senat.fr/mentions-legales.html (mentions légales Sénat)
  - https://data.senat.fr/licence/ (licence données Sénat)
  - Aucune de ces pages n'affiche de date de mise à jour.
- **Données personnelles** : une photo est une donnée personnelle (image d'une personne identifiable). La base légale, le droit d'opposition et la procédure de retrait ne sont pas traités ici. La copie S3 n'est jamais rafraîchie (`docs/KNOWN-ISSUES.md`).
- **À valider par Mathieu** :
  - accord écrit ou licence à demander à l'AN (dim@assemblee-nationale.fr, relevée sur la photothèque libre ; communication@assemblee-nationale.fr, relevée sur les mentions légales) et au Sénat (cellule-internet@senat.fr), au regard de la copie S3 et du recadrage des cartes OG ;
  - `upload-photos.ts` copie sur S3 les photos de maires issues de Commons (`mayor-photos.ts`) et celles du Parlement européen (`meps.ts`) ; la section Wikidata ci-dessus décrit ce que fait le code. La question « restreindre ou garder la copie » reste ouverte (décision de Mathieu).

### Google Actualités (presse)

- **Éditeur** : Google
- **Nature** : Flux RSS public (pas une API officielle, pas de clé)
- **Licence** : Aucune licence open data — les flux RSS sont publiquement accessibles mais les articles liés restent la propriété de leurs éditeurs respectifs
- **Obligations** :
  - Élupedia ne republie pas le contenu des articles, uniquement le titre et le lien vers la source originale
  - Chaque mention renvoie vers le site de l'éditeur de presse
- **URL** : https://news.google.com/rss/
- **Données collectées** :
  - Titre de l'article, nom de la source, URL de l'article, date de publication
- **Remarque** : Cette source n'est pas institutionnelle. Les résultats de recherche peuvent contenir des faux positifs (homonymes) et ne sont pas exhaustifs.

### Annuaires de groupes parlementaires (pages des groupes et fiches de députés)

- **Éditeur** : groupes politiques de l'Assemblée nationale (pages de composition publiées sur le site de l'Assemblée)
- **Nature** : Pages HTML publiques, sans API ni clé
- **Licence** : Aucune licence ouverte affichée. Ce ne sont pas les données open data de l'Assemblée sous Licence Ouverte 2.0 : elles sont traitées comme le contenu déjà collecté sur les sites personnels des élus
- **Obligations** :
  - Ne collecter que les URL de comptes sociaux publics liés à l'élu et son nom, jamais de contenu rédactionnel (publications, bios, photos)
  - Aucun accès aux plateformes elles-mêmes : seules les pages du groupe et les fiches des députés sont lues
  - Chaque lien créé garde sa page d'origine et sa date de crawl (`data_provenance`), visibles dans la fiche Sources
  - Les liens ne sont pas publiés automatiquement : ils passent en `pending` et doivent être validés dans l'admin
- **URLs** : pages de groupe `https://www2.assemblee-nationale.fr/17/les-groupes-politiques/…` et fiches `…/deputes/fiche/…`
- **Données collectées** :
  - Nom du député (tel qu'affiché), URL des comptes X, Facebook, Instagram, YouTube, TikTok, LinkedIn, Bluesky ou Mastodon
  - Comptes institutionnels (Assemblée nationale) et comptes sans handle exclus
- **Fréquence** : mensuelle (DAG Dagu `ingest-group-directories`)
- **Remarque** : Les groupes couverts et leurs exclusions sont listés dans `docs/INGEST.md`. Le rapprochement avec les élus est documenté dans `packages/ingest/src/group-directory-matching.ts`.

### Wikidata / Wikimedia Commons (photos maires)

- **Éditeur** : Fondation Wikimedia et contributeurs
- **Licence** : CC0 pour les données Wikidata. Pour les images Commons, la licence est propre à chaque fichier ; le code ne la conserve pas (voir « Attribution » ci-dessous).
- **Ce que fait le code** :
  - Lecture : requête SPARQL sur Wikidata (`packages/ingest/src/sources/wikidata-mayor-photos.ts`, `fetchWikidataMayorPhotos`). Sont lus le libellé, la date de naissance (P569), le code INSEE de la commune (P374) et l'URL de l'image (P18).
  - Pose de la photo : `packages/ingest/src/upsert/mayor-photos.ts` écrit dans `officials.photo_url` l'URL de l'image Commons suffixée de `?width=400`, uniquement sur les fiches sans photo (une photo existante n'est jamais écrasée).
  - Copie S3 : `packages/ingest/src/upsert/upload-photos.ts` copie toutes les `officials.photo_url`, sans distinguer leur origine (Commons compris), vers `elus/pp/<id>.jpg` du bucket `MAPS_S3_BUCKET`, et écrit `officials.s3_photo_url`. Le site sert `s3_photo_url`.
  - Hôtes autorisés : `fetchAllowedPhoto` (`PHOTO_HOSTS`, `packages/shared/src/photo-url.ts`) n'accepte que `www.assemblee-nationale.fr`, `www.senat.fr`, `www.europarl.europa.eu`, `commons.wikimedia.org` et `upload.wikimedia.org`. Cette liste et la copie S3 s'appliquent à toutes les photos (Assemblée, Sénat, Parlement européen, Commons), pas seulement à Commons.
- **Identifiant de fichier** : `officials.photo_url` garde l'URL Commons suffixée de `?width=400` ; le nom du fichier Commons est le dernier segment du chemin, avant ce paramètre de requête. La copie S3 n'en garde aucune trace : son nom est `<id>.jpg`.
- **Attribution (#727)** : le crédit est lu à l'ingestion par lots, dans l'API Commons (`packages/ingest/src/sources/commons-credits.ts`, `prop=imageinfo`, `extmetadata`), et stocké dans `officials.photo_credit_author` (auteur, texte brut), `photo_credit_license` (nom court), `photo_credit_license_url` (https seulement ; `http://creativecommons.org/` passe en https) et `photo_credit_source_url` (page du fichier, `https://commons.wikimedia.org/wiki/File:<nom>`). Le nom de l'auteur est une donnée personnelle d'un tiers (le photographe), publiée par lui sous une licence qui en impose la mention : c'est pourquoi il est affiché, et seulement tel que Commons le donne. Aucun nom n'est déduit ni inventé : une valeur « inconnu » ou une formule de Commons du type « No machine-readable author provided… assumed » n'est pas un nom et n'est pas affichée. Sans auteur lisible, la fiche affiche « Photo : Wikimedia Commons ». Le crédit s'affiche en bas de fiche (`packages/site/src/components/PhotoCredit.astro`), les mentions dans la page « Mentions légales ».
- **Remplacement de la photo** : quand une ingestion AN, Sénat ou Parlement européen, ou la saisie de photo dans l'admin (`updateOfficialField`), remplace `photo_url` par une autre valeur, les quatre `photo_credit_*` sont vidés dans la même écriture (`packages/shared/src/photo-credit-reset.ts`). Si `photo_url` ne change pas, le crédit ne bouge pas. La fusion de doublons (admin et `merge-duplicate-officials`) reprend le crédit avec la photo gardée (`mergedPhotoCredit`).
- **Rattrapage** : `ingest:photos:credits` relit le crédit des fiches déjà en base (`packages/ingest/src/run-photo-credits.ts`). Il ne touche ni `photo_url` ni la copie S3.
- **Photos AN, Sénat, Parlement européen** : aucun champ stocké. Le crédit est dérivé de l'hôte de `photo_url` (`photoCreditView`, `packages/shared/src/photo-credit.ts`) : « Photo : Assemblée nationale » (ou Sénat, Parlement européen), lien vers la fiche officielle de l'élu (même adresse que « Fiche de l'élu » sur la fiche) quand elle est connue, sinon vers `photo_url`. Une photo d'un autre hôte n'a aucun crédit.
- **Photos du Parlement européen** : celles de `packages/ingest/src/upsert/meps.ts` (`https://www.europarl.europa.eu/mepphoto/…`) ne viennent pas de Commons. Elles passent par la même copie S3 que les photos Commons.
- **Données collectées** :
  - Photos de maires français via requête SPARQL (propriétés P39, P18, P569, P374 et P1001 ou P768)
  - Libellé, date de naissance et code INSEE : servent au rattachement à la fiche (`mayor-photos.ts`) et ne sont pas écrits en base
- **Questions ouvertes (décisions de Mathieu, non tranchées ici)** :
  - restreindre ou garder la copie S3 des images Commons ; si la restriction est retenue, un ticket séparé la décrira ;
  - collecter ou non l'auteur et la licence de chaque fichier pour l'attribution ;
  - base légale de la copie des photos : ticket #482.
- **Endpoint SPARQL** : https://query.wikidata.org/sparql

### OpenStreetMap (cartes statiques)

- **Éditeur** : Fondation OpenStreetMap et contributeurs
- **Licence** : ODbL (Open Database License) pour les données, CC BY-SA 2.0 pour les tuiles cartographiques
- **Obligations** :
  - Attribution obligatoire : « © OpenStreetMap » affiché sur chaque carte générée
  - Partage à l'identique si redistribution de la base de données dérivée
- **URL** : https://www.openstreetmap.org
- **Utilisation** : tuiles cartographiques (`tile.openstreetmap.org`) pour générer des images PNG statiques de localisation des adresses d'élus au moment du build

### API Adresse (géocodage)

- **Éditeur** : Etalab / DINUM
- **Licence** : Licence Ouverte / Open Licence 2.0 (Etalab)
- **Obligations** :
  - Attribution obligatoire : mentionner la source
  - Pas de restriction sur l'usage commercial
- **URL** : https://api-adresse.data.gouv.fr
- **Utilisation** : géocodage des adresses de mairies et permanences en coordonnées GPS (latitude, longitude)

### CNCCFP (comptes de campagne)

- **Éditeur** : Commission nationale des comptes de campagne et des financements politiques
- **Licence** : Licence Ouverte / Open Licence 2.0 (Etalab)
- **Obligations** :
  - Attribution obligatoire : mentionner la CNCCFP comme source
  - Pas de restriction sur l'usage commercial
- **URL** : https://www.data.gouv.fr/organizations/commission-nationale-des-comptes-de-campagne-et-des-financements-politiques-cnccfp
- **Jeux de données utilisés** :
  - **Législatives 2024** : CSV (comptes de campagne, publication simplifiée au JO du 22/07/2025)
  - **Législatives 2022** : CSV (comptes de campagne, publication au JO du 05/09/2023)
  - **Sénatoriales 2023** : CSV (comptes de campagne, publication au JO du 23/07/2024)

### Conseil constitutionnel (parrainages présidentiels)

- **Éditeur** : Conseil constitutionnel
- **Licence** : Domaine Public (Public Domain)
- **Obligations** :
  - Aucune restriction, données du domaine public
- **URL** : https://www.data.gouv.fr
- **Jeux de données utilisés** :
  - **Parrainages 2022** : CSV (13 427 parrainages, publication finale 7 mars 2022)
  - **Parrainages 2017** : CSV (14 296 parrainages, publication finale 18 mars 2017)
  - **Parrainages 2027** : pas encore publié (vérifié le 31/12/2026 : aucun jeu 2027 sur data.gouv.fr sous l'organisation Conseil constitutionnel ; page d'accueil de conseil-constitutionnel.fr sans mention des parrainages). Licence non annoncée ; à vérifier à la première publication, à la place de la licence 2022 ci-dessus
  - Licence 2022 affichée sur data.gouv.fr : « Other (Public Domain) », jeu https://www.data.gouv.fr/datasets/parrainages-des-candidats-a-lelection-presidentielle-francaise-de-2022

### INSEE (populations communales)

- **Éditeur** : Institut national de la statistique et des études économiques
- **Licence** : Licence Ouverte / Open Licence 2.0 (Etalab)
- **Obligations** :
  - Attribution obligatoire : mentionner l'INSEE comme source
  - Pas de restriction sur l'usage commercial
- **URL** : https://www.insee.fr/fr/statistiques/8680726
- **Données collectées** :
  - Populations municipales par commune (fichier `donnees_communes.csv`), utilisé pour identifier les communes >20 000 habitants soumises à obligation de déclaration HATVP

### Insee, Code officiel géographique (référentiel des communes, #642)

- **Données** : liste des communes, communes déléguées, communes associées, arrondissements municipaux, départements, régions et collectivités d'outre-mer, millésime 2026 (libellés et codes uniquement, pas de population).
- **Licence** : Licence Ouverte 2.0 (Etalab), relevée le 2027-01-01 sur la page « Mentions légales et crédits » de l'Insee (https://www.insee.fr/fr/information/2008466, section « Propriété intellectuelle et liens », mise à jour du 13/04/2026) : les données et fichiers téléchargeables du site sont sous licence ouverte, sauf mention contraire.
- **Vérifications faites le 2027-01-01** :
  - page du COG 2026 (https://www.insee.fr/fr/information/8740222, mise à jour du 24/02/2026) : aucune mention contraire ;
  - page « Diffusion du Code officiel géographique » (https://www.insee.fr/fr/information/5230987, dernière mise à jour du 04/03/2025) : aucune condition de réutilisation ; elle renvoie vers les fichiers et l'API Métadonnées, sans restriction ;
  - mention à reprendre : « Source : Insee », avec la date de mise à jour du millésime.
- **Fichiers lus** (téléchargés de l'article 8740222, non conservés dans le dépôt) : `v_commune_2026.csv` (3 565 935 octets, SHA-256 `7be1153de3a63df48fa0ca77f8490c8a0c5c9c4eb12f5cec1ca7f70b0237b1d3`), `v_commune_comer_2026.csv` (8 012 octets, SHA-256 `9ca82ec1104c9a2307ad368ab40e47afa801137845901ca844bb700dc8d7c9d8`), `v_departement_2026.csv` (6 076 octets, SHA-256 `513900ca23edc682ef9b912d7bfc317129eac3a7d71ff19bc22b40ea4838e6eb`), `v_region_2026.csv` (1 245 octets, SHA-256 `d903566d9c0d263389d279baea6761917b7460749a07bec8ba37dd8f2ff7d98a`). Encodage UTF-8 selon l'Insee.
- **Fréquence** : annuelle (« chaque année au cours du premier trimestre »), commande lancée à la main.
- **Données personnelles** : aucune (codes et libellés de collectivités). Pas de base légale RGPD à établir.
- **Table** : `communes` (provenance par ligne : `source`, `source_url`, `licence`, `fetched_at`, `millesime`).

### RNE, Répertoire national des élus (data.gouv.fr, #566, #561, #562, #584)

- **Éditeur** : Ministère de l'Intérieur (DGCL, via data.gouv.fr)
- **Licence** : Licence Ouverte / Open Licence 2.0 (Etalab), telle qu'affichée sur la page du jeu de données (relevée le 21/12/2026)
- **Base légale RGPD** : mission d'intérêt public (article 6.1.e), mandat électif public. Validée par Mathieu le 21/12/2026, sans avis juridique externe
- **Obligations** :
  - Attribution obligatoire : mentionner la source (Répertoire national des élus, data.gouv.fr)
  - Pas de restriction sur l'usage commercial
- **URL** : https://www.data.gouv.fr (jeu « Répertoire national des élus »)
- **Volumétrie** : environ 510 000 conseillers municipaux (fichier d'environ 62 Mo, tous conseillers ; 509 480 mandats `conseiller_municipal` après second passage, run prod des 20 et 21/12/2026) et 116 822 mandats d'adjoint au maire (run prod des 20 et 21/12/2026 ; même fichier, lignes d'adjoint selon le libellé de fonction)
- **Fréquence** : fichiers actualisés trimestriellement par la source ; ingestion trimestrielle (`dagu-dags/ingest-conseillers-municipaux.yaml`, 15 janvier, avril, juillet, octobre)
- **Usage sur le site** : publication des fiches conseillers municipaux et adjoints au maire (#562 ; garde d'exposition #573 retirée par #562 (PR #584), publication du 21/12/2026), mandats `conseiller_municipal` et `adjoint_maire` (rang lu dans le libellé, `mandates.rank`). Les adjoints relèvent de la même source RNE et de la même licence que les conseillers.
- **Minimisation (décision de Mathieu, #563)** : la fiche n'affiche que l'année de naissance (« Né en 1968 »). La date complète de naissance n'est jamais publiée. L'année de décès n'apparaît que dans le JSON-LD.
- **Statut** : active (conseillers municipaux depuis #566, publication depuis le 21/12/2026, #584)

### data.gouv.fr (résultats électoraux)

- **Éditeur** : Ministère de l'Intérieur (via data.gouv.fr)
- **Licence** : Licence Ouverte / Open Licence 2.0 (Etalab)
- **Obligations** :
  - Attribution obligatoire : mentionner la source
  - Pas de restriction sur l'usage commercial
- **URL** : https://www.data.gouv.fr
- **Jeux de données utilisés** :
  - **Données des élections agrégées** (jeu data.gouv.fr `donnees-des-elections-agregees`, identifiant `6481e741d4cf002ec0efec9d`) : législatives 2002 à 2024 et municipales 2008 à 2026, par bureau de vote. Producteur : data.gouv.fr, à partir des résultats publiés par le ministère de l'Intérieur et des Outre-mer. Licence affichée par data.gouv.fr : Licence Ouverte 2.0 (lue dans l'API data.gouv.fr le 31/12/2026, champ `lov2`). Les deux fichiers CSV (séparateur `;`) sont lus par `sources/elections-agregees.ts` via leurs ressources data.gouv.fr (`https://www.data.gouv.fr/api/1/datasets/r/<id>`) :
    - `general_results.csv`, ressource `b8703c69-a18f-46ab-9e7f-3a8368dcb891` ;
    - `candidats_results.csv`, ressource `52a11762-45b4-414f-b6a2-eaa290217dc6`.
    - Schéma de référence : `schema-general-results.json` et `schema-candidats-results.json` (versions du 04/02/2026). La structure a changé en janvier 2026 : le code lit les colonnes par position et vérifie l'en-tête à chaque lecture (échec du run si un écart).
    - Vérification du 31/12/2026 : les deux ressources redirigent (302) vers le miroir S3 OVH décrit ci-dessous ; mêmes tailles, mêmes en-têtes. Empreintes SHA-256 du fichier téléchargé le 31/12/2026 : `general_results.csv` `6284e098fd74bca2cda864a1ac36fd9fe625c6de907bc8aa7e5a2a12b7d393e9`, `candidats_results.csv` `7a1a7f404e07b61ad78ba1222911c6bfebce50d6eb827ccc9bca9ec7a18aed8d`. Aucune comparaison séparée n'est possible au-delà : le miroir et la ressource désignent le même fichier.
  - **Sénatoriales 2023** : CSV des résultats par département, tour et candidat/liste
- **Statut** : active. Législatives : étape `elections` de `ingest:an` (`run-an.ts`). Municipales : étape `maires-elections` de `ingest:maires` (`run-maires.ts`). Sénatoriales : fichier XLSX lu par `sources/senat-elections.ts`.

#### Données des élections agrégées (législatives et municipales, #541 / #708)

- **Source** : data.gouv.fr, jeu « Données des élections agrégées » (voir ci-dessus). Client : `sources/elections-agregees.ts`, utilisé par `sources/legislative-elections.ts` et `sources/municipal-elections.ts`.
- **Licence** : Licence Ouverte 2.0 (Etalab), selon le champ `lov2` de l'API data.gouv.fr (31/12/2026).
- **Base légale RGPD** : **à trancher par Mathieu**, non décidée. Piste à valider : article 6.1.e (mission d'intérêt public, diffusion des résultats électoraux). Les données sont des résultats agrégés par bureau de vote et les noms de candidats publiés par le ministère.
- **Volumétrie** (mesurée le 31/12/2026) : `general_results.csv` 405 739 150 octets, 3 162 441 lignes, dont 777 694 législatives et 304 373 municipales ; `candidats_results.csv` 2 383 692 807 octets, 27 524 744 lignes, dont 5 377 520 législatives et 1 711 732 municipales. Les autres scrutins sont ignorés à la lecture. Les deux fichiers sont lus en flux, sans écriture sur disque.
- **Fréquence** : jeu publié ponctuellement par data.gouv.fr, dernière mise à jour le 07/07/2026 (`last_update` de l'API). Côté ingestion, les étapes `elections` (`ingest:an`, DAG `ingest-an`, lundi 01 h 30) et `maires-elections` (`ingest:maires`, DAG `ingest-maires`, tous les 5 jours à 22 h) relisent les deux fichiers à chaque passage.

#### Miroir S3 OVH `data-pipeline-open` (élections, #708)

- **Source** : `https://data-pipeline-open.s3.sbg.io.cloud.ovh.net/elections/general_results.csv` et `candidats_results.csv`. Ce stockage est la cible des ressources data.gouv.fr ci-dessus. Il n'était pas documenté avant #541 : le code le lisait directement, sans origine citée.
- **Licence** : celle du jeu data.gouv.fr (Licence Ouverte 2.0). Le miroir n'affiche aucune licence propre.
- **Base légale RGPD** : même point que ci-dessus, **à trancher par Mathieu**.
- **Volumétrie** et **fréquence** : identiques à celles du jeu data.gouv.fr.
- **Usage** : plus lu par le code après la PR de #541 (lecture par les ressources data.gouv.fr).

### Grande Chancellerie de la Légion d'honneur (décorations)

- **Éditeur** : Grande Chancellerie de la Légion d'honneur
- **Licence** : Données publiques accessibles via l'interface Arkotheque (pas de licence open data formelle)
- **Obligations** :
  - Attribution obligatoire : mentionner la Grande Chancellerie comme source
  - Les données sont issues de la base LUD (Liste Unique des Décorés), consultable publiquement
- **URL** : https://archives.legiondhonneur.fr
- **Données collectées** :
  - Décorations officielles (Légion d'honneur, Ordre national du Mérite, Médaille militaire) : ordre, grade, date du décret, date JO, ministère proposant, qualité du décoré

### MaDada.fr (transparence communale)

- **Éditeur** : Association MaDada (plateforme citoyenne basée sur Alaveteli)
- **Licence** : Données publiques — les demandes CADA sont des documents publics par nature
- **Obligations** :
  - Attribution obligatoire : mentionner MaDada.fr comme source
  - Les demandes et réponses publiées sur la plateforme sont publiques
- **URL** : https://madada.fr
- **Données collectées** :
  - Statistiques agrégées par mairie (nombre de demandes, abouties, en retard, non détenues) via l'API JSON (`/body/<slug>.json`)
  - Demandes individuelles (titre, statut, date de création) via les pages HTML paginées et l'API JSON par demande (`/request/<slug>.json`)

### Google Fact Check Tools API (vérification des faits)

- **Éditeur** : Google
- **Licence** : Google APIs Terms of Service — utilisation gratuite avec clé API, quota 10 000 requêtes/jour
- **Obligations** :
  - Les données indexées (ClaimReview) proviennent de vérificateurs tiers (AFP, Le Monde, etc.) — Elupedia renvoie vers l'article de vérification original
  - Pas de redistribution du contenu des articles, uniquement les métadonnées (affirmation, note, lien)
- **URL** : https://developers.google.com/fact-check/tools/api
- **Données collectées** :
  - Affirmation vérifiée, URL de la vérification, nom du vérificateur, note/verdict, date de publication

### Bursae (fiche budgétaire communale)

- **Éditeur** : Bursae
- **Licence** : intégration par oEmbed — aucune donnée n'est stockée en base (cache mémoire du site seulement, 24 h)
- **Obligations** :
  - Le contenu reste servi et affiché par Bursae dans une iframe : Elupedia n'en est pas l'éditeur
  - Page commune (#644) : l'iframe n'est chargée qu'au clic du visiteur ; le visiteur est alors informé que la fiche est servie par un site tiers
  - Attribution native via les champs `provider_name` et `provider_url` de la réponse oEmbed
  - Dépendance externe : la disponibilité de la fiche dépend de celle de Bursae (voir M22T4)
- **URL** : https://www.bursae.fr
- **Données collectées** : aucune. Seule la réponse oEmbed (titre, HTML d'iframe, dimensions) est récupérée, et mise en cache côté Elupedia.

### Font Awesome (icônes du site et de l'admin)

- **Éditeur** : Fonticons, Inc.
- **Licence** : Font Awesome Free 6.7.2 : icônes CC BY 4.0, polices SIL OFL 1.1, code MIT. Les logos de marque (icônes « brands » : Instagram, TikTok, YouTube, X, Facebook, LinkedIn) restent la propriété de leurs titulaires.
- **Obligations** :
  - Attribution obligatoire (CC BY 4.0) : « Font Awesome Free 6.7.2 de Fonticons, Inc. » à mentionner
  - Pas de modification des icônes sous leur nom
- **URL** : https://fontawesome.com
- **Utilisation** : feuille de style chargée depuis cdnjs (`cdnjs.cloudflare.com`, version 6.7.2, avec intégrité SRI) sur le site public (`packages/site`, `BaseLayout.astro`) et sur l'admin (`packages/admin`, `app/layout.tsx`)

### Parlement européen (data.europarl.europa.eu)

- **Éditeur** : Parlement européen
- **Licence** : CC BY 4.0 (Attribution 4.0 International), validée par Mathieu le 2026-12-18
- **Obligations** :
  - Attribution obligatoire : mentionner le Parlement européen comme source
  - Pas de restriction sur l'usage commercial
- **URL** : https://data.europarl.europa.eu
- **Jeux de données utilisés** : API Open Data v2, format JSON-LD (voir [DOMAINS.md](DOMAINS.md#eurodéputés-parlement-européen--m24t1) pour le détail des endpoints)
- **Limite technique** : 500 requêtes / 5 minutes par endpoint
- **Statut** : active (`ingest:europe`, DAG `ingest-europe`)
- **Vocabulaires (pas une source lue)** : les URI `http://publications.europa.eu/resource/authority/…` (pays FR, sites des bâtiments) sont des identifiants comparés aux réponses de l'API (`sources/parlement-europeen.ts`). Aucune requête n'est faite vers ce domaine. Licence des tables d'autorité : non vérifiée (la décision 2011/833/UE sur la réutilisation des documents de la Commission a été lue sur EUR-Lex le 2027-01-01 ; la page « legal notice » d'op.europa.eu n'a pas de texte lisible sans JavaScript).

### Wikipédia francophone (liens vers les articles, `ingest:wikipedia`)

- **Éditeur** : Fondation Wikimedia et contributeurs
- **Licence** : les données lues (requête SPARQL sur Wikidata) sont sous CC0 (« CC0 license for data in Wikidata », page Wikidata:Licensing lue le 2027-01-01 : https://www.wikidata.org/wiki/Wikidata:Licensing). Les articles de fr.wikipedia.org sont sous CC BY-SA 4.0 (conditions d'utilisation lues le 2027-01-01 : https://foundation.wikimedia.org/wiki/Policy:Terms_of_Use). Élupedia ne stocke que l'URL de l'article (le titre n'est pas stocké à part), jamais le texte.
- **Obligations** :
  - User-Agent identifiant le projet (`Elupedia/1.0`). La politique User-Agent de la Wikimedia Foundation, à laquelle renvoient les conditions lues, n'a pas été lue [non vérifié]
  - Si un texte d'article était repris un jour, attribution et partage à l'identique : hors périmètre actuel
- **Ce que fait le code** : `sources/wikidata-fr-articles.ts` interroge `query.wikidata.org/sparql` par tranches de dix ans de naissance (à partir de 1900) : personnes de nationalité française, ayant une fonction (P39), une date de naissance (P569) et un article sur fr.wikipedia.org. `wikipedia-match.ts` rapproche en mémoire par nom et date de naissance ; `run-wikipedia.ts` écrit dans `external_links` (plateforme `wikipedia_fr`, source `wikipedia_api`).
- **Base légale RGPD** : **à valider par Mathieu**, non décidée. Le lien relie un élu à un article qui le concerne.
- **Volumétrie** : index d'environ 18 000 personnes nées entre 1900 et 2009 (estimation d'après l'en-tête de `wikidata-fr-articles.ts`, mesure du 03/12/2026). En base de dev : 10 259 liens `wikipedia_fr` publiés (mesuré le 2027-01-01).
- **Fréquence** : hebdomadaire, jeudi à 03 h 30 UTC (`dagu-dags/ingest-wikipedia.yaml`).
- **Statut** : active (l'ancien client par élu, `sources/wikipedia.ts`, a été retiré le 03/12/2026)

### Collaborateurs des sénateurs (Regards Citoyens, GitHub)

- **Éditeur** : Regards Citoyens (association). Elle convertit en CSV les listes de collaborateurs publiées en PDF par le Sénat, et les redistribue.
- **Licence** : ODbL 1.0, telle qu'affichée par le dépôt `regardscitoyens/Collaborateurs-Parlement` (README, lu le 2027-01-01 : https://raw.githubusercontent.com/regardscitoyens/Collaborateurs-Parlement/master/README.md). Le fichier `LICENSE` du dépôt est l'AGPL-3.0 ; le README ne dit pas qu'il porte sur les données (lecture de l'agent : il s'agit du code). Selon le README, les listes sont publiées par le Sénat en PDF ; le code indique que le Sénat ne les publie pas en open data (commentaire de `sources/senat-collaborateurs.ts`). La licence ODbL est celle de Regards Citoyens sur sa conversion. Les conditions qui s'appliquent aux PDF du Sénat n'ont pas été lues [non vérifié].
- **Obligations** :
  - Attribution à Regards Citoyens et au Sénat comme origine des données
  - ODbL : partage à l'identique de la base dérivée, à examiner par Mathieu (la table `staffers` est une base dérivée)
- **Ce que fait le code** : `sources/senat-collaborateurs.ts` lit `data/liste_senateurs_collaborateurs.csv` du dépôt (GitHub raw) ; `upsert/senat-staffers-diff.ts` écrit `staffers` (nom et prénom du collaborateur, dates de début et de fin). Le matricule est tiré de l'URL de la fiche senat.fr.
- **Données personnelles** : les noms des collaborateurs sont des données personnelles de tiers, non élus. Ils sont affichés sur la fiche élu (section « Collaborateurs »). C'est le point le plus sensible de cette source.
- **Base légale RGPD** : **à valider par Mathieu**, non décidée.
- **Volumétrie** : 827 lignes de données dans le CSV (mesuré le 2027-01-01, 169 591 octets).
- **Fraîcheur** : fichier tenu à la main par des bénévoles, sans garantie de mise à jour (commentaire de `senat-collaborateurs.ts`).
- **Fréquence** : hebdomadaire, mardi à 01 h 30 UTC (DAG `ingest-senat`, étape `senat-collaborateurs` de `ingest:senat`).
- **Statut** : active

### Sénat : pages HTML (senat.fr, senatoriales2026.senat.fr)

- **Éditeur** : Sénat
- **Licence** : aucune licence ouverte nommée. Conditions lues dans les mentions légales (https://www.senat.fr/mentions-legales.html, lues le 2027-01-01) : les travaux parlementaires ne sont couverts par aucun droit d'auteur, et leur reproduction est libre sous réserve de la gratuité de la diffusion, de l'intégrité des documents et de la citation expresse de www.senat.fr ; « les autres contenus sont couverts par le droit d'auteur ». Les photos : voir « Photos des élus ».
- **Ce que le code lit** :
  - `sources/senat-scrutins.ts` : pages `senat.fr/scrutin-public/…` (HTML et JSON), votes (matricule, code de vote, `siege` : place le jour du vote, #796). Le `siege` est affiché sur le site (hémicycle des scrutins) et dans les vidéos, via `votes.seat_number` (#797)
  - `sources/senat-activite.ts` : URL source des questions (`senat.fr/questions/base/…`), liens de source
  - `sources/senat-reseaux-sociaux.ts` : `senat.fr/api-senat/senateurs.json` et pages des sénateurs, liens sociaux
  - `sources/senat-seats.ts` : `senat.fr/api-senat/senateurs.json`, places dans l'hémicycle (voir ci-dessus)
  - `sources/senat-candidacies-2026.ts`, `sources/senat-resultats-2026.ts` : `senatoriales2026.senat.fr`, scraping HTML par circonscription
  - `sources/rip-signatures.ts` : `senat.fr/leg/ppl22-530.html`, signataires RIP
  - `sources/senat.ts` : photos `senat.fr/senimg/…`, copiées sur S3 (voir « Photos des élus »)
- **Points de vigilance** :
  - Les photos des sénateurs (`senimg`) ne sont pas nommées par la page : leur origine (Sénat ou banque d'images) est à vérifier avant toute copie sur S3
  - Usage commercial : les mentions légales lues interdisent l'exploitation commerciale des fichiers audio (audio.senat.fr), pas des pages HTML ; son statut pour les pages n'est pas précisé [à examiner]
  - Places des votants (`siege`) : la place affichée sur le site et dans les vidéos vient de ces pages, pas de la Licence Ouverte du jeu « Les Sénateurs » (data.gouv.fr). La page mentions légales (tableau des sources) attribue encore la place à ce jeu : à revoir, décision à prendre par Mathieu
- **Base légale RGPD** : **à valider par Mathieu**, non décidée (données de mandat, photos et signataires RIP à distinguer).
- **Volumétrie** : non mesurée. Candidatures 2026 : 63 départements et les Français établis hors de France (voir « Candidatures sénatoriales 2026 » dans `DOMAINS.md`).
- **Fréquence** : `ingest-senat` (mardi à 01 h 30 UTC) et `ingest-votes` pour les votes ; candidatures et résultats 2026 : ponctuels (pré- et post-scrutin).
- **Statut** : active

### Sites personnels des élus (scraping de la page d'accueil)

- **Éditeur** : chaque élu, pour son propre site
- **Licence** : pas de licence commune. Chaque site a ses propres conditions, non lues pour chaque élu [non vérifié]
- **Ce que fait le code** : `sources/personal-website-scraper.ts` lit la page d'accueil du site personnel d'un élu, après `robots.txt`, et relève les liens vers Instagram, TikTok et YouTube. `upsert/scraped-links.ts` les écrit dans `external_links` (source `scraped_personal_website`), en statut `pending` jusqu'à validation dans l'admin.
- **Obligations** :
  - Pas de suivi des pages internes : seule l'URL fournie est lue
  - User-Agent `ElupediaBot` identifié, lien vers les mentions légales
  - Point de vigilance : en cas d'absence ou d'erreur de `robots.txt`, le scraping est autorisé (comportement du code, à revoir par Mathieu)
- **Base légale RGPD** : **à valider par Mathieu**, non décidée. Les comptes sociaux sont publics, mais leur collecte automatique depuis un site tiers pour les rattacher à un élu doit être justifiée.
- **Volumétrie** : 703 liens `scraped_personal_website` pour 418 élus en base de dev (mesuré le 2027-01-01)
- **Fréquence** : hebdomadaire, lundi à 03 h 30 UTC (DAG `ingest-social-links`, étape `personal-website-scrape`), et pour les maires, cron `0 22 */5 * *` (étape `maires-social-scrape` de `ingest:maires`)
- **Statut** : active

### Annuaire de l'administration (DILA, mairies)

- **Éditeur** : DILA (Direction de l'information légale et administrative)
- **Licence** : etalab-2.0, selon la mention « Sauf mention contraire, tous les contenus de ce site sont sous licence etalab-2.0 » (lue le 2027-01-01 sur https://lannuaire.service-public.fr/ et https://api-lannuaire.service-public.fr/). Le champ `license` des métadonnées de l'API est vide (même date).
- **Ce que fait le code** : `sources/dila-mairies.ts` interroge l'API ODSQL `api-lannuaire-administration`, filtrée sur les mairies ; `upsert/mayor-addresses.ts` écrit `addresses` (type `town_hall`) : adresse, téléphone, courriel et site des mairies.
- **Données personnelles** : coordonnées de services publics. Un courriel de service peut désigner une personne : à confirmer par Mathieu.
- **Base légale RGPD** : **à valider par Mathieu**, non décidée.
- **Volumétrie** : 93 769 enregistrements dans le jeu (métadonnées de l'API, 2027-01-01). En base de dev : 34 794 adresses `town_hall` (mesuré le 2027-01-01). `DOMAINS.md` indique ~35 800 mairies.
- **Fréquence** : cron `0 22 */5 * *` (jours 1, 6, 11… du mois, 22 h), DAG `ingest-maires`, étape `maires-addresses` de `ingest:maires`.
- **Statut** : active

### Européennes 2024, résultats par circonscription (static.data.gouv.fr)

- **Éditeur** : Ministère de l'Intérieur, publié par data.gouv.fr
- **Licence** : Licence Ouverte 2.0 (`lov2`), jeu data.gouv.fr `666b1337471f4fe2f19f2573` (API lue le 2027-01-01 : https://www.data.gouv.fr/api/1/datasets/666b1337471f4fe2f19f2573/). Le CSV `resultats-definitifs-par-circonscription.csv` est servi par static.data.gouv.fr.
- **Ce que fait le code** : `sources/europeennes-2024.ts` lit le CSV et recopie la table des têtes de liste, qui vient de l'annexe 1 de l'arrêté du 17 mai 2024 (NOR IOMA2413000A, JORF du 18 mai 2024, non lu ici) ; `upsert/europe-electoral-results.ts` écrit `electoral_results` (type `européennes`, tête de liste, 2024-06-09).
- **Données personnelles** : résultats agrégés par circonscription. Les noms des têtes de liste ne sont pas dans le CSV : ils viennent de l'arrêté cité plus haut, publié au JORF.
- **Base légale RGPD** : **à valider par Mathieu**, non décidée (même point que les résultats électoraux, voir « Données des élections agrégées »).
- **Volumétrie** : CSV de 2 118 726 octets, 577 lignes de données (mesuré le 2027-01-01). En base de dev : 16 lignes `electoral_results` de type européennes.
- **Fréquence** : hebdomadaire, mercredi à 01 h 30 UTC (DAG `ingest-europe`, étape `europeennes-resultats` de `ingest:europe`). Élection de 2024 : relire le fichier chaque semaine n'est pas justifié ; à discuter.
- **Statut** : active

### Internet Archive (Wayback Machine, script ponctuel)

- **Éditeur** : Internet Archive
- **Licence** : conditions d'utilisation de l'Internet Archive (https://archive.org/about/terms.php) : texte non lisible sans JavaScript, **non vérifiée**. Le contenu récupéré est le CSV RNE des maires, déjà documenté dans « RNE, Répertoire national des élus ».
- **Ce que fait le code** : `backfill-mayor-history.ts` (script hors DAG, `DATABASE_URL` explicite, dry-run par défaut) interroge l'API CDX de `web.archive.org` et lit les captures du CSV RNE des maires (plus ancienne capture : juillet 2025) pour reconstruire des mandats clos.
- **Base légale RGPD** : **à valider par Mathieu**, non décidée (données RNE déjà publiques, passage par un tiers).
- **Volumétrie** : non mesurée.
- **Fréquence** : ponctuelle, hors DAG. Le dépôt ne garde pas de date d'exécution.
- **Statut** : one-shot

## Sources prévues (non encore actives)

### Sites de campagne et de partis (programmes présidentielle 2027)

- **Éditeurs** : candidats, associations de financement électoral, partis politiques. La liste des sites relevés au 08/12/2026 figure dans [DOMAINS.md](DOMAINS.md#programmes-présidentielle-2027-m23t1-investigation).
- **Licence** : aucune licence ouverte affichée. Un texte de programme est une œuvre protégée par le droit d'auteur (art. L112-1 du code de la propriété intellectuelle). Le droit de reproduction appartient à son auteur ou à son éditeur. L'exception pour les discours politiques (art. L122-5, 3°, c) couvre les discours prononcés en réunion publique, pas les programmes écrits publiés en ligne.
- **Position retenue (M23T1)** : courte citation au sens de l'article L122-5, 3°, a, justifiée par le caractère d'information de la juxtaposition avec les votes.
  - Extraits brefs seulement, une proposition ou une phrase, jamais la republication intégrale d'un programme, d'un chapitre ou d'un livret.
  - Mention de l'auteur et de la source à chaque extrait : nom du candidat ou du parti, titre du document, URL consultée, date de consultation.
  - Lien vers une copie d'archive tierce horodatée de la page (par exemple Internet Archive), plutôt qu'une copie hébergée par Élupedia. Une copie privée, si besoin, ne sert que de preuve et n'est jamais publiée.
  - Aucune modification de l'extrait, et aucun commentaire, score ou conclusion à côté (charte de neutralité).
  - Même traitement pour tous les candidats : mêmes règles de longueur et de sélection.
- **Obligations techniques** : respecter `robots.txt` et les protections des sites. rassemblementnational.fr (307) et lesecologistes.fr (403) bloquent les clients non navigateurs : pas de contournement, citation manuelle depuis un navigateur si besoin.
- **Données collectées** : aucune à ce jour.
- **Statut** : investigation terminée (M23T1), périmètre jugé non viable en l'état ; implémentation (M23T2 à T7) à reporter, décision du board.

## Résumé des obligations

| Source                                  | Licence                                      | Attribution                    | Usage commercial        | Statut                                    |
| --------------------------------------- | -------------------------------------------- | ------------------------------ | ----------------------- | ----------------------------------------- |
| Assemblée nationale                     | Licence Ouverte 2.0                          | Oui                            | Autorisé                | ✅ active                                 |
| HATVP                                   | Licence Ouverte 2.0                          | Oui                            | Autorisé                | ✅ active                                 |
| Sénat (data.senat.fr)                   | Licence Ouverte 2.0                          | Oui                            | Autorisé                | ✅ active                                 |
| Google Actualités                       | RSS public                                   | N/A                            | Titres + liens          | ✅ active                                 |
| Wikidata (données)                      | CC0                                          | Non requise                    | Non restreint (CC0)     | ✅ active (copie S3)                      |
| Commons (images)                        | Licence propre à chaque fichier              | Question ouverte (par fichier) | Non vérifié par fichier | ✅ active (copie S3)                      |
| OpenStreetMap                           | ODbL / CC BY-SA 2.0                          | Oui                            | Autorisé                | ✅ active                                 |
| API Adresse                             | Licence Ouverte 2.0                          | Oui                            | Autorisé                | ✅ active                                 |
| CNCCFP                                  | Licence Ouverte 2.0                          | Oui                            | Autorisé                | ✅ active                                 |
| Conseil constit.                        | Domaine Public                               | Non                            | Autorisé                | ✅ active                                 |
| INSEE                                   | Licence Ouverte 2.0                          | Oui                            | Autorisé                | ✅ active                                 |
| data.gouv.fr (résultats AN)             | Licence Ouverte 2.0                          | Oui                            | Autorisé                | ✅ active                                 |
| Légion d'honneur                        | Données publiques                            | Oui                            | Non précisé             | ✅ active                                 |
| MaDada.fr                               | Données publiques                            | Oui                            | Non précisé             | ✅ active                                 |
| Google Fact Check                       | Google APIs ToS                              | N/A                            | Métadonnées only        | ✅ active                                 |
| Parlement européen                      | CC BY 4.0                                    | Oui                            | Autorisé                | ✅ active                                 |
| Annuaires de groupes                    | Aucune (pages publiques)                     | Oui (page source)              | Liens + nom seulement   | ✅ active (mensuel)                       |
| Font Awesome                            | CC BY 4.0 (icônes)                           | Oui                            | Autorisé                | ✅ active                                 |
| Places du Sénat (senat.fr)              | Licence Ouverte (Etalab), validée 18/12/2026 | Oui                            | Autorisé                | ✅ active                                 |
| Sénat (pages senat.fr)                  | Aucune licence ouverte (mentions légales)    | Oui (citation senat.fr)        | Non précisé (pages)     | ✅ active ; photos à valider              |
| Collaborateurs Sénat (Regards Citoyens) | ODbL 1.0 (conversion tierce)                 | Oui                            | À examiner              | ✅ active (hebdo) ; base légale à valider |
| Wikipédia (liens d'articles)            | CC0 (Wikidata) ; CC BY-SA 4.0 (articles)     | Non (aucun texte repris)       | Non restreint           | ✅ active (hebdo)                         |
| Sites personnels des élus               | Aucune                                       | Oui (lien)                     | Liens seulement         | ✅ active ; base légale à valider         |
| DILA (annuaire mairies)                 | Etalab 2.0                                   | Oui                            | Autorisé                | ✅ active (5 jours)                       |
| Européennes 2024 (static.data.gouv.fr)  | Licence Ouverte 2.0                          | Oui                            | Autorisé                | ✅ active (hebdo)                         |
| Internet Archive (script)               | Non vérifiée                                 | Non vérifiée                   | Non vérifié             | ⏸ ponctuel                                |
| Bursae                                  | Intégration oEmbed, rien stocké en base      | Oui (provider_name)            | N/A                     | ✅ active (site)                          |
| RNE (data.gouv.fr)                      | Licence Ouverte 2.0                          | Oui                            | Autorisé                | ✅ active                                 |
| Photos élus AN/Sénat                    | Non trouvée (aucune licence nommée)          | Non trouvée                    | Non trouvé              | ⚠️ à valider par Mathieu                  |
| Sites de campagne                       | Droit d'auteur                               | Oui (extrait daté)             | Courte citation         | ⏸ investigation M23T1                     |

## Licence du code source

Le code source d'Elupedia est distribué sous licence **GNU Affero General Public License v3.0 (AGPL-3.0)**. Voir le fichier [LICENSE](../LICENSE) à la racine du dépôt.
