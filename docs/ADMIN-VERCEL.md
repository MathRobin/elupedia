# Admin : hébergement Vercel (admin.elupedia.fr)

## État au 2027-01-01 (à lire en premier)

- **L'admin tourne en local, pas sur Vercel.** Le service systemd `elupedia-admin` sert
  l'admin sur le port 3001, lié à `127.0.0.1` (`scripts/systemd/elupedia-admin.service`).
  Le DAG `redeploy-admin` le redéploie depuis `main`, sur lancement manuel
  (`docs/INGESTION-SCHEDULE.md`, « Admin en daemon »).
- **Le projet Vercel de l'admin est en pause depuis le 2026-12-22.** Constat HTTP du
  2027-01-01 : `admin.elupedia.fr` répond 503. La levée de la pause est une décision de
  Mathieu (`ETAT.md`).
- Ce document est donc une liste de ce qu'il faudrait pour une remise en service
  hébergée, pas une mise en place en cours. Côté Vercel, une seule action est utile
  sans attendre : arrêter le contrôle « Vercel » sur les PR (point B).
- Légende : `[x]` = vérifié dans le dépôt, preuve citée. `[ ]` = à faire, ou à confirmer
  par Mathieu dans un compte. Rien n'est coché sans preuve du dépôt.

## 1. Fait (vérifié dans le dépôt)

- [x] `packages/admin/vercel.json` : installation Yarn 4 depuis la racine, `buildCommand`
      `node scripts/next.mjs build --webpack`, `ignoreCommand` (build sauté si `packages/admin`,
      `shared`, `shorts`, `ingest`, `dagu-dags`, `yarn.lock` ou `package.json` racine n'ont pas
      changé). Commit `6d5fe964` (2026-11-11).
- [x] Même fichier, `git.deploymentEnabled: false` : plus de déploiement Git de ce projet
      pendant la pause. Commit `ea698347`, PR #730. Garde-fou : `tests/admin-vercel-git.test.js`.
      Ce réglage ne suffit pas à arrêter le contrôle « Vercel » (point B).
- [x] `packages/admin/next.config.ts` : racine de traçage = racine du monorepo,
      `dagu-dags/*.yaml` embarqués pour `/ingestions`, en-têtes `X-Robots-Tag: noindex, nofollow`,
      `X-Frame-Options: DENY`, `Referrer-Policy: same-origin` (commit `6d5fe964`). Ces en-têtes
      valent aussi en local.
- [x] `packages/admin/src/lib/runtime.ts` : `hasLocalMachine()`, lu de `VERCEL` ou de
      `ADMIN_LOCAL_MACHINE=0|1`. Les pages Ingestions et Vidéos, et la route des fichiers vidéo,
      se dégradent au lieu d'échouer (commit `6d5fe964`).
- [x] `.env.example` (racine du dépôt) : `AUTH_SECRET` et `ADMIN_LOCAL_MACHINE` documentés.
- [x] Admin locale : service `elupedia-admin` (`scripts/systemd/elupedia-admin.service`,
      `scripts/systemd/elupedia-admin.sudoers`), redéploiement par `scripts/admin-redeploy.sh` et
      `dagu-dags/redeploy-admin.yaml` (commits `858ee40f`, puis `3a707b35` pour la robustesse).
- [x] Pas de déploiement du site depuis Git : le site est déployé par le job `deploy` de la
      CI sur push vers `main` (`docs/ARCHITECTURE.md`, section Vercel). Le message du commit
      `ea698347` dit que le projet du site n'a pas de dépôt Git connecté ; ce réglage, lu dans
      la console, n'est pas vérifié.

## 2. Plus d'actualité

- « Créer un projet `elupedia-admin` relié au dépôt » : le projet existe, selon le message du
  commit `ea698347` (Root Directory `packages/admin`). Ses réglages ne sont pas vérifiés (point E).
- « Premier déploiement, vérifier les journaux de build » : le projet a déjà été déployé avant
  la pause (`ETAT.md` parle de changements fusionnés « pas en ligne »). Une remise en service
  est un redéploiement ; les journaux se vérifient à ce moment-là.
- « Continuer à lancer l'admin locale à la main (`yarn --cwd packages/admin start`) » :
  remplacé par le service systemd (section 1).
- « IP allowlist Neon » : impossible avec Vercel (IP dynamiques). À rouvrir seulement si une
  remise en service est décidée et qu'une restriction réseau est voulue.

## 3. À faire par Mathieu

Décisions :

- [ ] **A. Pause du projet.** Rester en pause, réactiver ou supprimer. `ETAT.md` la décrit
      comme une question de budget. Les points D à L ne valent que si la réactivation est décidée.
- [ ] **B. Contrôle « Vercel » sur les PR.** Dans la console, Settings puis Git, déconnecter le
      dépôt du projet `elupedia-admin`. `ETAT.md` signale que le contrôle est revenu sur #735
      malgré `deploymentEnabled: false` (cause non établie).
- [ ] **C. Machine locale.** Garder l'admin locale (service systemd) ou la remplacer par les
      commandes CLI (`yarn --cwd packages/shorts …`) pour les tâches qui ont besoin du disque.

Si la réactivation est décidée :

- [ ] **D. Dépôt.** Dans la PR de remise en service : retirer le bloc `git` de
      `packages/admin/vercel.json` (ou le remplacer par `"deploymentEnabled": { "main": true }`) et
      retirer ou adapter `tests/admin-vercel-git.test.js`, qui lit ce réglage.
- [ ] **E. Réglages du projet.** Production Branch `main`, Root Directory `packages/admin`,
      cocher « Include files outside the root directory in the Build Step » (le traçage part de la
      racine du monorepo), Framework Next.js (repris de `vercel.json`), version de Node alignée sur
      celle du site, région des fonctions la plus proche de la base Neon (ex. `fra1` pour
      `aws-eu-central-1`). Au premier redéploiement, vérifier les journaux de build (résolution des
      workspaces, `extensionAlias`). Pour le site, le même point est suivi dans
      `docs/KNOWN-ISSUES.md`, « Région des fonctions ».
- [ ] **F. Variables d'environnement (Production).** `DATABASE_URL` en chaîne poolée, idéalement
      avec un rôle dédié ; `AUTH_SECRET` neuf (`openssl rand -base64 32`), distinct de celui de la
      machine locale. Ne pas poser `ANTHROPIC_API_KEY`, `YOUTUBE_*`, `ELEVENLABS_*`,
      `SHORTS_OUTPUT_DIR`, `ELUPEDIA_REPO_ROOT` : ces variables servent aux fonctions locales,
      désactivées sur Vercel. Les valeurs ne vont jamais dans le dépôt.
- [ ] **G. Previews.** Décider si elles existent. Elles écrivent sur la même base que la
      production : soit pas de `DATABASE_URL` en Preview (l'admin ne démarre pas), soit une branche
      Neon dédiée.
- [ ] **H. Neon.** Créer un rôle `elupedia_admin` (lecture et écriture sur les tables métier,
      pas de DDL) plutôt que réutiliser le propriétaire. Vérifier la limite de connexions via
      l'endpoint poolé.
- [ ] **I. Domaine.** Ajouter `admin.elupedia.fr` au projet (Vercel → projet admin → Domains),
      puis vérifier le certificat TLS et `/login`. Côté DNS de `elupedia.fr`, si le CNAME `admin`
      ne pointe pas vers Vercel : `CNAME admin → cname.vercel-dns.com` (ou rien à faire si la zone
      est déjà gérée par Vercel). Le DNS résout aujourd'hui vers Vercel (vérifié le 2027-01-01),
      mais cela ne prouve pas le rattachement au projet. Vérifier aussi qu'aucune redirection générique du projet du site ne capte le
      sous-domaine. Le DNS de `elupedia.fr` ne porte pas de joker (vérifié le 2027-01-01).
- [ ] **J. Protection de déploiement.** Désactiver la Vercel Authentication sur la production
      (l'admin a sa propre connexion), la garder sur les previews.
- [ ] **K. Comptes.** `yarn --cwd packages/admin set-password <email>` pour chaque compte, mots
      de passe forts : l'admin devient joignable depuis Internet.
- [ ] **L. Limite de tentatives de connexion.** Aucune limite applicative dans
      `packages/admin/src` (vérifié). Règle Vercel Firewall : rate limit sur
      `POST /api/auth/callback/credentials`. Optionnel : restriction par IP ou par pays.
- [ ] **M. Indexation.** L'en-tête `X-Robots-Tag` est en place, mais l'absence d'indexation
      n'a pas été contrôlée en production. Un `robots.txt` avec `Disallow: /` est optionnel ;
      il n'existe pas dans le dépôt.

## 4. Non vérifiable depuis le dépôt

Les réglages de la console Vercel (Git, Root Directory, Framework, région, variables,
protections, domaine) et les rôles Neon ne sont pas lisibles depuis le dépôt. Aucun accès
n'a été tenté : les points E à I restent à confirmer par Mathieu. Le constat HTTP et DNS
du 2027-01-01 porte sur `admin.elupedia.fr` seulement.

## 5. Évolutions possibles (hors périmètre, non commencées)

- Rapports d'ingestion en base (table `ingest_runs`) plutôt qu'en fichiers, pour les voir sur
  l'admin hébergée. La table n'existe pas encore dans le dépôt.
- Fichiers des shorts sur un stockage objet (Vercel Blob ou R2) pour la lecture vidéo et la
  publication YouTube depuis l'admin hébergée. Aucun code de stockage objet dans le dépôt.
- File de tâches du pipeline (table `short_jobs`, consommée par la machine de rendu) au lieu du
  `spawn` local de `packages/admin/src/lib/shorts-jobs.ts`. La table n'existe pas encore.
- Ajouter `admin.elupedia.fr` au workflow CI (build de `packages/admin`) pour détecter les
  régressions avant déploiement. Aucun job admin dans `.github/workflows/ci.yml`.
