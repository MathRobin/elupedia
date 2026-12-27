---
name: verifier
description: Vérification complète d'un ticket Elupedia avant revue ou PR (format, lint, typecheck, tests, e2e si le site change, migrations si le schéma change, documentation et en-têtes, garde-fous du projet). À lancer en fin de ticket, avant l'agent `revue` et avant de passer en In Review. Ne commit pas, ne pousse pas.
---

# Vérifier un ticket avant revue

Applique la section « Workflow d'un ticket » d'`AGENTS.md` (étape 5) sur le travail en cours. Tu corriges ce qui est de ton ressort, tu rapportes le reste tel quel. Aucun commit, aucun push : la livraison est une étape distincte.

## 1. Périmètre

`git status` et `git diff main...HEAD --stat` : liste les paquets touchés (`site`, `admin`, `ingest`, `shared`, `shorts`, `book`, `docs`, `.claude`). Les étapes 4 à 6 en dépendent.

## 2. Contrôles de base (toujours)

Dans cet ordre, depuis la racine :

```bash
yarn format:fix
yarn lint
yarn typecheck
yarn test
```

- `yarn test` lance `vitest run` à la racine, puis les tests de chaque workspace. Les tests racine (`tests/`) lisent le code source de pages et composants et vérifient des chaînes exactes : après tout renommage, un échec ici est attendu et se corrige dans le test ou dans le code.
- Ne jamais modifier un test pour le faire passer sans écrire la justification (hypothèse, cause) dans le résultat rendu.
- Un échec que tu ne corriges pas est rapporté avec la sortie de la commande, sans reformulation.

## 3. E2E (si le site change de comportement visible)

Concerne `packages/site` ou un composant partagé qu'il affiche. Le site doit tourner en dev sur le port 4321 (configuration `site-dev` de `.claude/launch.json`).

```bash
yarn test:e2e
```

Premier lancement après `yarn install` : `yarn workspace @elupedia/e2e exec playwright install chromium`. Une régression visuelle relève de l'agent `e2e-visuel` : ne pas régénérer les baselines sans demande explicite.

## 4. Migrations (si le schéma ou `packages/shared/src/schema/` change)

- Schéma changé : `yarn db:generate`, puis le `.sql`, le journal et le snapshot sont tous dans le diff.
- Aucun fichier de migration déjà appliqué n'est modifié. La nouvelle entrée du journal a un `when` supérieur à toutes les précédentes.
- `node scripts/check-migrations.mjs` (sans `--db`) contrôle journal, fichiers et snapshots sans toucher à la base.
- `yarn db:check` compare à `DATABASE_URL` en lecture seule. Le `.env` de la racine pointe vers la prod : affiche l'hôte avant de lancer, et ne le lance que sur la branche Neon de dev ou avec l'accord de Mathieu.
- Jamais `drizzle-kit push`. Jamais `yarn db:migrate` sans demande.

## 5. Documentation et en-têtes

- `docs/` est à jour si le diff touche une source, une table, une commande, un DAG ou un comportement visible : `DOMAINS.md`, `INGEST.md`, `INGESTION-SCHEDULE.md`, `ARCHITECTURE.md`, `DATA-LICENSES.md`.
- Une nouvelle commande `yarn` figure dans `AGENTS.md` (bloc « Commandes »).
- Chaque fichier source modifié a son commentaire d'en-tête à jour (rôle, source, appelants, pièges).
- Une anomalie corrigée par le ticket est retirée de `docs/KNOWN-ISSUES.md`.
- Un skill de source (`.claude/skills/`) dont la source ou les commandes ont changé est mis à jour.

## 6. Garde-fous du projet (lecture du diff)

Signale, sans corriger seul, toute occurrence de :

- clé, mot de passe ou chaîne de connexion écrits dans le dépôt, dans `ETAT.md` ou dans un test ;
- Python, ou un script d'ingestion hors TypeScript ;
- nouvelle source de données sans validation de Mathieu (licence, base légale RGPD, volumétrie, fréquence) ;
- classement, comparateur, notation d'élus, commentaires citoyens ;
- déclaration de patrimoine HATVP ou donnée d'un tiers (conjoint) ;
- `ETAT.md` avec information personnelle ou jugement sur un élu ;
- tables ou colonnes non en anglais snake_case ; commit prévu sur `main`.

## 7. Résultat rendu

Un tableau court, une ligne par contrôle : `format`, `lint`, `typecheck`, `test`, `e2e` (ou « sans objet »), `migrations` (ou « sans objet »), `docs et en-têtes`, `garde-fous`. Chaque ligne : OK, corrigé (quoi), ou échec (sortie exacte). Puis la liste des points ouverts et ce qui n'a pas pu être vérifié.

Conclure par l'une de ces phrases : « Prêt pour la revue (`revue`) » ou « Pas prêt : <points bloquants> ». Ne pas passer le ticket en In Review : c'est après la revue.
