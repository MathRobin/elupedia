---
name: ci-duree
description: Mesure et réduit la durée et le coût de la CI GitHub Actions d'Elupedia (.github/workflows/ci.yml) sans affaiblir un seul contrôle. À lancer périodiquement ou sur demande (« la CI est lente », « optimiser la CI », « minutes Actions »). Mesure d'abord, propose ensuite ; toute modification du workflow passe par l'agent `devops` et une PR.
---

# Mesurer et réduire la durée de la CI

Un seul workflow : `.github/workflows/ci.yml`, trois jobs (`ci`, `Régression visuelle (Playwright)`, `Déploiement Vercel` sur `main` seulement). La suite visuelle complète tourne sur Dagu (`dagu-dags/visual-regression.yaml`), pas sur Actions. Le contrôle « Vercel » des PR vient du projet de l'admin, pas de ce workflow.

## 1. Mesurer avant de toucher

```bash
gh run list --repo MathRobin/elupedia --workflow CI --limit 30 --json databaseId,event,conclusion,createdAt,updatedAt
gh run view <id> --repo MathRobin/elupedia --json jobs
```

Relève, sur les 30 derniers runs, séparément pour `pull_request` et `push` :

- la durée médiane et la plus longue de chaque job ;
- la durée de chaque étape du job le plus long (`jobs[].steps[]` : `startedAt`, `completedAt`) ;
- le nombre de runs annulés (deux fusions rapprochées annulent le premier déploiement) et de runs relancés ;
- le total de minutes consommées sur la période.

Sans ces chiffres, pas de proposition.

## 2. Pistes, de la moins risquée à la plus risquée

1. **Installations.** Les trois jobs installent les dépendances chacun de leur côté : cache Yarn présent ou non sur chacun, `.yarn/cache` restauré ou non dans le conteneur Playwright.
2. **Travail refait.** `yarn test` enchaîne `vitest run` à la racine puis les tests de chaque workspace, l'un après l'autre : mesure ce que coûte chaque workspace et propose un découpage en jobs parallèles seulement si le gain dépasse le coût d'une installation de plus.
3. **Typecheck.** `tsc --build` : cache des `tsbuildinfo` entre runs.
4. **Déclenchement.** Une PR qui ne touche que `docs/`, `ETAT.md` ou `.claude/` n'a pas besoin de la régression visuelle : filtre par chemins, à condition que le contrôle reste « réussi » pour la protection de branche (job qui se termine tôt, pas job absent).
5. **Navigateur.** L'étape `playwright install chromium` ne télécharge rien quand le tag de l'image et la version de `@playwright/test` concordent : vérifie qu'ils concordent, et signale tout écart.
6. **Déploiement.** `vercel build` refait une installation et un build complets : durée, cache, et utilité de `npm install --global vercel@latest` à chaque run (version non épinglée).
7. **Minutes.** Ce qui peut quitter Actions pour Dagu sans perdre le contrôle sur les PR.

## 3. Interdits

- Retirer, sauter ou rendre facultatif `lint`, `format`, `typecheck`, `test`, la régression visuelle `@cle`, `db:check` ou `db:migrate` avant déploiement.
- `continue-on-error`, `|| true`, relances automatiques qui masquent un échec.
- Réduire la liste des tests `@cle` pour gagner du temps.
- Toucher aux secrets, à la protection de branche ou aux permissions du workflow.
- Modifier `ci.yml` soi-même hors d'un ticket : la modification est déléguée à l'agent `devops`, sur une branche et une PR.

## 4. Preuve d'un gain

Une optimisation n'est retenue que si la PR qui la porte montre, sur au moins trois runs : la durée avant, la durée après, et les mêmes contrôles exécutés (mêmes étapes, même nombre de tests passés). Un gain inférieur à 10 % ou à 15 secondes ne justifie pas de compliquer le workflow.

## 5. Résultat rendu

Un tableau des durées par job et par étape (médiane, maximum), le total de minutes, puis la liste des propositions classées par gain estimé, chacune avec son risque et ce qu'elle exige de vérifier. Les tickets sont rédigés, pas créés.

## 6. Mode planifié

Lancé sans interlocuteur : mesure seule (étape 1 et tableau de l'étape 5), aucune modification, aucun ticket créé, aucune question posée. Signale en premier toute dérive par rapport au relevé précédent s'il est fourni : durée médiane en hausse de plus de 20 %, taux d'échec ou d'annulation en hausse.
