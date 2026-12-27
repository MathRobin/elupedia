---
name: doc-a-jour
description: Audit global de la documentation Elupedia contre le code (AGENTS.md, docs/, skills de source, en-têtes de fichiers, calendrier des DAG) pour repérer ce qui a vieilli. À lancer périodiquement ou sur demande (« la doc est-elle à jour », « audit de la doc »). Complète `verifier`, qui ne regarde que le diff d'un ticket.
---

# Vérifier que la documentation dit vrai

`verifier` contrôle que la doc suit le diff d'un ticket. Ce skill relit la documentation en entier contre le code, pour trouver ce qui a dérivé avec le temps. La règle : chaque affirmation vérifiable de la doc est confrontée au dépôt ; le code fait foi.

## 1. Contrôles mécaniques

Depuis la racine, en lecture seule :

1. **Commandes.** Chaque commande `yarn` citée dans `AGENTS.md`, `docs/` et `.claude/skills/` existe dans le `package.json` visé, avec les options citées (lis le parseur d'arguments du `main-*.ts`). Dans l'autre sens : chaque script `yarn` d'un workspace est documenté, ou listé comme non documenté.
2. **Calendrier.** Chaque `schedule` de `dagu-dags/*.yaml` correspond à `docs/INGESTION-SCHEDULE.md` (cron, UTC, étapes). Chaque DAG du dossier figure dans le document, et inversement.
3. **Structure.** L'arbre de `AGENTS.md` (« Structure du monorepo ») et la liste « Documentation » correspondent à `packages/` et à `docs/`.
4. **Chemins et symboles.** Chaque chemin de fichier, nom de table, de colonne, de fonction ou numéro de migration cité dans `docs/` existe (`git ls-files`, `grep`). Signale les numéros de ligne cités en dur : ils vieillissent, propose de les retirer.
5. **Sources et licences.** Chaque source lue par `packages/ingest/src/sources/` a son entrée dans `docs/DATA-LICENSES.md` et `docs/DOMAINS.md` ; chaque entrée de ces documents correspond à du code présent.
6. **Anomalies connues.** Pour chaque entrée de `docs/KNOWN-ISSUES.md` qui cite un ticket : son état (`gh issue view <n> --json state`). Un ticket fermé avec une entrée encore présente est à vérifier dans le code, puis à retirer ou à reformuler.
7. **Skills de source et agents.** Les commandes, fichiers et tables cités dans `.claude/skills/*/SKILL.md` et `.claude/agents/*.md` existent encore. La liste des agents de `CLAUDE.md` et de `.claude/commands/delegue.md` correspond à `.claude/agents/`.
8. **En-têtes.** Sur un échantillon de 30 fichiers source modifiés depuis 90 jours (`git log --since`), l'en-tête décrit encore le rôle, les appelants et les pièges réels. Fichier sans en-tête : signalé.

## 2. Contrôles de fond

- **Documents de mise en place** restés en liste de tâches alors que le travail est fait (exemple : `docs/ADMIN-VERCEL.md`).
- **Chiffres datés** (volumétries, nombres de fiches, durées) sans date : propose d'ajouter la date ou de retirer le chiffre.
- **Contradictions** entre deux documents sur le même sujet (base légale, licence, fréquence).
- **Pages publiques du site** qui décrivent le fonctionnement (`donnees-personnelles`, `mentions-legales`, `a-propos`) : chaque affirmation technique correspond au code (tiers chargés, durées de conservation, sources).
- **Garde-fous** : aucun secret ni chaîne de connexion dans la doc ; pas de nom de personne réelle dans un exemple quand un exemple fictif suffit ; `ETAT.md` sans donnée personnelle ni jugement sur un élu.

## 3. Ce que tu corriges, ce que tu rapportes

- Sur un ticket de documentation ouvert et délégué : corrige les écarts factuels simples (commande renommée, chemin déplacé, DAG manquant dans le calendrier). Une correction par constat, dans le document concerné.
- Rapporte sans corriger : tout écart où le code pourrait être en tort, toute contradiction sur une licence ou une base légale, toute entrée de `KNOWN-ISSUES.md` dont tu n'as pas prouvé la résolution. Ces points vont à Mathieu.
- Ne réécris pas un document pour le style. Ne modifie ni `CLAUDE.md`, ni les agents, ni les skills sans validation de Mathieu.

## 4. Résultat rendu

Un tableau : document, affirmation, constat dans le code (fichier et ligne), action (corrigé, à corriger, à trancher). Puis les documents relus en entier, ceux relus par sondage, et ce qui n'a pas pu être vérifié.

## 5. Mode planifié

Lancé sans interlocuteur : lecture seule stricte, aucune correction, aucun commit, aucun ticket créé, aucune question posée. Le tableau de l'étape 4 est le seul résultat, limité aux écarts constatés.
