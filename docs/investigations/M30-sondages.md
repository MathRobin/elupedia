# M30T1 : sources de sondages d'intentions de vote, présidentielle 2027

Investigation du ticket #629. Aucune collecte, aucun schéma, aucune écriture en base. Vérifications faites le 30/12/2026.

Légende : **[vérifié]** lu sur la page ou l'API data.gouv.fr (URL et date indiquées) ; **[secondaire]** lu sur un agrégateur ou une synthèse ; **[supposé]** non vérifié.

Méthode : métadonnées lues sur la fiche data.gouv.fr et sur son API (`/api/1/datasets/<slug>/`, champs `license`, `frequency`, `last_modified`). Aucun fichier téléchargé : les tailles de fichiers viennent des fiches.

## 1. Sources candidates

### 1.1 Repère 2027 : « Présidentielle 2027 : sondages, candidatures et projection départementale »

- URL : https://www.data.gouv.fr/datasets/6abb90b93bcfac61606e83a0 (consultée le 30/12/2026, API comprise). [vérifié]
- Producteur : association Repère 2027 (loi 1901), « projet citoyen indépendant et non partisan ». [vérifié]
- Licence : `lov2`, Licence Ouverte 2.0. [vérifié, API]. Le ticket indiquait une licence non affichée au repérage du 29/12 : la fiche a changé ou le repérage était incomplet.
- Fréquence : `weekly` [vérifié, API]. La fiche affiche seulement « Mis à jour à chaque mise à jour du site repere2027.fr », sans libellé de fréquence.
- Dates : dernière mise à jour 25/12/2026 ; créée le 29/09/2026 ; couverture temporelle 01/10/2025 à 25/04/2027 [vérifié, API].
- Formats et volume : 15 ressources, CSV, PNG, GeoJSON. Fichier de sondages `sondages-presidentielle-2027.csv`, 36,6 Ko. Nombre de lignes non indiqué. [vérifié]
- Contenu : enquêtes des instituts membres de la commission des sondages, avec institut, commanditaire, numéro de notice, nombre d'hypothèses testées, résultats principaux, vague de référence par candidat, duels du second tour à part, série mensuelle depuis octobre 2025. [vérifié, description de la fiche]
- Non vérifié : nombre de sondages, dates de terrain par sondage, présence des champs échantillon et méthode, exactitude.

### 1.2 PresiTracker2027 : « Présidentielle 2027 : candidatures, programmes mesure par mesure et sondages »

- URL : https://www.data.gouv.fr/datasets/presidentielle-2027-candidatures-programmes-mesure-par-mesure-et-sondages-presitracker2027 [vérifié]
- Producteur : Fabrice Croiseaux, initiative indépendante sans lien avec l'État, un parti, un candidat ou un média. [vérifié]
- Licence : `lov2`, Licence Ouverte 2.0. [vérifié, API]. Mention demandée : « PresiTracker2027 » et date de dernière mise à jour.
- Fréquence : `daily` [vérifié, API], par une « rédaction automatisée assistée par IA » selon la fiche. Pas de relecture humaine annoncée.
- Dates : fiche (dataset) mise à jour le 21/11/2026, créée le 21/11/2026 [vérifié, API] ; ressource JSON `presitracker-data.json` mise à jour le 30/12/2026 [vérifié, page]. Les deux dates sont à citer.
- Format : JSON, 1 ressource, 4,1 Mo. [vérifié]
- Contenu : **contradiction non résolue**. La fiche annonce des sondages d'intentions de vote « tels que publiés » (institut, commanditaire, dates, échantillon, notice). Un résumé de la structure du fichier ne cite que `candidates`, `election`, `sources`, `themes`, sans section sondages. Le schéma JSON et le dépôt Git n'ont pas été lus. [à vérifier]
- Volumétrie : non déterminée.

### 1.3 Commission des sondages (source primaire)

- URL consultée : https://www.commission-des-sondages.fr/ (30/12/2026). Vérifications faites sur la page d'accueil, pas sur les notices elles-mêmes.
- Notices : mises en ligne depuis la loi du 25 avril 2016 [secondaire, synthèse Vie publique]. Le site n'affiche aucun nombre de notices, aucun format de données (seul le PDF des rapports annuels), aucun export en lot. [vérifié, page d'accueil]
- Licence : **aucune licence de réutilisation affichée** sur la page d'accueil. [vérifié, 30/12/2026]
- Couverture présidentielle 2027 : 33 sondages sur janvier 2025 à mars 2026, selon le « Rapport d'activité janvier 2025-mars 2026 » linké depuis la page d'accueil. [vérifié, page d'accueil]
- Changement de périmètre : communiqué du 14/09/2026 lu sur la page d'accueil (titre et date seuls ; contenu détaillé non reproduit) : à compter du 15/09/2026, les enquêtes liées aux thèmes de la campagne présidentielle 2027 relèvent de la loi de 1977, même sans intentions de vote. [vérifié, date et titre ; contenu non reproduit]
- Pas de jeu de données ouvert de la Commission identifié sur data.gouv.fr. [vérifié par recherche, non exhaustif]
- Non vérifié : contenu des notices individuelles, exactitude des chiffres.

### 1.4 Swipe Your President : médiane par candidat

- URL : https://www.data.gouv.fr/datasets/sondages-presidentielle-2027-mediane-des-intentions-de-vote-au-premier-tour-par-candidat-tendance-et-historique-swipe-your-president [vérifié]
- Licence : `lov2`, Licence Ouverte 2.0 [vérifié, API]. Correction : la version précédente indiquait à tort une licence non affichée.
- Fréquence : `weekly` [vérifié, API] ; description : « Mis à jour chaque semaine ».
- Dates : dataset mis à jour le 25/12/2026, créé le 14/11/2026 [vérifié, API].
- Contenu : 87 enquêtes et 3 818 intentions de vote sourcées, médiane « sur 45 jours par personne testée », 4 ressources. [vérifié, description]
- Nature : **donnée dérivée** (médiane par candidat), pas un relevé par sondage. Un agrégat ne peut pas être affiché comme un sondage (section 6, option d).

### 1.5 Sondax : « Sondages présidentielle 2027 : tous les sondages d'intentions de vote, premier tour et duels de second tour, par institut et par date »

- URL : https://www.data.gouv.fr/datasets/sondages-presidentielle-2027-tous-les-sondages-dintentions-de-vote-premier-tour-et-duels-de-second-tour-par-institut-et-par-date-sondax [vérifié]
- Producteur : Sondax. [vérifié]
- Licence : `cc-by-sa`, Creative Commons Attribution Share-Alike [vérifié, API et page].
- Fréquence : `daily` [vérifié, API]. La page affiche « Mis à jour aujourd'hui ».
- Dates : dataset mis à jour le 30/12/2026, créé le 25/09/2026 [vérifié, API]. Page : « 30 décembre 2026 ».
- Format et volume : un CSV `sondages-presidentielle-2027.csv`, 742,2 Ko. Une ressource de documentation en plus. Le nombre de lignes n'est pas indiqué ; la fiche affiche « 10K » sans libellé. Couverture annoncée : depuis février 2026, premier tour et duels de second tour. [vérifié, page ; nombre de lignes non vérifié]
- Couverture temporelle renseignée dans l'API : valeur nulle. [vérifié, API]
- Contenu : décrit comme « tous les sondages » d'intentions de vote ; liste des instituts et du commanditaire non vérifiée.
- Non vérifié : exactitude, champs réels, dates de terrain.

### 1.6 Contexte : « Sondages d'intentions de vote à la présidentielle 2027 »

- URL : https://www.data.gouv.fr/datasets/sondages-dintentions-de-vote-a-la-presidentielle-2027 [vérifié]
- Producteur : Contexte (diffuseur et créateur). La page mentionne aussi « POLLOTRON » dans le titre affiché. [vérifié]
- Licence : `odc-odbl`, Open Data Commons Open Database License [vérifié, API et page].
- Fréquence : `daily` [vérifié, API]. Page : « mis à jour automatiquement » lorsque de nouveaux sondages sont ajoutés.
- Dates : **contradiction entre la page et l'API** : la page indique « 30 décembre 2026 » comme dernière mise à jour, l'API indique `last_modified` le 20/11/2026 ; création le 10/11/2026 [vérifié, les deux].
- Format et volume : un fichier principal `Polls.csv`, 168,9 Ko, plus un `README.md`. Aperçu de la fiche en erreur (« Number of columns is not even across the first 10 rows ») : **le CSV a des lignes à nombre de colonnes inégal**, à contrôler avant tout usage. Nombre de lignes inconnu.
- Couverture : premier tour (`Premier_Tour`) et second tour (`Second_Tour`), instituts inscrits auprès de la Commission des sondages. [vérifié, description]

### 1.7 Autres repérées

- **2027etmoi** : « Sondages d'intentions de vote au premier tour, présidentielle 2027 (notices officielles) ». Réutilisation, pas une source primaire ; la liste des sources de la réutilisation ne cite aucun sondeur. Premier tour seulement. Licence propre non indiquée, licence générale du portail. [vérifié]
- **Observatoire des sondages** : réutilisation qui pointe vers Sondax et vers un jeu NSPPolls (« Intention de vote - Election présidentielle presi2022-intentions »). Licence non indiquée sur la réutilisation. Mise à jour 26/11/2026. [vérifié]
- **Wikipédia (anglais)** : environ 85 à 90 lignes au premier tour, Ifop environ 24, Harris Interactive environ 17, OpinionWay environ 15, du 30/03/2023 au 15/12/2026, chaque ligne sourcée. [secondaire, comptage approximatif sur page tronquée] Étalon de volumétrie, pas source d'ingestion ; licence CC BY-SA [supposé].

## 2. Ce qui est vérifié et ce qui ne l'est pas

Vérifié sur fiche ou API data.gouv.fr (30/12/2026) : licences, producteurs, dates de mise à jour, fréquences déclarées, formats et tailles des fichiers.
Vérifié sur la page d'accueil de la Commission : absence de licence, couverture déclarée, date et titre du communiqué du 14/09/2026.

Non vérifié :

- le contenu réel des CSV et JSON (nombre de lignes, champs, dates de terrain) : aucun téléchargement ;
- la section sondages du JSON PresiTracker (contradiction, section 1.2) ;
- la fréquence réelle de publication de chaque jeu (les fréquences sont celles déclarées) ;
- **l'exactitude : comparaison à 10 sondages contre les notices non réalisée**, faute de contenu lu. Ce point bloque la recommandation finale ;
- le texte exact de la loi de 1977 (section 3) : Légifrance et le PDF de la Commission ne sont pas accessibles depuis cet agent (403 et 404). Les articles cités viennent d'une synthèse secondaire ;
- le rattachement réel des candidats testés (section 5).

## 3. Cadre légal de la publication (loi n° 77-808 du 19 juillet 1977)

Points tirés d'une synthèse secondaire de la version en vigueur depuis le 27/04/2016 [secondaire, à confirmer sur Légifrance] :

1. **Interdiction** : la veille et le jour de chaque scrutin, aucun sondage électoral ne peut être publié, diffusé ou commenté, par quelque moyen que ce soit. Pour la présidentielle, l'interdiction court à partir du samedi précédant le scrutin à 0 h jusqu'à la fermeture du dernier bureau de vote en métropole. Les deux tours de la présidentielle 2027 sont prévus le 18 avril et le 2 mai 2027 (calendrier cité dans une synthèse, [secondaire]). La fiche Repère 2027 donne une couverture jusqu'au 25/04/2027, ce qui ne contredit pas ces dates.
2. **Mention obligatoire** : la poursuite de la diffusion d'un sondage déjà publié reste permise à condition d'indiquer la date de première publication, le média et l'organisme qui l'a réalisé. Le texte vise la reprise, pas la publication nouvelle.
3. **Notice** : le sondeur remet à la Commission, dès la publication, une notice d'information (données de réalisation). Depuis 2016, elle est mise en ligne par la Commission. [secondaire]
4. **Saisine** : la Commission peut être saisie dans les cinq jours de la publication ; elle peut aussi se saisir d'office. [vérifié, page « contrôle » de la Commission ; texte des articles 11 et 12 non lu intégralement]

Conséquences pour Élupedia (à confirmer par un juriste avant publication) :

- **Interdiction** : un site qui affiche des sondages doit masquer ou figer la section pendant la période d'interdiction des deux tours. Le site est public : l'interdiction vise la diffusion par le site, à la date de diffusion.
- **Mention** : chaque reprise doit porter date de première publication, média et institut. Le lien vers la notice est la forme la plus simple de satisfaire ces conditions.
- **Commentaire** : pas de commentaire de tendance pendant la période d'interdiction. La charte de neutralité impose déjà d'éviter tout commentaire.
- **Précision sur le texte** : ce rapport ne tranche pas si la fiche élu ou une page de synthèse constitue une « publication » au sens de la loi. Question à trancher par Mathieu ou un juriste.

## 4. Obligations des licences retenues

Lecture des licences, à valider par un juriste [supposé pour l'interprétation] :

- **Licence Ouverte 2.0 (Repère 2027, PresiTracker2027, Swipe Your President)** : attribution seulement. Mentionner le producteur, la source et la date de mise à jour. Pas de partage à l'identique.
- **CC BY-SA (Sondax)** : attribution, et partage à l'identique du contenu adapté. Un contenu d'Élupedia qui reprend ou transforme les données Sondax doit être publié sous CC BY-SA. Pas compatible avec un site dont le contenu est sous une autre licence, sans séparation nette des données.
- **ODbL (Contexte)** : attribution, et partage à l'identique pour une base de données dérivée rendue publique. Une base Élupedia qui intègre une partie substantielle des données Contexte doit être publiée sous ODbL. Même réserve que ci-dessus. L'extraction de sondages isolés peut relever d'autres règles : à valider.

## 5. RGPD

- Aucune donnée de répondant n'est publiée : les sources publient des résultats agrégés par candidat, par institut et par sondage. [vérifié pour les descriptions ; supposé pour le contenu réel]
- Les données nominatives présentes sont celles des candidats et des commanditaires (personnes morales ou médias, souvent sans personne physique identifiée). Le traitement se rattache à la base légale déjà retenue pour les candidats (intérêt légitime, information d'intérêt public sur des personnalités candidates ou susceptibles de l'être). Le détail doit être validé par Mathieu.
- Aucun champ personnel de répondant ne doit entrer dans la base.

## 6. Rattachement des candidats testés

- Dans les sources, les candidats sont nommés par nom et parti. Aucune ne fournit de date de naissance, qui est requise par la règle du projet pour rattacher une personne à une fiche élu. Le nom seul ne suffit pas.
- La table `candidates` (`packages/shared/src/schema/programmes.ts`) a `election_id`, `official_id` (nullable), `slug`, `first_name`, `last_name`, `party`, `declaration`. Elle n'a pas de date de naissance. Le rattachement à `officials` doit donc passer par la fiche élu existante, puis par la date de naissance, ou rester `official_id` nul (candidat autonome).
- Personnalités testées non candidates : ni `candidates` ni `officials` ne les portent. Option : ne les stocker que comme libellés de sondage, sans rattachement, ou les ajouter comme `candidates` avec `declaration = 'testee'` (valeur à créer, sans migration sans validation).

## 7. Options d'affichage compatibles avec la charte

Référence : la charte de neutralité (#255) n'est pas dans le dépôt. Les règles appliquées ici sont celles rappelées dans `docs/DOMAINS.md` (section M23 : « juxtaposer des éléments sourcés et datés », aucun score, aucun classement, aucune conclusion) et dans le ticket (pas d'ordre de présentation suggérant une hiérarchie, pas de score ni de classement).

- **(a) Ne rien afficher** : donnée gardée en base, aucun risque de charte, aucun risque de mention. Coût : nul pour le public.
- **(b) Liste chronologique des sondages avec lien vers la notice, sans chiffre par candidat** : risque faible. Respecte la mention (date, institut, notice). Risque : la liste par date peut être lue comme une tendance.
- **(c) Chiffres par sondage, candidats en ordre alphabétique, sans agrégat ni courbe** : risque moyen. Un tableau par sondage est factuel, mais la lecture comparée de plusieurs sondages revient à une tendance. Même traitement que le reste des éléments sourcés.
- **(d) Autre** : médiane, moyenne ou courbe par candidat. **Risque élevé** : c'est un agrégat et un classement implicite, interdit par le ticket. Non recommandé. Le jeu Swipe Your President est de ce type.

Dans tous les cas : période d'interdiction gérée (section 3), mention de l'institut, de la date et de la notice sur chaque chiffre, aucun commentaire. Les licences CC BY-SA et ODbL (section 4) ajoutent un coût : publication sous licence compatible, ou non-reprise.

## 8. Recommandation de source (provisoire)

Comparaison des jeux candidats à l'ingestion :

| Jeu                  | Licence             | Fréquence déclarée | Dernière MAJ                           | Volume connu                          | Contraintes                      |
| -------------------- | ------------------- | ------------------ | -------------------------------------- | ------------------------------------- | -------------------------------- |
| Repère 2027          | Licence Ouverte 2.0 | weekly             | 25/12/2026                             | CSV 36,6 Ko, lignes non connues       | attribution seule                |
| Sondax               | CC BY-SA            | daily              | 30/12/2026                             | CSV 742,2 Ko, « 10K » affiché         | partage à l'identique            |
| Contexte             | ODbL                | daily              | 30/12/2026 (page) / 20/11/2026 (API)   | Polls.csv 168,9 Ko, erreur de lecture | partage à l'identique de la base |
| PresiTracker2027     | Licence Ouverte 2.0 | daily              | 30/12/2026 (JSON) / 21/11/2026 (fiche) | JSON 4,1 Mo, sondages non confirmés   | contenu sondages contesté        |
| Swipe Your President | Licence Ouverte 2.0 | weekly             | 25/12/2026                             | 3 818 intentions, dérivé              | agrégat, non affichable tel quel |

Recommandation :

- Référence à lier : **Commission des sondages** (notices). Source primaire et seule garantie d'exactitude. Pas de licence affichée : lien sûr, reprise à valider.
- Candidat à l'ingestion, préférence : **Repère 2027** (Licence Ouverte 2.0, attribution seule, notices-based, fréquence déclarée). Conditionnée à : contrôle de 10 sondages contre les notices, nombre de lignes et champs confirmés, validation de Mathieu.
- Alternatives à étudier : **Sondax** (la plus à jour, mais partage à l'identique et volume à confirmer) ; **Contexte** (ODbL, erreur de lecture du CSV à corriger côté source avant usage).
- Écartées pour l'instant : PresiTracker2027 (sondages non confirmés dans le JSON) ; Swipe Your President (agrégat) ; 2027etmoi (pas de sondeur cité, premier tour seulement).

## 9. Proposition de schéma (non appliquée)

Noms en anglais, snake_case, timestamps `created_at` et `updated_at`, rien n'est créé dans ce ticket.

- `polls` : `id` uuid, `election_id` (vers `elections`), `pollster` (institut), `commissioner` (commanditaire, nullable), `field_start`, `field_end` (dates), `published_at`, `sample_size`, `method`, `round` (1 ou 2), `notice_number`, `notice_url`, `source` (code de la source), `source_row_id`, `created_at`, `updated_at`. Unique sur `(source, source_row_id)`.
- `poll_results` : `id`, `poll_id`, `candidate_label` (nom tel que publié), `candidate_id` (vers `candidates`, nullable), `hypothesis` (nom de l'hypothèse testée), `share` (numeric, pourcentage), `created_at`, `updated_at`. Unique sur `(poll_id, candidate_label, hypothesis)`.

## 10. Décisions à prendre par Mathieu

- **Source** :
  - A) Repère 2027 comme source d'ingestion, après contrôle de 10 sondages contre les notices ;
  - B) Sondax ou Contexte, en acceptant CC BY-SA ou ODbL (partage à l'identique), après contrôle ;
  - C) Commission des sondages uniquement, en lien, sans ingestion ;
  - D) Aucune source tant que la licence de la Commission n'est pas confirmée.
- **Affichage** : A) ne rien afficher ; B) liste chronologique avec lien vers la notice, sans chiffre par candidat ; C) chiffres par sondage, candidats alphabétiques, sans agrégat.
- **Juridique** : avis sur la notion de « publication » pour une fiche élu, sur la période d'interdiction pour le site, et sur l'effet de partage à l'identique (CC BY-SA, ODbL) sur la base Élupedia.

## 11. Effet sur M30T2 à M30T5

Non connu depuis ce rapport : les tickets M30T2 à M30T5 n'ont pas été relus dans ce ticket. À ajuster selon les réponses de section 10 : si la décision est A ou B, les tickets d'ingestion restent ouverts, avec la licence du jeu retenu ; si C ou D, le ticket d'ingestion est à fermer.
