---
description: Clôture de session — met à jour ETAT.md, résume la session, vérifie les statuts
---

Clôture la session Élupedia :

1. Mets à jour `ETAT.md` : date, en cours, PR en attente, décisions prises pendant la session, questions ouvertes. Pas de secret, pas de donnée personnelle, pas de jugement sur un élu.
2. Vérifie la cohérence des colonnes du GitHub Project : un ticket en In Review a une PR ouverte ; un ticket dont la PR est mergée est Done.
3. Liste les PR à merger, avec leur lien.
4. Pages publiques de suivi, en lecture seule : liste les PR fusionnées pendant la session qui changent un comportement visible du site et qui n'ont pas d'entrée dans `packages/site/src/pages/changelog.astro` ; compare la section « Feuille de route » de `packages/site/src/pages/a-propos.astro` aux milestones ouvertes du GitHub Project (promesse non tenue, jalon absent). Propose les entrées ou corrections à Mathieu, en langage clair, sans jugement sur un élu et sans annoncer ce qui n'est pas en ligne. Ne modifie aucune de ces deux pages sans sa décision.
5. Ménage : supprime les copies de travail des agents (`.claude/worktrees/agent-*`) dont le travail est déjà dans `origin/main`, sans modification en attente et sans programme qui les utilise : `git worktree remove` sans `--force`, puis `git branch -d` pour leur branche locale. Supprime les `node_modules` des copies d'agents terminés que tu gardes. Ne touche pas aux copies des sessions de Mathieu. Signale ce qui reste et pourquoi, avec l'espace disque libre.
6. Résume la session en conversation : fait, en cours, bloquant. Cinq lignes maximum.
7. Commit `ETAT.md` seul sur la branche de travail si Mathieu le demande. Ne pousse pas sur `main`.
