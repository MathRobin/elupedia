---
name: tests-instables
description: Repère et stabilise les tests instables d'Elupedia (Vitest dans chaque workspace et à la racine, Playwright dans packages/e2e) - tests qui échouent une fois sur plusieurs, sous charge ou selon l'ordre. À lancer quand un test passe à la relance, quand la CI échoue sans changement de code, ou périodiquement. Corrige la cause, ne masque jamais l'échec.
---

# Repérer et stabiliser les tests instables

Un test instable échoue sans que le code ait changé. Il coûte des relances et habitue à ignorer le rouge. La règle : on trouve la cause et on la corrige ; on ne masque pas.

## 1. Repérer

1. **Historique de la CI.**

   ```bash
   gh run list --repo MathRobin/elupedia --workflow CI --status failure --limit 30 --json databaseId,headSha,event,createdAt
   gh run view <id> --repo MathRobin/elupedia --log-failed
   ```

   Un test qui échoue sur un commit puis passe sur le même commit relancé, ou sur `main` sans changement lié, est suspect. Note le fichier, le test et le message.

2. **Répétition locale.** La suite complète trois fois de suite (`yarn test`), puis chaque fichier suspect dix fois, seul :

   ```bash
   for i in $(seq 1 10); do yarn workspace @elupedia/ingest vitest run src/utils/zip.test.ts || echo "ECHEC $i"; done
   ```

   Un test qui échoue dans la suite complète mais jamais seul dépend de la charge ou de l'ordre. Un test qui échoue seul est instable par lui-même.

3. **Liste connue.** `docs/KNOWN-ISSUES.md` et les questions ouvertes d'`ETAT.md`. Cas déjà observés : délai de 5 s dépassé sous charge dans `packages/ingest` (`utils/zip.test.ts`, `upsert/mayors.test.ts`, `utils/paged-select.test.ts` avec 510 000 lignes) ; `tests/drizzle-setup.test.js` ; e2e qui dépendent du contenu de la base de dev.

## 2. Classer la cause

- **Charge** : le test fait un travail lourd (compression, centaines de milliers de lignes) et dépasse le délai par défaut de Vitest (5 s) quand tous les workspaces tournent ensemble.
- **Temps** : `Date.now()`, date du jour, fuseau horaire, minuit, changement de mois ou d'année.
- **Ordre et état partagé** : variable de module, fichier temporaire au nom fixe, variable d'environnement modifiée sans restauration, simulation non réinitialisée.
- **Réseau** : appel réel à une source ou à un service tiers.
- **Données** : test e2e lié à une fiche ou à un compte précis de la base de dev, qui change à chaque recopie depuis la prod.
- **Rendu** : capture visuelle sensible à une police, une animation, une image externe.

## 3. Corriger, dans cet ordre de préférence

1. **Réduire le travail du test** : jeu de données plus petit qui prouve la même chose, génération paresseuse, test de la fonction pure plutôt que du pipeline entier.
2. **Rendre le test déterministe** : horloge simulée, fichiers temporaires uniques, restauration de l'environnement après chaque test, aucune dépendance à l'ordre.
3. **Couper le réseau** : source simulée par un fichier d'exemple du dépôt.
4. **Découpler des données** : test e2e conditionnel sur une variable `E2E_*_SLUG` avec `test.skip` explicite quand elle manque, ou assertion sur une propriété stable plutôt que sur une valeur.
5. **En dernier recours, un délai par test** : `it('…', fn, 20_000)` sur le seul test lourd, avec un commentaire qui dit pourquoi le travail ne peut pas être réduit. Jamais de délai global relevé.

Les tests e2e et les captures relèvent de l'agent `e2e-visuel` ; un test unitaire relève de l'agent du paquet (`data`, `front`, `admin`).

## 4. Interdits

- `.skip`, `.todo` ou suppression d'un test pour faire passer la suite.
- Relances automatiques (`retry`) pour masquer l'instabilité ; affaiblir une assertion ; élargir un seuil de régression visuelle.
- Régénérer une capture sans avoir regardé la différence et sans demande explicite.
- Modifier un test sans écrire la cause dans le compte rendu.

## 5. Preuve

Un test est déclaré stabilisé quand il passe dix fois seul et trois fois dans la suite complète, et que la vérification qu'il porte n'a pas diminué (mêmes cas, mêmes assertions). Donne les sorties.

## 6. Résultat rendu

Un tableau : test, fréquence d'échec constatée (n sur m), cause classée, correction faite ou proposée, preuve. Puis les tests suspects non reproduits, et ce qui n'a pas pu être lancé (e2e sans site en dev, base de dev absente). Retire de `docs/KNOWN-ISSUES.md` ce qui est corrigé.

## 7. Mode planifié

Lancé sans interlocuteur : étapes 1 et 2 seulement, aucune modification, aucun ticket créé, aucune question posée. Les e2e ne sont lancés que si le site et la base de dev sont disponibles dans l'environnement ; sinon, dis-le. Le résultat est le tableau de l'étape 6, limité aux tests suspects.
