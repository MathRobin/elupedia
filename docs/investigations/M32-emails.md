# M32T2 : collecte d'adresses e-mail et prestataire d'envoi

Investigation du ticket #656. Aucun code, aucun compte créé, aucun devis demandé, aucun e-mail envoyé. Vérifications faites le 31/12/2026.

Légende : **[vérifié]** lu à la source (URL en fin de rapport) ; **[secondaire]** lu dans un résumé de recherche web ou un site tiers ; **[supposé]** analyse ou proposition non vérifiée ; **non vérifié** information non lue.

Le rapport ne vaut pas avis juridique.

## 1. L'existant dans le dépôt

| Élément                                    | Constat                                                                                                                                                                                            | Réutilisable                                                                                       |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `EMAIL_SERVER`, `EMAIL_FROM`, `nodemailer` | Introduits pour un lien magique dans l'admin, retirés par le commit `fe04c29` (connexion par mot de passe). Absents des fichiers suivis. Variables d'environnement Vercel et `.env` non consultées | Non. Aucun envoi à reprendre                                                                       |
| Auth.js (`packages/admin/src/lib/auth.ts`) | Fournisseur `Credentials` seul                                                                                                                                                                     | Non : les inscrits ne sont pas des comptes                                                         |
| Page `donnees-personnelles`                | Couvre les données d'élus. Contact `rgpd@elupedia.fr` et recours CNIL présents. Ni responsable du traitement ni durée de conservation (voir l'en-tête du fichier)                                  | Oui : contact, droits, CNIL. À compléter (#663)                                                    |
| `docs/DATA-LICENSES.md`                    | Licences des sources de données                                                                                                                                                                    | Non : un traitement d'adresses n'est pas une source. Il lui faut sa propre fiche                   |
| Site Astro                                 | Sortie statique, adaptateur Vercel déjà en place                                                                                                                                                   | Les formulaires demandent des routes rendues à la demande [supposé]                                |
| Vercel Analytics                           | Activé sur le site                                                                                                                                                                                 | Les pages à jeton (confirmation, désinscription) ne doivent pas lui transmettre le jeton [supposé] |

## 2. Cadrage RGPD

### 2.1 Finalités et base légale

Trois envois, à séparer :

| Envoi                                        | Nature [supposé]                     | Base légale proposée                                       |
| -------------------------------------------- | ------------------------------------ | ---------------------------------------------------------- |
| E-mail de confirmation                       | Message de service                   | Démarche demandée par la personne, liée à son consentement |
| Alerte parrainages                           | Information demandée, sans promotion | Consentement                                               |
| Liste d'attente (annonce de l'offre payante) | Prospection commerciale              | Consentement                                               |

- La prospection par e-mail vers un particulier exige en principe un consentement préalable. En B2B, il n'est pas systématique sous conditions (lien avec l'activité, information, opposition facile). [vérifié, CNIL]
- La CNIL range dans la prospection un message qui promeut un service, même d'apparence informative. L'alerte parrainages ne doit donc contenir aucune mention de l'offre. [vérifié pour la règle, supposé pour l'application]
- Consentement libre, spécifique, éclairé, univoque : pas de case pré-cochée, pas de consentement groupé, preuve à conserver, retrait aussi simple que l'inscription. [vérifié, CNIL]
- Une case et un consentement par finalité, comme prévu par #658 et #662.

| Option              | Base légale                                                                                         | Effet                                                                                                      |
| ------------------- | --------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| **A (recommandée)** | Consentement pour l'alerte et la liste d'attente                                                    | Un seul régime, preuve simple, couvre l'exigence de prospection pour tous (particuliers et professionnels) |
| B                   | Consentement pour l'alerte, intérêt légitime pour les inscrits professionnels de la liste d'attente | Il faut savoir qui est professionnel : donnée en plus, preuve plus fragile                                 |

### 2.2 Double confirmation et désinscription

- La CNIL cite la confirmation par e-mail comme une façon de recueillir un consentement. Je n'ai lu aucune obligation générale de double confirmation. [vérifié] Elle reste recommandée : preuve, et protection contre l'inscription de l'adresse d'un tiers. [supposé]
- Le lien de confirmation doit mener à une page avec un bouton : des messageries ouvrent les liens toutes seules. La CNIL le recommande pour le consentement aux pixels. [secondaire]
- Désinscription : lien dans chaque e-mail, sans connexion. Ajouter les en-têtes `List-Unsubscribe` et `List-Unsubscribe-Post` (RFC 8058) ; Google les exige au-delà de 5 000 messages par jour. [vérifié pour le seuil]
- La désinscription en un clic est une requête `POST` venue d'un tiers : vérifier que la protection CSRF d'Astro ne la rejette pas. [supposé]
- Limiter le débit du formulaire et ne jamais dire si une adresse est déjà inscrite. [supposé]

### 2.3 Durée de conservation

Repère CNIL (référentiel « activités commerciales ») : prospection par e-mail, « jusqu'au retrait du consentement ou 3 ans à compter du dernier contact ». L'ouverture d'un e-mail n'est pas un contact ; un clic ou une demande en est un. Le référentiel est un repère, pas une obligation. [vérifié]

| Donnée                    | A (recommandée) : courte                                                                           | B : repère CNIL                                   | C : intermédiaire                              |
| ------------------------- | -------------------------------------------------------------------------------------------------- | ------------------------------------------------- | ---------------------------------------------- |
| Inscription non confirmée | 7 jours                                                                                            | 30 jours                                          | 14 jours                                       |
| Alerte parrainages        | Désinscription, ou 30 jours après le dernier envoi (liste officielle des candidats)                | Désinscription, ou 3 ans                          | Désinscription, ou fin de l'élection           |
| Liste d'attente           | Désinscription ; suppression si l'offre est abandonnée ; sinon 12 mois après l'annonce d'ouverture | Désinscription, ou 3 ans après le dernier contact | Désinscription, ou 24 mois après l'inscription |

Raison de A : l'alerte a une fin connue (#662), la liste d'attente dépend d'une décision attendue début avril 2027. Les durées des inscriptions non confirmées et les valeurs de A et C sont des propositions.

Après désinscription : garder le minimum nécessaire pour ne pas réécrire à la personne (liste d'opposition), 3 ans au moins selon la CNIL. [secondaire] Proposition : une empreinte de l'adresse, sans autre donnée. [supposé] Une suppression définitive demandée reste possible (#658).

### 2.4 Données minimales

| Donnée                                                                                                          | Statut                                            |
| --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| Adresse e-mail, type d'inscription, page d'origine                                                              | Nécessaires (#658)                                |
| Date de consentement, version du texte accepté, jeton (empreinte), date de confirmation, date de désinscription | Preuve ; la version du texte est à ajouter à #658 |
| Formule envisagée                                                                                               | Facultative                                       |
| Type d'organisation                                                                                             | Facultatif, à trancher                            |
| Nom, prénom, téléphone, adresse IP                                                                              | Ne pas demander ni stocker                        |

- La valeur « parti ou candidat » ou « élu ou collaborateur » du type d'organisation peut révéler une opinion politique (donnée sensible, article 9). [supposé] Recommandation : ne rien demander.
- L'alerte doit porter sur tous les candidats. Un abonnement par candidat révélerait une préférence politique. [supposé]

### 2.5 Information, sous-traitant, registre

- À afficher au formulaire ou en lien direct : identité et contact du responsable, finalités, base légale, caractère facultatif, destinataires et sous-traitants, durée, droits, recours CNIL. [vérifié, CNIL] L'identité du responsable du traitement n'est pas publiée aujourd'hui : à décider.
- Sous-traitants : le prestataire d'envoi, Neon (stockage), Vercel (formulaires ; ses journaux ne doivent pas contenir d'adresses).
- Registre : un traitement non occasionnel y figure même sous 250 salariés. [vérifié, CNIL] Aucun registre trouvé dans le dépôt. Fiche proposée (à tenir hors du dépôt ou dans `docs/`, sans aucune adresse) :

| Rubrique           | Contenu proposé                                                                                             |
| ------------------ | ----------------------------------------------------------------------------------------------------------- |
| Responsable        | À renseigner                                                                                                |
| Finalités          | Alerte à chaque publication des parrainages ; annonce de l'ouverture de l'offre payante                     |
| Personnes          | Visiteurs inscrits                                                                                          |
| Données            | Voir 2.4                                                                                                    |
| Destinataires      | Équipe du projet (admin), prestataire d'envoi, Neon, Vercel                                                 |
| Transferts hors UE | Selon le prestataire (section 3) ; Neon et Vercel à vérifier                                                |
| Durées             | Voir 2.3                                                                                                    |
| Sécurité           | Jetons stockés en empreinte, accès admin authentifié, clé d'envoi limitée, aucune adresse dans les journaux |

## 3. Prestataires

### 3.1 Comparaison

|                      | Brevo                                                                                                            | Scaleway TEM                                                                                                         | Resend                                                              |
| -------------------- | ---------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| Société              | Française                                                                                                        | Française                                                                                                            | Non vérifié (hébergement des données aux États-Unis)                |
| Données              | OVH (France), Google Cloud (Belgique) ; des sous-traitants américains (Cloudflare, Zendesk, etc.) [vérifié, DPA] | Stockées et traitées en France, sans sous-traitant dédié [vérifié]                                                   | États-Unis, sans option UE ; clauses contractuelles types [vérifié] |
| Types d'envoi        | Transactionnel et campagnes                                                                                      | **Transactionnel seul** ; lettres d'information et envois de masse interdits [vérifié]                               | Transactionnel et campagnes                                         |
| 1 000 e-mails/mois   | 0 € si 300 par jour au plus ; sinon 7 €                                                                          | environ 0,18 €                                                                                                       | 0 $ si 100 par jour au plus ; sinon 20 $                            |
| 10 000 e-mails/mois  | 14 € (12,67 € en annuel)                                                                                         | environ 2,43 €                                                                                                       | 20 $ (formule Pro, 50 000 inclus)                                   |
| Offre gratuite       | 300 e-mails par jour                                                                                             | 300 e-mails par mois                                                                                                 | 3 000 par mois, 100 par jour                                        |
| API                  | REST et SMTP, webhooks                                                                                           | REST et SMTP, webhooks (1 par domaine en formule Essential)                                                          | REST ; SMTP non vérifié                                             |
| Rebonds et plaintes  | Événements `soft_bounce`, `hard_bounce`, `spam`, `unsubscribed` [vérifié]                                        | Liste de blocage automatique sur boîte absente ou pleine : 1 semaine, 1 mois, puis sans limite [vérifié]             | Liste de suppression automatique (rebond, plainte) [vérifié]        |
| Désinscription       | En-tête ajouté par Brevo [secondaire] ; un clic RFC 8058 non vérifié                                             | À construire ; en-têtes libres via `additional_headers` (autorisation de `List-Unsubscribe` non vérifiée)            | À construire pour le transactionnel [vérifié]                       |
| Suivi des ouvertures | Pixel et suivi des liens mentionnés au DPA ; désactivation non vérifiée                                          | Aucun [vérifié]                                                                                                      | Désactivé par défaut [vérifié]                                      |
| Effacement           | Non vérifié                                                                                                      | Impossible d'effacer une adresse ou un journal d'envoi ; métadonnées gardées tant que le domaine est actif [vérifié] | Journaux 30 jours [vérifié]                                         |

Notes sur les prix :

- Brevo : page tarifs française, 31/12/2026. Starter à partir de 5 000 e-mails par mois, avec logo « Envoyé par Brevo » (retrait : 8,10 € par mois) et un quota de contacts (500 à 5 000 e-mails, 1 500 à 10 000). HT ou TTC non vérifié.
- Scaleway : 0,25 € les 1 000 e-mails (catalogue public) au-delà des 300 gratuits (documentation) ; montants calculés. Formule Scale à 80 € par mois inutile ici. Quota par défaut de 10 000 par mois, relevable. HT ou TTC non vérifié. La page tarifs a refusé la consultation (403).
- Resend : page tarifs, en dollars. Taxes non vérifiées.

Un envoi d'alerte part en rafale : c'est le plafond **quotidien** qui compte. 1 000 inscrits dépassent les paliers gratuits de Brevo et de Resend.

Mailjet, consulté rapidement (6 000 e-mails gratuits par mois, 200 par jour, payant dès 8,10 $ en annuel), n'est pas comparé : hébergement et clauses non vérifiés.

**Délivrabilité** : aucun chiffre indépendant et comparable lu. Elle dépend surtout du DNS, du taux de plaintes et de la qualité de la liste. Google demande un taux de spam sous 0,3 % et recommande sous 0,10 %. [vérifié]

### 3.2 Options

| Option                      | Pour                                                                                                      | Contre                                                                                                                                                      |
| --------------------------- | --------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **A (recommandée) : Brevo** | Un seul prestataire pour la confirmation, l'alerte et l'annonce de l'offre ; hébergement UE ; faible coût | Sous-traitants américains ; suivi des ouvertures à couper ; logo en Starter ; plateforme marketing plus large que le besoin                                 |
| B : Scaleway TEM            | Tout en France, aucun pistage, le moins cher                                                              | Interdit l'annonce de l'offre (prospection) ; l'alerte, envoi identique à toute la liste, est à la limite de sa politique anti-spam ; effacement impossible |
| C : Resend                  | API simple, suivi désactivé par défaut                                                                    | Données aux États-Unis ; plafond gratuit de 100 par jour                                                                                                    |

Raison de A : la liste d'attente finit par un envoi commercial, que Scaleway refuse ; Brevo reste dans l'UE, contrairement à Resend.

Condition avant de créer les enregistrements DNS (#657) : vérifier dans le compte que le suivi des ouvertures et des clics se désactive sur les envois utilisés. La CNIL (recommandation du 12/03/2026) exige un consentement pour certains usages des pixels et en exempte la mesure individuelle de la délivrabilité des courriels rattachés à un service demandé. [vérifié pour l'exemption, secondaire pour le consentement au taux d'ouverture] Si le suivi ne se coupe pas, revenir sur le choix.

Quel que soit le choix, garder la liste des inscrits et les désinscriptions dans la base du projet, et isoler l'envoi derrière une seule fonction : changer de prestataire reste possible.

## 4. DNS du domaine d'expédition

Relevé par `dig` le 31/12/2026 [vérifié] :

| Enregistrement | État de `elupedia.fr`                                                                       |
| -------------- | ------------------------------------------------------------------------------------------- |
| DNS            | OVH                                                                                         |
| MX             | `smtp.google.com`                                                                           |
| SPF            | `v=spf1 include:mx.ovh.com -all`                                                            |
| DKIM           | Rien au sélecteur `google._domainkey` ; autres sélecteurs non testables de façon exhaustive |
| DMARC          | Aucun                                                                                       |

Deux anomalies, indépendantes de M32 : les MX désignent Google alors que le SPF n'autorise qu'OVH (un envoi depuis Google avec ce domaine échoue au SPF) ; aucun DMARC. À confirmer par Mathieu : d'où partent les messages `@elupedia.fr` aujourd'hui.

À faire en #657 :

1. SPF : un seul enregistrement par nom, compléter avec l'inclusion fournie par le prestataire (et celle de Google si la messagerie y envoie).
2. DKIM : clés fournies par le prestataire.
3. DMARC : commencer à `p=none` avec une adresse de rapports, durcir après lecture des rapports.

| Adresse d'expédition [supposé]                                                                     | Effet                                               |
| -------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| **A (recommandée) : sous-domaine dédié**, par exemple `alerte@envoi.elupedia.fr`, nom « Élupedia » | Réputation et DNS séparés de la messagerie          |
| B : domaine principal, `alerte@elupedia.fr`                                                        | Plus lisible ; une plainte pèse sur tout le domaine |

Dans les deux cas, une adresse de réponse lue (par exemple `rgpd@elupedia.fr` pour les droits), pas de « noreply ».

## 5. Découpage des tickets suivants

Découpage confirmé, avec ces ajouts proposés (tickets non modifiés) :

| Ticket                         | Ajout proposé                                                                                                                                   |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| #657 (compte, DNS, clé)        | Vérifier la coupure du pistage ; accepter le DPA ; poser DMARC ; la clé sert aussi à l'envoi lancé depuis Dagu (`.env`), pas seulement à Vercel |
| #658 (schéma)                  | Version du texte de consentement ; jeton en empreinte ; purge des non confirmées et des durées dépassées ; liste d'opposition                   |
| #663 (RGPD)                    | Identité du responsable ; fiche de registre ; à livrer **avant** l'ouverture de #659 et #662                                                    |
| #662 (alerte)                  | Aucune mention de l'offre ; en-têtes de désinscription ; traitement des rebonds et plaintes                                                     |
| #659 (offres, liste d'attente) | Inscription, confirmation, désinscription                                                                                                       |
| #664 (admin)                   | Inchangé                                                                                                                                        |

Les inscriptions, confirmations et désinscriptions servent à #659 et #662 : les réaliser une fois, dans le premier des deux livré (#662, pour le recueil attendu fin janvier). Ordre : #657, #658, #663, #662, #659, #664.

## 6. Décisions à prendre (Mathieu)

1. Prestataire : **A** Brevo, B Scaleway, C Resend.
2. Base légale : **A** consentement partout, B intérêt légitime pour les professionnels.
3. Conservation : **A** courte, B 3 ans, C intermédiaire.
4. Type d'organisation : **A** ne rien demander, B le demander en facultatif.
5. Adresse d'expédition : **A** sous-domaine, B domaine principal ; nom affiché proposé « Élupedia ».
6. Responsable du traitement : quelle identité et quel contact publier.
7. Messagerie actuelle : confirmer d'où partent les e-mails `@elupedia.fr` (SPF et MX discordants).

## Sources

Consultées le 31/12/2026.

CNIL :

- Communications électroniques : https://www.cnil.fr/fr/communication-electronique-quelles-regles
- Consentement : https://www.cnil.fr/fr/les-bases-legales/consentement
- Référentiel activités commerciales : https://www.cnil.fr/sites/cnil/files/atoms/files/referentiel_traitements-donnees-caractere-personnel_gestion-activites-commerciales.pdf
- Registre : https://www.cnil.fr/fr/RGPD-le-registre-des-activites-de-traitement
- Information des personnes : https://www.cnil.fr/fr/conformite-rgpd-information-des-personnes-et-transparence
- Pixels de suivi : https://www.cnil.fr/fr/recommandation-pixel-suivi-courriels et https://www.cnil.fr/sites/default/files/2026-04/recommandation-pixels_de_suivi.pdf (PDF vu par la recherche seulement)

Brevo :

- Tarifs : https://www.brevo.com/fr/pricing/
- Conditions et DPA : https://www.brevo.com/legal/termsofuse/
- Webhooks : https://developers.brevo.com/docs/transactional-webhooks
- En-tête de désinscription (résumé de recherche) : https://help.brevo.com/hc/en-us/articles/19100260472850

Scaleway :

- FAQ, confidentialité, quotas, liste de blocage (dépôt public de la documentation) : https://github.com/scaleway/docs-content/tree/main/pages/transactional-email
- Politique anti-spam : https://tem.s3.fr-par.scw.cloud/antispam_policy.pdf
- Catalogue de prix : https://api.scaleway.com/product-catalog/v2alpha1/public-catalog/products

Resend :

- Tarifs : https://resend.com/pricing
- RGPD : https://resend.com/security/gdpr
- Suivi : https://resend.com/docs/dashboard/domains/tracking
- Suppressions : https://resend.com/docs/dashboard/emails/email-suppressions
- Désinscription : https://resend.com/docs/dashboard/emails/add-unsubscribe-to-transactional-emails

Autres :

- Mailjet, tarifs : https://www.mailjet.com/pricing/
- Google, exigences expéditeurs : https://support.google.com/a/answer/81126?hl=fr
