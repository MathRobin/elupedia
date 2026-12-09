# État du projet

Mémoire du chef de projet Claude Code. Lu au démarrage, mis à jour par `/cloture`. Fichier public : aucun secret, aucune donnée personnelle, aucun jugement sur un élu.

## Dernière mise à jour

- Date : 2026-12-09
- Session : queue de modération (tri, liens publiés en icônes), dates de naissance masquées, ingestion RNE des conseillers municipaux, organisation agents

## En cours

- Rien de bloqué. Tickets M25T4 à M25T9 (#276 à #281) en In Review, sans PR trouvée (voir Questions ouvertes).

## PR en attente de merge

- [#414](https://github.com/MathRobin/elupedia/pull/414) : bump @astrojs/vercel 11.0.22 → 12.0.0 (Dependabot). Conflit (`DIRTY`), rebase demandé à Dependabot ; à relire après rebase, ou à fermer si le bump est reporté.

## Décisions

- Source de vérité des tickets : GitHub Project (Backlog, Ready, In Progress, In Review, Done).
- Une branche et une PR par ticket, pas de push direct sur `main`.
- Ticket Done automatiquement au merge de la PR.
- Branche Neon de dev créée le 2026-12-09 depuis la prod ; pas de recopie en cours de session.
- Dates de naissance masquées sur les fiches publiques (#436).
- Queue `/moderation` triée par prénom puis nom de l'élu, collation française (#439, #441, #443).
- Liens publiés d'un élu affichés en icônes Font Awesome brands dans la queue, colonne Plateforme avec tous les libellés (#444, #445, #446). Pas de prévisualisation dans un tiroir : la plupart des réseaux refusent l'affichage en cadre.
- Consigne « raisonnement » retirée des agents et d'`AGENTS.md`, journal de ticket sans raisonnement détaillé (#437).
- Lien HATVP : la fiche HATVP de l'élu reste le lien affiché. Le modèle d'URL par déclaration testé (`/interets/<uuid>/pdf`) répond 404 : pas retenu.

## Questions ouvertes

- Tickets M25T4 à M25T9 (#276 à #281) : statut In Review, mais aucune PR ouverte ni mergée ne les cite. Vérifier s'ils ont été livrés, ou les repasser en In Progress.
- Attribution Font Awesome (CC BY 4.0) absente de `docs/DATA-LICENSES.md` (site et admin).
