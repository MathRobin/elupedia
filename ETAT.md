# État du projet

Mémoire du chef de projet Claude Code. Lu au démarrage, mis à jour par `/cloture`. Fichier public : aucun secret, aucune donnée personnelle, aucun jugement sur un élu.

## Dernière mise à jour

- Date : 2026-12-19
- Session : requalification des 10 missions parlementaires (#535, décrets JORF), `source_url` obligatoire pour « information fausse » (#513), pages d'information du site (#523), lien « Décret de mission » (#536), silhouette pour tout élu sans photo (#542), objet de la mission (#546, lot 1)

## En cours

- #542 (portraits des membres du gouvernement) : lot 2 livré (silhouette neutre, PR #545 mergée). Le lot 3 (vrais portraits) attend l'autorisation écrite du Service d'information du Gouvernement ; la demande est à envoyer par Mathieu (ticket manuel #544).
- #546 (objet de la mission affiché sur la fiche) : lot 1 livré (colonne `mission_subject`, migration 0055, saisie dans l'admin, PR #547 et #548 mergées). Lot 2 : renseigner l'objet des 10 décrets déjà liés (textes à fournir par Mathieu, Légifrance refuse l'accès automatisé). Lot 3 : affichage sur la fiche publique.
- #504 : lots 1 et 2 mergés ; exécution en prod du script de correction des slugs encore à faire.
- Aucune PR ouverte.

## PR en attente de merge

- Aucune.

## Décisions

- Source de vérité des tickets : GitHub Project (Backlog, Ready, In Progress, In Review, Done).
- Une branche et une PR par ticket, pas de push direct sur `main`. Un seul agent écrit à la fois dans le worktree de session (garde-fou) : les tickets s'enchaînent.
- Ticket Done au merge de la PR quand elle le ferme ; une PR « Refs » laisse le ticket ouvert.
- Mission parlementaire (« en mission ») : mandat requalifié en `charge_de_mission` (`mission_validee`) sur la foi du décret individuel du JORF, lien conservé dans `mandate_corrections.source_url`. Plus aucune décision `information_fausse` en prod ; cette décision exige désormais un `source_url` (contrainte en base, #513).
- Légifrance et les sites des ministères refusent l'accès automatisé (blocage anti-bot, jamais contourné) : les textes des décrets sont collés à la main par Mathieu.
- Pages d'information du site : lieu de naissance masqué (JSON-LD compris), consentement via tarteaucitron à compléter (Vercel Analytics à brancher comme service, ticket #540), mention légale de l'éditeur et de l'hébergeur (#533 mergée).
- Portraits du gouvernement : pas de collecte automatisée sur info.gouv.fr ni sur les sites ministériels sans autorisation écrite (option b) ; silhouette neutre pour tout élu sans photo, sur toutes les surfaces (fiche, annuaire, page gouvernement, images de partage, embed, scrutins, commissions).
- Migrations en deux PR quand le code lit ou écrit la colonne (expand puis code) ; `drizzle.config.ts` pointe sur `schema/index.ts` (les fichiers de test du schéma faisaient échouer drizzle-kit).
- Branche Neon de dev recopiée depuis la prod le 2026-12-18.
- Exception ponctuelle : Mathieu a ordonné la fusion de #548 par le chef de projet ; la règle « Mathieu merge » reste la règle.

## Questions ouvertes

- Demande d'autorisation au SIG (#544) : non envoyée à ce jour.
- Valeurs de l'éditeur et de l'hébergeur de #533 : à confirmer après déploiement.
- Dates de deux décrets de mission différentes de celles de la base : à trancher par Mathieu, hors #535.
- Tickets #523 (pages d'information, valeurs Neon à confirmer) et #457 (page gouvernement, PR mergée) : encore In Review / In Progress alors que leurs PR sont mergées ; à passer en Done si Mathieu confirme.
- Rattachement des candidats aux législatives par nom + date de naissance (ticket rédigé, non créé).
- Source des résultats d'élections (#541) et consentement des tiers (#540) : en Backlog, à planifier.
- #537 (contrôle des 36 mandats / JORF) créé sans validation préalable : à garder ou fermer.
- Attribution Font Awesome (CC BY 4.0) absente de `docs/DATA-LICENSES.md` (site et admin).
- `docs/ADMIN-VERCEL.md` présente encore comme todolist une mise en place déjà faite.
