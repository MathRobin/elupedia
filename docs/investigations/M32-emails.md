# M32T2 : collecte d'adresses e-mail et prestataire d'envoi

Investigation du ticket #656. Aucun code, aucun compte créé, aucun devis demandé, aucun e-mail envoyé. Vérifications faites le 31/12/2026.

Légende : **[vérifié]** lu à la source (URL en fin de rapport) ; **[secondaire]** lu dans un résumé de recherche web ou un site tiers ; **[supposé]** analyse ou proposition non vérifiée ; **non vérifié** information non lue.

Pour Mailjet, les pages ont été lues via un outil de lecture qui renvoie un résumé produit par un modèle, et non le texte brut. Les citations M1 à M8 ont été relues en lecture directe par la revue le 31/12/2026 et retrouvées. Les points Mailjet sans citation sont marqués non vérifié.

Le rapport ne vaut pas avis juridique.

## 1. L'existant dans le dépôt

| Élément                                    | Constat                                                                                                                                                                                                                                                                                                               | Réutilisable                                                                                       |
| ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `EMAIL_SERVER`, `EMAIL_FROM`, `nodemailer` | Introduits pour un lien magique dans l'admin, retirés par le commit `fe04c29` (connexion par mot de passe). `EMAIL_SERVER` et `EMAIL_FROM` absents des fichiers suivis. `nodemailer` retiré des dépendances directes ; reste dans `yarn.lock` (transitive). Variables d'environnement Vercel et `.env` non consultées | Non. Aucun envoi à reprendre                                                                       |
| Auth.js (`packages/admin/src/lib/auth.ts`) | Fournisseur `Credentials` seul                                                                                                                                                                                                                                                                                        | Non : les inscrits ne sont pas des comptes                                                         |
| Page `donnees-personnelles`                | Couvre les données d'élus. Contact `rgpd@elupedia.fr` et recours CNIL présents. Ni responsable du traitement ni durée de conservation (voir l'en-tête du fichier)                                                                                                                                                     | Oui : contact, droits, CNIL. À compléter (#663)                                                    |
| `docs/DATA-LICENSES.md`                    | Licences des sources de données                                                                                                                                                                                                                                                                                       | Non : un traitement d'adresses n'est pas une source. Il lui faut sa propre fiche                   |
| Site Astro                                 | Sortie statique, adaptateur Vercel déjà en place                                                                                                                                                                                                                                                                      | Les formulaires demandent des routes rendues à la demande [supposé]                                |
| Vercel Analytics                           | Activé sur le site                                                                                                                                                                                                                                                                                                    | Les pages à jeton (confirmation, désinscription) ne doivent pas lui transmettre le jeton [supposé] |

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

Raison de A : la liste d'attente finit par un envoi commercial, que Scaleway refuse ; Brevo héberge dans l'UE, contrairement à Resend ; pour Mailjet, le pays d'hébergement n'est pas vérifié. L'argument décisif contre Scaleway est cette interdiction, pas l'effacement : celui de Brevo n'est pas vérifié non plus. La recommandation ne repose pas sur le prix, et reste conditionnée aux points non vérifiés de Brevo (pistage, effacement, désinscription en un clic).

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

| Rubrique           | Contenu proposé                                                                                                                                                                                                                                        |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Responsable        | À renseigner                                                                                                                                                                                                                                           |
| Finalités          | Alerte à chaque publication des parrainages ; annonce de l'ouverture de l'offre payante                                                                                                                                                                |
| Personnes          | Visiteurs inscrits                                                                                                                                                                                                                                     |
| Données            | Selon le prestataire retenu : Brevo, France et Belgique puis sous-traitants américains [vérifié, B2] ; Scaleway, France [vérifié, S2] ; Resend, États-Unis [vérifié, R1] ; Mailjet, « États-Unis ou Europe » au choix, pays non précisés [vérifié, M3] |
| Destinataires      | Équipe du projet (admin), prestataire d'envoi, Neon, Vercel                                                                                                                                                                                            |
| Transferts hors UE | Selon le prestataire (section 3) ; Neon et Vercel à vérifier                                                                                                                                                                                           |
| Durées             | Voir 2.3                                                                                                                                                                                                                                               |
| Sécurité           | Jetons stockés en empreinte, accès admin authentifié, clé d'envoi limitée, aucune adresse dans les journaux                                                                                                                                            |

## 3. Prestataires

### 3.1 Comparaison

|                      | Brevo                                                                                                                                                                                          | Scaleway TEM                                                                                                                                                  | Resend                                                                      | Mailjet                                                                                                                                                                                                                            |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Société              | Française [vérifié, B1]                                                                                                                                                                        | Française [vérifié, S1]                                                                                                                                       | Non vérifié                                                                 | Appartient à Sinch [secondaire, M1] ; « Mailjet SAS », droit français, est une des entités contractantes possibles [vérifié, M2] ; siège non vérifié                                                                               |
| Données              | OVH (France), Google Cloud (Belgique) ; des sous-traitants américains (Cloudflare, Zendesk, etc.) [vérifié, DPA]                                                                               | Stockées et traitées en France, sans sous-traitant dédié [vérifié]                                                                                            | États-Unis, sans option UE ; clauses contractuelles types [vérifié]         | Hébergement « throughout the United States or Europe », selon la région choisie, pays non précisés [vérifié, M3] ; sous-traitants (Google Cloud, AWS, Rackspace, Stripe), pays non indiqués [vérifié, M3] ; DPA non lu             |
| Types d'envoi        | Transactionnel et campagnes [vérifié, B3]                                                                                                                                                      | **Transactionnel seul** ; lettres d'information et envois de masse à faire ailleurs [vérifié, S3]                                                             | Transactionnel et campagnes [vérifié, R2]                                   | Usage « commercial et professionnel » autorisé par les conditions [vérifié, M4] ; règles de consentement dans la politique d'usage acceptable, non lue (page absente) ; transactionnel et marketing sur un même compte non vérifié |
| 1 000 e-mails/mois   | 0 € : dans l'offre gratuite, 300 par jour au plus [vérifié, B4] ; premier palier payant à 5 000 e-mails/mois, 7 € [lu en EUR dans un navigateur le 31/12/2026, non reproduit par la revue, B5] | environ 0,18 € (calculé, S4)                                                                                                                                  | 0 $ (offre gratuite, 100 par jour) ; au-delà, 20 $ [vérifié, R3]            | 0 € en principe : 6 000 par mois, mais 200 par jour au plus [vérifié, M5] ; 1 000 envoyés en une rafale dépassent le plafond quotidien                                                                                             |
| 10 000 e-mails/mois  | 14 € (12,67 € en annuel) [lu en EUR dans un navigateur le 31/12/2026, non reproduit par la revue, B5]                                                                                          | environ 2,43 € (calculé, S4)                                                                                                                                  | 20 $ (formule Pro, 50 000 inclus) [vérifié, R3]                             | Palier immédiatement supérieur, Essential : 15 000 par mois, 17,10 $ HT par mois en facturation annuelle, en dollars (EUR non lu) [vérifié, M5]                                                                                    |
| Offre gratuite       | 300 e-mails par jour [vérifié, B4]                                                                                                                                                             | 300 e-mails par mois [vérifié, S4]                                                                                                                            | 3 000 par mois, 100 par jour [vérifié, R3]                                  | 6 000 e-mails par mois, 200 par jour [vérifié, M5]                                                                                                                                                                                 |
| API                  | REST, SMTP, webhooks [vérifié, B3]                                                                                                                                                             | REST, SMTP [vérifié, S5] ; webhooks, 1 par domaine en formule Essential [vérifié, S5]                                                                         | API ; SMTP et webhooks non vérifiés                                         | API d'envoi, SMTP Relay et webhooks [vérifié, M5, M7]                                                                                                                                                                              |
| Rebonds et plaintes  | Événements `soft_bounce`, `hard_bounce`, `spam`, `unsubscribed` [vérifié, B6]                                                                                                                  | Blocage automatique sur boîte absente ou pleine : 1 semaine, 1 mois, puis sans limite [vérifié, S6] ; plaintes non vérifié                                    | Liste de suppression (rebond, plainte) [vérifié, R4]                        | Événements `bounce`, `spam`, `blocked` ; la page ne distingue pas rebond définitif et temporaire [vérifié, M7] ; suppression automatique non lue                                                                                   |
| Désinscription       | En-tête ajouté par Brevo [secondaire] ; un clic RFC 8058 non vérifié                                                                                                                           | Gestion côté projet et en-tête `List-Unsubscribe` non vérifiés                                                                                                | À construire pour le transactionnel [vérifié, R5]                           | Événement `unsub` existant [vérifié, M7] ; page de désinscription personnalisée (« Custom unsubscribe page », Essential) [vérifié, M5] ; en-tête `List-Unsubscribe` et un clic RFC 8058 non vérifiés                               |
| Suivi des ouvertures | Pixel et suivi des liens mentionnés [vérifié, B7] ; désactivation non vérifiée                                                                                                                 | Aucun pixel, aucun suivi des clics [vérifié, S7]                                                                                                              | Désactivé par défaut [vérifié, R6]                                          | Libellés « Basic Statistics » et « Email Tracking » (gratuite), « Anonymous Tracking » (Starter) [vérifié, M5] ; désactivation non vérifiée [non vérifié]                                                                          |
| Effacement           | Non vérifié                                                                                                                                                                                    | Pas d'effacement d'une adresse ou d'un journal pour l'instant ; métadonnées gardées tant que le domaine est actif, réduction annoncée pour 2027 [vérifié, S8] | Données gardées 30 jours [vérifié, R3] ; effacement sur demande non vérifié | Effacement d'un contact par API : anonymisation immédiate, suppression des données sous 30 jours ; historique d'engagement mentionné, listes et journaux non précisés [vérifié, M8]                                                |
| Logo imposé          | Logo « Envoyé par Brevo » en Starter, retrait à 8,10 € par mois [vérifié, B5]                                                                                                                  | Non vérifié                                                                                                                                                   | Non vérifié                                                                 | Non vérifié : la mention « No Mailjet logo » n'apparaît que dans la formule Essential ; les formules gratuite et Starter en portent peut-être un [supposé]                                                                         |

Notes sur les prix :

- Brevo : https://www.brevo.com/fr/pricing/, lue le 31/12/2026 dans un navigateur, devise affichée EUR (7,00 € en mensuel pour 5 000 e-mails, 14,00 € pour 10 000, 12,67 € en annuel). La même adresse peut être servie en dollars (Starter 9 $, constaté à la relecture) : montant à confirmer à l'inscription. Aucun palier payant à 1 000 e-mails par mois : ce volume tient dans l'offre gratuite s'il ne dépasse pas 300 par jour. Starter affiche le logo « Envoyé par Brevo » (retrait : 8,10 € par mois) et un quota de contacts (500 à 5 000 e-mails, 1 500 à 10 000). HT ou TTC non vérifié.
- Scaleway : 0,25 € les 1 000 e-mails (catalogue public) au-delà des 300 gratuits (documentation) ; montants calculés. Formule Scale à 80 € par mois inutile ici. Quota par défaut de 10 000 par mois, relevable. HT ou TTC non vérifié. La page tarifs a refusé la consultation (403).
- Resend : page tarifs, en dollars. Taxes non vérifiées.
- Mailjet : tarifs affichés en dollars par défaut (EUR et GBP proposés, montants non lus). Seuls les montants annuels sont lus : Starter, 8 000 e-mails, 8,10 $ ; Essential, 15 000 e-mails, 17,10 $. La FAQ indique que les prix ne comprennent pas la TVA (« do not include VAT »), donc HT. Starter : « No daily sending limit ». Le tarif par tranche de 1 000 e-mails renvoie à un article non lu. [vérifié, M5]

Un envoi d'alerte part en rafale : c'est le plafond **quotidien** qui compte. 1 000 inscrits dépassent les paliers gratuits de Brevo, de Mailjet (200 par jour) et de Resend. Dans les formules gratuites, le plafond quotidien est de 300 pour Brevo, 200 pour Mailjet et 100 pour Resend ; Scaleway ne fixe qu'un plafond mensuel (300).

#### Citations à l'appui du tableau

| Réf. | Source (section « Sources »)                                    | Phrase lue                                                                                                                                                                                                                                                                                                                                                                                                         |
| ---- | --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| B1   | Brevo, conditions                                               | « registered office at 9-17, rue Salneuve 75017 Paris »                                                                                                                                                                                                                                                                                                                                                            |
| B2   | Brevo, DPA, annexe 2                                            | « OVH Hosting France France » ; « Google Cloud Platform (GCP) Hosting France Belgium » ; « Cloudflare Content Delivery Network & WAF USA »                                                                                                                                                                                                                                                                         |
| B3   | Brevo, tarifs                                                   | « y compris les API RESTful, SMTP, les outbound webhooks » ; « Campagnes e-mail, SMS et messages transactionnels »                                                                                                                                                                                                                                                                                                 |
| B4   | Brevo, tarifs, onglet Gratuit                                   | « 300 emails/jour » ; « Offre gratuite 0,00 €/mois »                                                                                                                                                                                                                                                                                                                                                               |
| B5   | Brevo, tarifs, calculateur                                      | « 5k emails/mois […] 7,00 € avec facturation mensuelle » ; « 10k emails/mois […] 14,00 € avec facturation mensuelle » (lu en EUR dans un navigateur le 31/12/2026, non reproduit par la revue)                                                                                                                                                                                                                     |
| B6   | Brevo, webhooks                                                 | valeurs `soft_bounce`, `hard_bounce`, `spam`, `unsubscribed`                                                                                                                                                                                                                                                                                                                                                       |
| B7   | Brevo, DPA, annexe 1                                            | « ratio of openings and clicks collected by pixel tracking and URL tracking »                                                                                                                                                                                                                                                                                                                                      |
| S1   | Scaleway, politique anti-spam                                   | « Scaleway SAS, BP 438, 75366 Paris »                                                                                                                                                                                                                                                                                                                                                                              |
| S2   | Scaleway, confidentialité TEM, §4                               | « stored and processed in France » ; « does not use any dedicated subprocessor »                                                                                                                                                                                                                                                                                                                                   |
| S3   | Scaleway, politique anti-spam                                   | « marketing emails such as a newsletter, or mass mailings, you must use other solutions »                                                                                                                                                                                                                                                                                                                          |
| S4   | Scaleway, FAQ et catalogue                                      | « free tier of 300 emails per month » ; « 0.00025€ per email »                                                                                                                                                                                                                                                                                                                                                     |
| S5   | Scaleway, FAQ                                                   | « send your emails via the API or SMTP » ; « a single webhook per domain »                                                                                                                                                                                                                                                                                                                                         |
| S6   | Scaleway, listes de blocage                                     | « automatically blocked when a mailbox does not exist, or is full »                                                                                                                                                                                                                                                                                                                                                |
| S7   | Scaleway, confidentialité TEM, §2                               | « does not add tracking pixels, rewrite links, track clicks »                                                                                                                                                                                                                                                                                                                                                      |
| S8   | Scaleway, confidentialité TEM, §3                               | « You cannot currently delete specific email records, recipient addresses, or logs »                                                                                                                                                                                                                                                                                                                               |
| R1   | Resend, RGPD                                                    | « there is no setting today that moves stored data to the EU »                                                                                                                                                                                                                                                                                                                                                     |
| R2   | Resend, tarifs et suppressions                                  | formules « transactional » et « marketing » ; « transactional and Broadcast emails »                                                                                                                                                                                                                                                                                                                               |
| R3   | Resend, tarifs                                                  | « limited to 100 emails per day » ; « 30-day data retention » ; « Pro, $20/mo, 50,000 »                                                                                                                                                                                                                                                                                                                            |
| R4   | Resend, suppressions                                            | « permanently rejected the email » ; « marked your email as spam »                                                                                                                                                                                                                                                                                                                                                 |
| R5   | Resend, désinscription                                          | « Resend doesn't manage contact lists for transactional emails. »                                                                                                                                                                                                                                                                                                                                                  |
| R6   | Resend, suivi                                                   | « Open and click tracking is disabled by default for all domains. »                                                                                                                                                                                                                                                                                                                                                |
| M1   | Sinch, page d'accueil (pied de page)                            | Mailjet listé parmi les produits du groupe, avec Mailgun et Email on Acid. Aucune phrase d'acquisition trouvée ; siège non affiché                                                                                                                                                                                                                                                                                 |
| M2   | Mailjet, conditions, clause 15.1 ; politique de confidentialité | Entités contractantes possibles dont « Mailjet SAS » (droit français, tribunaux de Paris) ; la politique de confidentialité désigne « Sinch AB (publ) or any of its subsidiaries »                                                                                                                                                                                                                                 |
| M3   | Mailjet, politique de confidentialité                           | « Your platform will be hosted from their data centers throughout the United States or Europe » ; « the European Standard Contractual Clauses cover the transfers » ; sous-traitants sans pays                                                                                                                                                                                                                     |
| M4   | Mailjet, conditions, clause 3.1                                 | « You may use the Services for commercial and professional purposes only »                                                                                                                                                                                                                                                                                                                                         |
| M5   | Mailjet, tarifs                                                 | « 6,000 emails/month » ; « 200 emails per day » ; « No daily sending limit » (Starter) ; Starter 8 000 e-mails à 8,10 $ en annuel ; Essential 15 000 e-mails à 17,10 $ ; « do not include VAT » (FAQ) ; « No Mailjet logo » (Essential) ; « APIs », « SMTP Relay », « Webhooks » ; « Basic Statistics », « Email Tracking » (gratuite), « Anonymous Tracking » (Starter) ; « Custom unsubscribe page » (Essential) |
| M6   | Mailjet, authentification                                       | sous-comptes : « separate your mailings across different API keys »                                                                                                                                                                                                                                                                                                                                                |
| M7   | Mailjet, webhooks, vue d'ensemble                               | « The supported events are open, click, bounce, spam, blocked, unsub and sent. » ; pas de distinction rebond définitif et temporaire                                                                                                                                                                                                                                                                               |
| M8   | Mailjet, effacement RGPD par contact                            | « Contact details are immediately anonymized and all records will be deleted after 30 days. » ; « email tracking history and other engagement data »                                                                                                                                                                                                                                                               |

Les citations M1 à M8 ont été relues en lecture directe par la revue le 31/12/2026 (requête avec en-tête de navigateur) et retrouvées. Elles restent lues via l'outil de lecture pour le reste du rapport : les points Mailjet non cités sont marqués non vérifié.

La confidentialité TEM de Scaleway (page datée « validation 2026-12-24 ») a été lue dans le dépôt public de la documentation ; la version du site a refusé la consultation (403). La FAQ est moins précise : traitement « entirely within the European Union », aucun sous-traitant hors UE pour ce service, et de rares partenaires américains ou canadiens pour l'ensemble des services.

**Délivrabilité** : aucun chiffre indépendant et comparable lu. Elle dépend surtout du DNS, du taux de plaintes et de la qualité de la liste. Google demande un taux de spam sous 0,3 % et recommande sous 0,10 %. [vérifié]

### 3.2 Options

| Option                      | Pour                                                                                                                                                                  | Contre                                                                                                                                                                                    |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **A (recommandée) : Brevo** | Un seul prestataire pour la confirmation, l'alerte et l'annonce de l'offre ; hébergement France et Belgique documenté ; plafond gratuit de 300 par jour ; faible coût | Sous-traitants américains ; suivi des ouvertures à couper ; logo en Starter ; plateforme marketing plus large que le besoin                                                               |
| B : Scaleway TEM            | Tout en France, aucun pistage, le moins cher                                                                                                                          | Interdit l'annonce de l'offre (prospection) ; l'alerte, envoi identique à toute la liste, est à la limite de sa politique anti-spam [supposé] ; pas d'effacement des journaux d'envoi     |
| C : Resend                  | API simple, suivi désactivé par défaut                                                                                                                                | Données aux États-Unis ; plafond gratuit de 100 par jour                                                                                                                                  |
| D : Mailjet                 | Connu de Mathieu (prise en main) ; 6 000 e-mails gratuits par mois ; usage commercial autorisé ; effacement d'un contact documenté                                    | Pays d'hébergement non précisé (« États-Unis ou Europe ») ; sous-traitants sans pays indiqués ; plafond gratuit de 200 par jour ; suivi, désinscription et logo non vérifiés ; DPA non lu |

Brevo ou Mailjet, sur les faits vérifiés :

- Ce qui départage : l'hébergement. Brevo documente une France et une Belgique (DPA, annexe 2) ; Mailjet annonce « États-Unis ou Europe » selon la région, sans pays. Pour une liste d'élus, un hébergement UE affirmé est le point le plus solide de Brevo.
- Ce qui départage aussi : le plafond quotidien des formules gratuites, 300 pour Brevo contre 200 pour Mailjet. Un envoi d'alerte en rafale tient donc mieux chez Brevo en gratuit. En payant, Mailjet n'a pas de plafond quotidien affiché (« No daily sending limit », Starter et Essential) ; le plafond quotidien payant de Brevo n'a pas été vérifié. Cet avantage ne vaut donc que pour la formule gratuite.
- Ce qui ne départage pas : usage commercial autorisé sur les deux ; webhooks d'événements sur les deux ; un clic RFC 8058 non vérifié chez les deux, et en-tête non vérifié chez Mailjet (Brevo l'ajoute, [secondaire]) ; suivi des ouvertures à couper non vérifié chez Mailjet, comme chez Brevo.
- Le fait que Mathieu connaisse Mailjet est un argument recevable : prise en main et maîtrise de l'outil. Ce n'est pas un fait technique, et il ne compte pas dans la comparaison ci-dessus.

Recommandation : **Brevo** (option A). Motif : principal point vérifié qui sépare les deux, l'hébergement documenté en France et Belgique ; le plafond quotidien gratuit plus élevé est un second argument, limité à la formule gratuite. Ce qui tient encore : Mailjet n'a pas d'hébergement UE vérifié, pas de DPA lu. Ce qui ne tient plus : l'écart de plafond en payant, puisque Mailjet n'en affiche aucun et que Brevo n'a pas été lu. Si le DPA Sinch confirme un hébergement UE pour le compte, les deux deviennent proches et le choix relève de Mathieu (prise en main). Si Mathieu préfère Mailjet pour la prise en main, il faut avant #657 : lire le DPA Sinch et y trouver le pays d'hébergement du compte, lire la politique d'usage acceptable (non lue), et vérifier dans le compte la coupure du suivi, l'en-tête `List-Unsubscribe` et la séparation transactionnel/marketing. Sans ces réponses, Mailjet n'est pas recommandé.

Raison de A : la liste d'attente finit par un envoi commercial, que Scaleway refuse ; Brevo reste dans l'UE, contrairement à Resend.

Condition avant de créer les enregistrements DNS (#657) : vérifier dans le compte que le suivi des ouvertures et des clics se désactive sur les envois utilisés. La CNIL (recommandation du 12/03/2026) exige un consentement pour certains usages des pixels et en exempte la mesure individuelle de la délivrabilité des courriels rattachés à un service demandé. [vérifié pour l'exemption, secondaire pour le consentement au taux d'ouverture] Si le suivi ne se coupe pas, revenir sur le choix. La condition vaut pour tout prestataire retenu.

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

1. Prestataire : **A** Brevo, B Scaleway, C Resend, D Mailjet. Recommandation : A.
2. Base légale : **A** consentement partout, B intérêt légitime pour les professionnels.
3. Conservation : **A** courte, B 3 ans, C intermédiaire.
4. Type d'organisation : **A** ne rien demander, B le demander en facultatif.
5. Adresse d'expédition : **A** sous-domaine, B domaine principal ; nom affiché proposé « Élupedia ».
6. Responsable du traitement : quelle identité et quel contact publier.
7. Messagerie actuelle : confirmer d'où partent les e-mails `@elupedia.fr` (SPF et MX discordants).

## Non vérifié sur Mailjet

- Pays et siège de la société (Mailjet SAS, Sinch) : non lus. Page des mentions légales absente (404).
- DPA et liste des sous-traitants par pays : non lus.
- Politique d'usage acceptable (règles de consentement, de liste et de désinscription) : non lue, page absente (404). Les conditions autorisent seulement l'usage « commercial et professionnel ».
- En-tête `List-Unsubscribe` et un clic RFC 8058 : non vérifiés.
- Désactivation du suivi des ouvertures et des clics : non vérifiée.
- Transactionnel et marketing sur un même compte : non vérifiés (les sous-comptes séparent les clés, pas les règles).
- Logo imposé en formule gratuite ou Starter : non vérifié.
- Prix en euros et taxes : non lus (dollars seulement).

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

- Confidentialité TEM : https://github.com/scaleway/docs-content/blob/main/pages/transactional-email/reference-content/data-privacy.mdx
- FAQ : https://github.com/scaleway/docs-content/blob/main/pages/transactional-email/faq.mdx
- Listes de blocage : https://github.com/scaleway/docs-content/blob/main/pages/transactional-email/how-to/manage-blocklists.mdx
- Quotas : https://github.com/scaleway/docs-content/blob/main/pages/transactional-email/reference-content/tem-capabilities-and-limits.mdx
- Politique anti-spam : https://tem.s3.fr-par.scw.cloud/antispam_policy.pdf
- Catalogue de prix : https://api.scaleway.com/product-catalog/v2alpha1/public-catalog/products

Resend :

- Tarifs : https://resend.com/pricing
- RGPD : https://resend.com/security/gdpr
- Suivi : https://resend.com/docs/dashboard/domains/tracking
- Suppressions : https://resend.com/docs/dashboard/emails/email-suppressions
- Désinscription : https://resend.com/docs/dashboard/emails/add-unsubscribe-to-transactional-emails

Mailjet et Sinch (pages publiques, lues via l'outil de lecture) :

- Tarifs : https://www.mailjet.com/pricing/
- Confidentialité : https://www.mailjet.com/privacy-policy/
- Conditions : https://www.mailjet.com/terms/
- Effacement RGPD par contact : https://dev.mailjet.com/docs/email-api/contact-management/gdpr-delete-contacts
- Webhooks : https://dev.mailjet.com/docs/email-api/webhooks/webhooks-overview
- Authentification et sous-comptes : https://dev.mailjet.com/docs/email-api/email-api-overview/authentication
- RGPD (sans réponse sur hébergement, sous-traitants, effacement) : https://www.mailjet.com/gdpr/
- Sinch, accueil : https://www.sinch.com/
- Absentes (404) : https://www.mailjet.com/legal/, https://www.mailjet.com/terms-of-service/, https://www.mailjet.com/acceptable-use-policy/, https://www.mailjet.com/legal-notice/, https://dev.mailjet.com/email/guides/event-tracking/ (suivi des ouvertures et clics non trouvé dans la documentation lue)

Autres :

- Google, exigences expéditeurs : https://support.google.com/a/answer/81126?hl=fr
</content>
