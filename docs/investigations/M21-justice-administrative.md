# M21T1 : décisions de justice administrative, sources et périmètre

Investigation du ticket #238. Étude seulement : aucun code d'ingestion, aucun schéma, aucune écriture en base. Lectures et mesures faites le 01/01/2027.

Légende : **[vérifié]** lu sur la page ou l'API indiquée ; **[mesuré]** compté par un script hors dépôt ; **[estimé]** extrapolé d'un échantillon ; **[non vérifié]** non lu.

## Conclusion

**Viable, uniquement sur le périmètre 2** (cours administratives d'appel et Conseil d'État, métadonnées et lien, sans texte intégral ni issue), **et seulement après les arbitrages Q1 à Q3** (section 6). La règle d'identification de la commune a été mesurée sur l'échantillon qui l'a construite : la viabilité reste à confirmer sur un échantillon neuf (section 5). En l'absence d'accord sur Q1 ou Q2, la conclusion devient « périmètre non viable en l'état » et M21T2 à M21T5 sont abandonnés. Le périmètre 1 (tout, tribunaux administratifs compris) n'est pas recommandé.

## 1. Sources

### 1.1 opendata.justice-administrative.fr (source primaire)

| Page (lue le 01/01/2027)                                                                                                                                                     | Contenu utile                                |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| [/](https://opendata.justice-administrative.fr/)                                                                                                                             | présentation, téléchargements, actualités    |
| [/cgu.html](https://opendata.justice-administrative.fr/cgu.html)                                                                                                             | CGU et licence, version du 18/01/2022        |
| [/aide.html](https://opendata.justice-administrative.fr/aide.html)                                                                                                           | format XML et balises                        |
| [/donnees-personnelles.html](https://opendata.justice-administrative.fr/donnees-personnelles.html)                                                                           | traitement du Conseil d'État                 |
| [/DCE/](https://opendata.justice-administrative.fr/DCE/), [/DCA/](https://opendata.justice-administrative.fr/DCA/), [/DTA/](https://opendata.justice-administrative.fr/DTA/) | listes des archives                          |
| [/recherche](https://opendata.justice-administrative.fr/recherche)                                                                                                           | moteur de recherche (application JavaScript) |

- **Format** [vérifié] : une archive zip par niveau de juridiction et par mois de lecture, un fichier XML par décision. Balises décrites par la page d'aide : identification, juridiction, numéro de dossier, ECLI, date de lecture, type de décision et de recours, code de publication (classement A à Z), formation, date d'audience, avocat du requérant, date de mise à jour, texte intégral. Aucun champ structuré pour les parties. Un champ « solution » (rejet, annulation…) n'est pas listé par la page d'aide : [non vérifié] dans un fichier.
- **Accès** [vérifié] : téléchargement des zips. Les CGU (article XI) indiquent qu'il n'y a **pas d'API**. Le serveur accepte les requêtes partielles (`Range`) : le répertoire d'une archive se lit sans la télécharger [mesuré].
- **Lien par décision** : le code du moteur de recherche contient une route `/recherche/shareFile/<code juridiction>/<identifiant>`. Son rendu n'a pas été testé dans un navigateur [non vérifié], et sa stabilité n'est garantie nulle part.
- **Couverture** [vérifié] : Conseil d'État depuis le 30/09/2021, cours administratives d'appel depuis le 31/03/2022, tribunaux administratifs depuis le 30/06/2022. Des archives du Conseil d'État de 2021 existent (volumes ci-dessous) ; le mois de départ, juin 2021, n'a pas été vérifié [non vérifié].
- **Fréquence** [vérifié] : le Conseil d'État annonce une mise en ligne le lendemain, du mardi au samedi. Aucun calendrier n'est annoncé pour les CAA et les TA. Les archives passées sont réécrites : des zips de 2025 ont été modifiés en décembre 2026 [mesuré]. Une ingestion devrait donc les relire.
- **Délai entre lecture et date de mise à jour du fichier** [mesuré, échantillon] : médiane 2 jours (CE), 4 (CAA), 5 (TA) ; 9e décile 25, 9 et 93 jours. La date de mise à jour n'est pas forcément la date de première publication.

### 1.2 Volumes [mesuré]

Nombre de fichiers lus dans le répertoire de chacune des 179 archives (sans télécharger les décisions).

| Année        | CE     | CAA     | TA        |
| ------------ | ------ | ------- | --------- |
| 2021 (part.) | 3 561  | 0       | 0         |
| 2022         | 8 542  | 21 313  | 98 429    |
| 2023         | 7 574  | 29 053  | 208 556   |
| 2024         | 7 390  | 27 875  | 217 567   |
| 2025         | 7 506  | 27 143  | 247 113   |
| 2026         | 7 557  | 28 155  | 265 187   |
| **Total**    | 42 130 | 133 539 | 1 036 852 |

Total : 1 212 521 fichiers, 4,6 Go compressés (CE 0,13 Go, CAA 0,66 Go, TA 3,8 Go). Les derniers mois de 2026 sont probablement incomplets. Les fichiers comprennent décisions et ordonnances.

Par juridiction, année 2025 :

- **CAA** (code dans le nom de fichier) : PA 5 067, VE 3 232, LY 3 121, NT 3 065, NC 2 790, MA 2 778, BX 2 621, TL 2 414, DA 2 055.
- **TA** (dossier de l'archive, 40 codes) : TA75 31 178, TA95 17 347, TA44 16 381, TA93 15 244, TA77 13 449, TA69 12 929, TA38 11 165, TA13 10 831, TA78 10 482, TA59 9 578, TA67 7 042, TA31 6 956, TA06 6 593, TA33 6 078, TA34 5 903, TA45 5 457, TA35 5 343, TA76 4 994, TA30 4 658, TA21 3 852, TA80 3 731, TA54 3 478, TA107 3 461, TA14 3 389, TA83 3 143, TA51 2 779, TA63 2 765, TA64 2 722, TA86 2 609, TA87 2 515, TA25 2 288, TA106 2 024, TA20 1 877, TA101 1 784, TA105 1 165, TA102 770, TA103 624, TA104 333, TA108 144, TA109 52.

### 1.3 Conditions de réutilisation [vérifié, CGU]

- Licence Ouverte 2.0, complétée par les CGU. Consulter ou télécharger vaut acceptation.
- Mentionner la source (base open data tenue par le Conseil d'État) et la date de dernière mise à jour, de façon très apparente, en précisant qu'il s'agit de la date de chargement.
- Ne pas altérer ni dénaturer. Pour chaque décision réutilisée : numéro, juridiction, formation, siège, date. Un commentaire doit être nettement distinct de la décision.
- Tenir les données à jour (le Conseil d'État peut corriger ou retirer à tout moment).
- Signaler **sans délai** tout nom de personne physique non occulté, et l'occulter.
- Interdiction d'évaluer, analyser, comparer ou prédire les pratiques des magistrats et greffiers (article L. 10 du code de justice administrative). Leurs noms sont en clair dans les textes. Prudence (lecture de l'agent, non prescrite par les CGU) : ne pas les extraire ni les stocker.
- Texte de l'article L. 10 sur Légifrance : [non vérifié] (page refusée, HTTP 403) ; il est cité ici d'après les CGU.
- Le « rapport sur l'éthique de la réutilisation des décisions de justice » lié depuis l'accueil : [non vérifié].

### 1.4 Miroirs et autres jeux

Recherche par l'API data.gouv.fr, 01/01/2027 (non exhaustive).

- [Décisions de justice des Cours administratives d'appel](https://www.data.gouv.fr/datasets/decisions-de-justice-des-cours-administratives-dappel) et [du Conseil d'État](https://www.data.gouv.fr/datasets/decisions-de-justice-du-conseil-detat) (organisation « Ouvrons ! ») : fiches qui renvoient vers les zips de la source, Licence Ouverte 2.0, figées au 15/06/2022. **Sans intérêt.**
- Aucun miroir trouvé pour les tribunaux administratifs.
- [JADE](https://www.data.gouv.fr/datasets/jade) (DILA, licence `fr-lo`, quotidien) : décisions du Conseil d'État, des CAA et du Tribunal des conflits, **sélection** jurisprudentielle avec résumés pour le recueil Lebon. Utile pour l'histoire et les résumés, pas exhaustif, pas de TA. Fichiers non téléchargés [non vérifié au-delà de la fiche].

## 2. Identifier la commune partie

### 2.1 Échantillon

- Population : les archives de 2025 (CE 7 506, CAA 27 143, TA 247 113).
- Tirage stratifié sans remise, graine fixe : **500 décisions** (100 CE, 100 CAA, 300 TA), extraites une à une par requêtes partielles. Environ 108 Mo transférés, répertoires des 179 archives compris.
- Reproductible tant que les archives ne sont pas réécrites par la source.

### 2.2 Méthodes

- **Naïve** : le texte contient « commune de », « ville de » ou une variante.
- **Structurée** : la commune figure dans l'article de notification du dispositif (hors « copie en sera adressée »), ou, avant les motifs, comme auteur d'une requête ou d'un mémoire, ou comme partie à qui des frais sont demandés.

Cible : la commune est partie au litige, ou un acte pris en son nom par le maire est contesté. Les établissements distincts (intercommunalité, centre hospitalier, centre communal d'action sociale, ordre professionnel « de la Ville de ») ne comptent pas, ni le contentieux fiscal ou électoral où la commune n'est que citée.

### 2.3 Contrôle à la main

Fait par l'agent, pas par un humain, sur l'en-tête, la notification et les passages citant la commune (pas le texte entier) : les 89 décisions mentionnant une commune ou une ville, et les 3 qui ne citent qu'un maire. La règle n'a pas été retouchée après le contrôle.

| Niveau | Échantillon | Naïve | Structurée | Vraies parties | Taux de commune partie (IC 95 %) |
| ------ | ----------- | ----- | ---------- | -------------- | -------------------------------- |
| CE     | 100         | 31    | 13         | 16             | 16 % (10 à 24)                   |
| CAA    | 100         | 17    | 9          | 11             | 11 % (6 à 19)                    |
| TA     | 300         | 41    | 25         | 24             | 8 % (5 à 12)                     |

| Méthode    | Précision               | Rappel                  | Faux positifs | Faux négatifs |
| ---------- | ----------------------- | ----------------------- | ------------- | ------------- |
| Naïve      | 51/89 = 57 %            | 51/51                   | 38            | 0             |
| Structurée | 45/47 = 96 % (IC 86-99) | 45/51 = 88 % (IC 77-94) | 2             | 6             |

**Ces taux et précisions sont mesurés sur l'échantillon qui a servi à écrire la règle : ce ne sont pas des estimations hors échantillon (voir 2.6).**

- Faux positifs de la règle structurée : un établissement et un ordre professionnel dont le nom contient celui d'une ville.
- Faux négatifs : surtout des décisions où la commune n'est destinataire que d'une copie (acte du maire contesté) ou est requérante sans être nommée dans la notification.
- Pondéré par la population 2025 : **8,5 % des décisions, soit environ 24 000 par an (15 000 à 37 000, en combinant les intervalles de chaque strate ; erreur de classement non incluse)**. La règle structurée en trouverait environ 88 %, soit environ 21 000 par an.

### 2.4 Rapprochement avec le code INSEE

Sur les 51 vraies, le nom extrait correspond à un seul code commune en France dans 46 cas et à plusieurs homonymes dans 5 (à départager par le ressort de la juridiction). Référentiel : noms de communes de `municipal_elections` (base de dev, lecture seule). L'exactitude de chaque rapprochement n'a pas été contrôlée une à une [non vérifié].

### 2.5 Matières (sur les 51, classement par mots-clés, indicatif)

Urbanisme 28, autres 10, fonction publique 5, contrats 4, délibérations 4.

### 2.6 Limites statistiques

- Petits effectifs : 51 cas positifs. Les intervalles ci-dessus sont larges ; aucun taux par matière ou par juridiction n'est exploitable.
- Une seule année (2025). Le stock total est extrapolé en supposant le même taux les autres années.
- Précision et rappel mesurés par l'auteur de la règle, sur l'échantillon qui a servi à la juger : à refaire sur un échantillon neuf avant toute mise en ligne.
- L'intervalle du total pondéré (15 000 à 37 000) ignore l'erreur de classement et la variabilité d'une année à l'autre.
- Les rapports de la section 2.3 (88 %, 96 %) ne sont pas une mesure hors échantillon.

## 3. Données personnelles

### 3.1 Pseudonymisation

- Source [vérifié] : l'article L. 10 impose d'occulter noms et prénoms des personnes physiques parties ou tiers ; d'autres éléments peuvent l'être au cas par cas. Magistrats, greffiers et avocats restent nommés.
- Dans l'échantillon [mesuré], les parties apparaissent en général sous des initiales ou des lettres. Les communes ne sont pas occultées.
- **Défauts** : sur 300 décisions de TA, au moins **3 laissent en clair le nom de particuliers parties** (1 %), et 1 autre un prénom probable. Aucun cas trouvé sur les 200 CE et CAA avec la même recherche. C'est un minimum : seules les notifications et les premières phrases ont été cherchées.
- Dates de naissance, nationalité, situation familiale ou de santé figurent dans les motifs : pseudonymisé n'est pas anonyme.

### 3.2 Relier une décision à un maire en fonction

- La commune et la date suffisent à retrouver le maire du moment. Les textes citent « le maire de X » sans nom dans les cas lus.
- Un élu partie à titre personnel (indemnité de fonctions, protection fonctionnelle, élection) est pseudonymisé mais **ré-identifiable** par sa fonction, la commune et la date. Même chose pour un adjoint désigné par sa délégation.
- Fréquence dans l'échantillon : une poignée de cas sur 500, non mesurée précisément.
- Un acte jugé en 2025 peut dater d'un mandat antérieur : rapprocher la décision du maire actuel serait faux.

### 3.3 Base légale (à trancher, Q1)

- Le traitement du Conseil d'État repose sur une obligation légale, qui **ne se transmet pas** au réutilisateur. Élupedia serait responsable de traitement.
- Base envisageable : intérêt légitime (RGPD, article 6, 1, f), avec une mise en balance écrite. La mission d'intérêt public (6, 1, e) suppose une mission confiée par un texte, ce qui n'est pas le cas.
- Article 10 du RGPD ([texte, CNIL](https://www.cnil.fr/fr/reglement-europeen-protection-donnees/chapitre2)) : les données relatives aux infractions et condamnations sont encadrées. Certaines décisions en contiennent (éloignement, permis de conduire, discipline). Le périmètre « commune partie » en réduit la présence sans l'exclure.
- Ces deux points sont une lecture de l'agent, pas un avis juridique.

### 3.4 Cadre du projet : ni jugement ni classement

| Respecte le cadre                                                                      | N'y entre pas                                                                       |
| -------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| liste rattachée à la **commune** : juridiction, formation, numéro, date, matière, lien | nombre de décisions, de « condamnations » ou d'annulations par maire ou par commune |
| ordre chronologique                                                                    | tri ou filtre par issue, comparaison entre communes                                 |
| mention « la commune est une partie, ce qui ne dit rien d'un élu »                     | champ `Solution` affiché (« rejet » ne se lit pas sans savoir qui demandait)        |
| bloc distinct de la biographie et des mandats de l'élu                                 | décision présentée comme celle « du maire » ou « pendant son mandat »               |
|                                                                                        | résumé rédigé ou généré de la décision                                              |
|                                                                                        | élu partie à titre personnel, magistrats, avocats                                   |

Le site n'a pas de page commune : un bloc sur la fiche du maire associerait de fait les décisions à une personne (Q2).

## 4. Périmètres possibles

| #   | Périmètre                                                           | Volume par an [estimé] | Stock depuis 2021-2022 [estimé] | Appréciation                                                                      |
| --- | ------------------------------------------------------------------- | ---------------------- | ------------------------------- | --------------------------------------------------------------------------------- |
| 1   | toute décision avec commune partie, TA, CAA et CE                   | ≈ 24 000               | ≈ 100 000                       | non recommandé : volume, ordonnances de procédure, défauts d'occultation en TA    |
| 2   | commune partie, **CAA et CE**                                       | ≈ 4 200                | ≈ 21 000                        | **recommandé** : 0,8 Go de source, formations collégiales fréquentes (non mesuré) |
| 3   | périmètre 2 limité à l'urbanisme, aux contrats et aux délibérations | ≈ 3 000                | ≈ 15 000                        | écarte la fonction publique (agents identifiables) ; classement à construire      |

- Volumes avant la perte de rappel (environ 12 %). La part de 70 % du périmètre 3 vient de 36 cas sur 51.
- Limite du périmètre 2 : seuls les litiges portés en appel ou en cassation apparaissent. La liste ne serait pas « les contentieux de la commune » et doit le dire.
- Dans les trois cas : métadonnées et lien, sans recopie du texte. Si le lien direct (section 1.1) ne tient pas, le texte devrait être hébergé, avec les obligations de mise à jour et d'occultation : à réexaminer alors.

## 5. Si le périmètre 2 est retenu : à faire avant tout code d'ingestion

- Vérifier dans un navigateur le lien par décision et sa tenue après réécriture d'une archive.
- Refaire la mesure sur un échantillon neuf de CAA et CE, avec contrôle humain.
- Écrire la mise en balance (base légale) et compléter la page données personnelles du site.
- Documenter la source dans `docs/DOMAINS.md` et `docs/DATA-LICENSES.md`. **Non fait ici** : source non validée.
- Prévoir le retrait : une décision retirée ou corrigée à la source doit l'être chez nous.

## 6. Questions à Mathieu

- **Q1, base légale.** A : intérêt légitime, métadonnées et lien seulement, avec mise en balance écrite. B : pas de traitement de décisions de justice (ticket clos, M21T2 à M21T5 abandonnés).
- **Q2, affichage.** A : bloc « contentieux de la commune » sur la fiche du maire, neutre (ni issue ni compte). B : seulement sur une future page commune.
- **Q3, périmètre.** A : périmètre 2 (CAA et CE). B : périmètre 3 (le 2, sans la fonction publique ni les « autres »).
- **Q4, noms non occultés.** Les CGU demandent de les signaler au Conseil d'État. A : tu envoies le signalement (références gardées hors dépôt). B : pas de signalement tant que nous ne réutilisons rien.

## Annexe : ce qui n'a pas été vérifié

- Rendu et pérennité du lien par décision.
- Article L. 10 sur Légifrance, rapport sur l'éthique de la réutilisation, contenu des fichiers JADE.
- Exhaustivité de la base par rapport aux décisions rendues.
- Lecture intégrale des décisions de l'échantillon.
- Répartition du Conseil d'État par formation et part des ordonnances de procédure dans les périmètres.
