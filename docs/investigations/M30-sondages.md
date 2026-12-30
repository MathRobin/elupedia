# M30T1 : sources de sondages d'intentions de vote, présidentielle 2027

Investigation du ticket #629. Aucune collecte, aucun schéma, aucune écriture en base. Vérifications faites le 30/12/2026.

Légende : **[vérifié]** lu sur la page source à la date indiquée ; **[secondaire]** lu sur un agrégateur ou une synthèse ; **[supposé]** non vérifié.

## 1. Sources candidates

### 1.1 Repère 2027 : « Présidentielle 2027 : sondages, candidatures et projection départementale » (data.gouv.fr)

- Producteur : association Repère 2027 (loi 1901), « projet citoyen indépendant et non partisan ». [vérifié]
- Licence affichée : Licence Ouverte 2.0. [vérifié, 30/12/2026]. Le ticket indiquait une licence non affichée au repérage du 29/12 : la fiche a changé ou le repérage était incomplet. À reconfirmer avant toute collecte.
- Dernière mise à jour : 25/12/2026. Fréquence déclarée : « à chaque mise à jour du site », sans cadence chiffrée. [vérifié]
- Formats : CSV (sondages, 36,6 Ko pour le fichier de sondages), PNG, GeoJSON ; « Fichiers (15) ». [vérifié]
- Contenu : enquêtes des instituts membres de la commission des sondages, avec institut, commanditaire, numéro de notice, nombre d'hypothèses testées, résultats principaux, vague de référence détaillée par candidat, duels du second tour à part, série mensuelle depuis octobre 2025. [vérifié]
- Non vérifié : nombre de lignes, dates de terrain par sondage, présence des champs échantillon et méthode.
- Volumétrie : non déterminée (le fichier CSV est petit, 36,6 Ko). [supposé : quelques dizaines de sondages]

### 1.2 PresiTracker2027 : « Présidentielle 2027 : candidatures, programmes mesure par mesure et sondages » (data.gouv.fr)

- Producteur : Fabrice Croiseaux, initiative indépendante sans lien avec l'État, un parti, un candidat ou un média. [vérifié]
- Licence : Licence Ouverte 2.0 (« Open Licence version 2.0 »). [vérifié]. Mention demandée : « PresiTracker2027 » et date de dernière mise à jour.
- Dernière mise à jour : 30/12/2026. Fréquence : quotidienne, par une « rédaction automatisée assistée par IA ». [vérifié]. Point d'attention : mise à jour quotidienne par un processus automatisé, sans relecture humaine annoncée.
- Format : JSON uniquement, `presitracker-data.json`, 4,1 Mo. [vérifié]
- Contenu : **contradiction non résolue**. La fiche annonce des sondages d'intentions de vote « tels que publiés » (institut, commanditaire, dates, échantillon, notice). Un résumé de la structure du fichier ne cite que `candidates`, `election`, `sources`, `themes`, sans section sondages. Le schéma JSON et le dépôt Git n'ont pas été lus. [à vérifier]
- Volumétrie : non déterminée. Données « ni fusionnées ni moyennées » selon la fiche.

### 1.3 Commission des sondages (source primaire)

- Producteur : Commission des sondages, autorité publique. Les notices sont publiées depuis la loi du 25 avril 2016 (voir section 3). [secondaire, via synthèse]
- Site : aucun nombre de notices affiché, pas de format de données (seul le PDF des rapports annuels), pas d'export en lot, **aucune licence de réutilisation mentionnée**. [vérifié, page d'accueil]
- Couverture présidentielle 2027 : 33 sondages sur janvier 2025 à mars 2026 selon le rapport d'activité. [vérifié, page d'accueil]. Depuis le 15/09/2026, les enquêtes liées à la campagne présidentielle relèvent de la loi de 1977 même sans intentions de vote (communiqué du 14/09/2026). [vérifié]
- Pas de jeu de données ouvert identifié sur data.gouv.fr émanant de la Commission. [vérifié par recherche, non exhaustif]
- Conclusion : source de référence pour la vérification, à lier, pas une source à collecter en masse sans licence explicite.

### 1.4 Autres repérées

- **Swipe Your President** : « Sondages présidentielle 2027 : médiane des intentions de vote au premier tour par candidat, tendance et historique » (data.gouv.fr). Données **dérivées** (médiane par candidat), 3 818 intentions de vote sourcées. Licence non indiquée sur la fiche, seul le pied de page du portail indique Open Licence 2.0. Mise à jour « il y a 5 jours ». [vérifié]. Un agrégat maison ne peut pas être affiché sans commentaire, ce qui touche la charte (section 6).
- **2027etmoi** : « Sondages d'intentions de vote au premier tour, présidentielle 2027 (notices officielles) » (data.gouv.fr). Réutilisation, pas une source primaire ; la liste des sources ne cite aucun sondeur. Licence générale Open Licence 2.0 par défaut. Premier tour seulement. [vérifié]
- **Wikipédia (anglais)** : environ 85 à 90 lignes au premier tour, Ifop environ 24, Harris Interactive environ 17, OpinionWay environ 15, du 30/03/2023 au 15/12/2026, chaque ligne sourcée. [secondaire, comptage approximatif sur page tronquée]. Sert d'étalon de volumétrie, pas de source d'ingestion (licence CC BY-SA, à citer si utilisé).

## 2. Ce qui est vérifié et ce qui ne l'est pas

Vérifié à la source : licences, producteurs, dates de mise à jour, fréquences déclarées, formats et tailles des fichiers, couverture déclarée de la Commission.

Non vérifié :

- le contenu réel des CSV et JSON (nombre de lignes, champs, dates) : pas de téléchargement, conformément à la règle de demande préalable pour tout téléchargement ;
- la section sondages du JSON PresiTracker (contradiction, section 1.2) ;
- l'exactitude : **comparaison à 10 sondages non réalisée**, faute de contenu lu. Ce point bloque la recommandation finale ;
- le texte exact de la loi de 1977 (section 3) : Légifrance et le PDF de la Commission ne sont pas accessibles depuis cet agent (403 et 404). Les articles cités viennent d'une synthèse secondaire ;
- le rattachement réel des candidats testés dans chaque source (section 5).

## 3. Cadre légal de la publication (loi n° 77-808 du 19 juillet 1977)

Points tirés d'une synthèse secondaire de la version en vigueur depuis le 27/04/2016 [secondaire, à confirmer sur Légifrance] :

1. **Interdiction** : la veille et le jour de chaque scrutin, aucun sondage électoral ne peut être publié, diffusé ou commenté, par quelque moyen que ce soit. Pour la présidentielle, l'interdiction court à partir du samedi précédant le scrutin à 0 h jusqu'à la fermeture du dernier bureau de vote en métropole. Les deux tours de la présidentielle 2027 sont prévus le 18 avril et le 2 mai 2027 (calendrier cité dans une synthèse, [secondaire]).
2. **Mention obligatoire** : la poursuite de la diffusion d'un sondage déjà publié reste permise à condition d'indiquer la date de première publication, le média et l'organisme qui l'a réalisé. Le texte vise la reprise, pas la publication nouvelle.
3. **Notice** : le sondeur remet à la Commission, dès la publication, une notice d'information (données de réalisation). Depuis 2016, elle est mise en ligne par la Commission. [secondaire]
4. **Saisine** : la Commission peut être saisie dans les cinq jours de la publication ; elle peut aussi se saisir d'office. [vérifié, page « contrôle » de la Commission, texte des articles 11 et 12 non lu intégralement]

Conséquences pour Élupedia (à confirmer par un juriste avant publication) :

- **Interdiction** : un site qui affiche des sondages doit masquer ou figer la section pendant la période d'interdiction des deux tours. Le site est public, donc l'interdiction s'applique à la diffusion par le site, à la date de diffusion.
- **Mention** : chaque reprise doit porter date de première publication, média et institut. Le lien vers la notice est la forme la plus simple de satisfaire ces conditions.
- **Commentaire** : les sondages ne peuvent pas être accompagnés d'un commentaire de tendance pendant la période d'interdiction. La charte de neutralité impose déjà d'éviter tout commentaire.
- **Précision sur le texte** : ce rapport ne tranche pas si la fiche élu ou une page de synthèse constitue une « publication » au sens de la loi. Question à trancher par Mathieu ou un juriste.

## 4. RGPD

- Aucune donnée de répondant n'est collectée ni publiée : les sources publient des résultats agrégés par candidat, par institut et par sondage. [supposé pour les jeux ; vérifié pour leurs descriptions]
- Les données nominatives présentes sont celles des candidats et des commanditaires (personnes morales ou médias, souvent sans personne physique identifiée). Le traitement se rattache à la base légale déjà retenue pour les candidats (intérêt légitime, information d'intérêt public sur des personnalités candidates ou susceptibles de l'être). Le détail doit être validé par Mathieu.
- Aucun champ personnel de répondant ne doit entrer dans la base. Pas de données de terrain individuelles.

## 5. Rattachement des candidats testés

- Dans les sources, les candidats sont nommés par nom et parti. Aucune ne fournit de date de naissance, qui est requise par la règle du projet pour rattacher une personne à une fiche élu. Le nom seul ne suffit pas.
- La table `candidates` (`packages/shared/src/schema/programmes.ts`) a `election_id`, `official_id` (nullable), `slug`, `first_name`, `last_name`, `party`, `declaration`. Elle n'a pas de date de naissance. Le rattachement à `officials` doit donc passer par la fiche élu existante, puis par la date de naissance, ou rester `official_id` nul (candidat autonome).
- Personnalités testées non candidates (ex. ministres ou anciens candidats non déclarés) : ni `candidates` ni `officials` ne les portent. Option : ne les stocker que comme libellés de sondage, sans rattachement, ou les ajouter comme `candidates` avec `declaration = 'testee'` (valeur à créer, sans migration sans validation).

## 6. Options d'affichage compatibles avec la charte

Référence : la charte de neutralité (#255) n'est pas dans le dépôt. Les règles appliquées ici sont celles rappelées dans `docs/DOMAINS.md` (section M23 : « juxtaposer des éléments sourcés et datés », aucun score, aucun classement, aucune conclusion) et dans le ticket (pas d'ordre de présentation suggérant une hiérarchie, pas de score ni de classement).

- **(a) Ne rien afficher** : donnée gardée en base, aucun risque de charte, aucun risque de mention. Coût : nul pour le public.
- **(b) Liste chronologique des sondages avec lien vers la notice, sans chiffre par candidat** : risque faible. Respecte la mention (date, institut, notice). Ne suggère pas de classement tant que l'ordre est chronologique. Risque : la liste par date peut être lue comme une tendance.
- **(c) Chiffres par sondage, candidats en ordre alphabétique, sans agrégat ni courbe** : risque moyen. Un tableau par sondage est factuel, mais la lecture comparée de plusieurs sondages revient à une tendance. Exige le même traitement que le reste des éléments sourcés.
- **(d) Autre** : médiane, moyenne ou courbe par candidat. **Risque élevé** : c'est un agrégat et un classement implicite, interdit par le ticket. Non recommandé.

Dans tous les cas : période d'interdiction gérée (section 3), mention de l'institut, de la date et de la notice sur chaque chiffre, aucun commentaire.

## 7. Recommandation de source (provisoire)

- Source de référence à lier : **Commission des sondages** (notices), qui est la source primaire et la seule garantie d'exactitude. Pas de licence explicite : le lien est sûr, la reprise de contenu doit être validée.
- Source candidate pour une ingestion : **Repère 2027** (CSV, Licence Ouverte 2.0, mise à jour déclarée, contenu notices-based). Conditionnée à : contrôle de 10 sondages contre les notices, confirmation du nombre de lignes et des champs, validation de Mathieu.
- Écartées pour l'instant : PresiTracker2027 (contradiction sur la présence de sondages, mise à jour quotidienne automatisée sans relecture humaine annoncée) ; Swipe Your President (agrégat, licence non indiquée) ; 2027etmoi (réutilisation sans source de sondeur, premier tour seulement).

## 8. Proposition de schéma (non appliquée)

Noms en anglais, snake_case, timestamps `created_at` et `updated_at`, rien n'est créé dans ce ticket.

- `polls` : `id` uuid, `election_id` (vers `elections`), `pollster` (institut), `commissioner` (commanditaire, nullable), `field_start`, `field_end` (dates), `published_at`, `sample_size`, `method`, `round` (1 ou 2), `notice_number`, `notice_url`, `source` (code de la source), `source_row_id`, `created_at`, `updated_at`. Unique sur `(source, source_row_id)`.
- `poll_results` : `id`, `poll_id`, `candidate_label` (nom tel que publié), `candidate_id` (vers `candidates`, nullable), `hypothesis` (nom de l'hypothèse testée), `share` (numeric, pourcentage), `created_at`, `updated_at`. Unique sur `(poll_id, candidate_label, hypothesis)`.

## 9. Décisions à prendre par Mathieu

- **Source** : A) Repère 2027 comme source d'ingestion, après contrôle sur 10 sondages ; B) Commission des sondages uniquement, en lien, sans ingestion ; C) Aucune source tant que la licence de la Commission n'est pas confirmée.
- **Affichage** : A) ne rien afficher ; B) liste chronologique avec lien vers la notice, sans chiffre par candidat ; C) chiffres par sondage, candidats alphabétiques, sans agrégat.
- **Juridique** : faut-il un avis sur la notion de « publication » pour une fiche élu, et sur la période d'interdiction pour le site ?

## 10. Effet sur M30T2 à M30T5

Non connu depuis ce rapport : les tickets M30T2 à M30T5 n'ont pas été relus dans ce ticket. À ajuster selon les réponses de section 9 : si la décision est A ou C de section 9, les tickets d'ingestion restent en attente ; si B, le ticket d'ingestion est à fermer.
