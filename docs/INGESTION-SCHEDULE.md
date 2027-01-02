# Calendrier d'ingestion (Dagu)

Chaque pipeline d'ingestion a son propre DAG dans `dagu-dags/ingest-*.yaml`,
avec son propre `schedule` cron. Dagu tourne en local via systemd, sur un dépôt
déjà cloné (pas de checkout distant).

## Brancher Dagu sur le dépôt (poste local)

Dagu tourne via `systemd` (`dagu.service`, `dagu start-all`, `DAGU_HOME=/var/lib/dagu`,
UI sur `http://127.0.0.1:8080`). Par défaut il ne sert que ses DAGs d'exemple : il faut
le pointer sur `dagu-dags/` et lui donner le répertoire de travail et les secrets.

```yaml
# /var/lib/dagu/config.yaml (à créer)
dags_dir: /usr/airporting/elupedia/dagu-dags
tz: UTC # fuseau par défaut des crons ; `ingest-votes` le surcharge (CRON_TZ)
auth:
  mode: none # UI servie sur 127.0.0.1 uniquement ; sinon créer un compte via /setup
```

```yaml
# /var/lib/dagu/base.yaml (hérité par tous les DAGs ; le fichier existe, tout y est commenté)
working_dir: /usr/airporting/elupedia # les étapes commencent par `bash scripts/dagu-git-pull.sh` (synchronisation git), puis `yarn --cwd packages/ingest …`
dotenv: /usr/airporting/elupedia/.env # DATABASE_URL, MAPS_S3_*, AWS_*, clés API référencées par ${…}
catchup_window: '' # sinon tout cron manqué dans les 6 h est rejoué au redémarrage
```

Puis `sudo systemctl restart dagu`, et vérifier avec `DAGU_HOME=/var/lib/dagu dagu ls`
(tous les DAGs du dépôt doivent apparaître). **Ce redémarrage ne concerne que la configuration**
(`config.yaml`, `base.yaml`) : l'ajout d'un DAG n'en demande pas, le scheduler relit
`dags_dir` de lui-même — vérifié le 04/12/2026 avec `collect-shorts-stats.yaml`, arrivé
dans le dossier par l'étape git-pull d'un autre DAG quatre heures après le démarrage du
service, aussitôt listé avec son cron par `curl 127.0.0.1:8080/api/v1/dags?limit=50` et
exécuté sans erreur une fois mis en file. `dagu ls` peut afficher plus de DAGs que le
dépôt n'en contient : `dags_dir` est un dossier, pas la liste des fichiers suivis par
git, et il peut recevoir des liens vers d'autres projets. Lancement manuel : `scripts/trigger-dag.sh ingest-photos` (met un run en file via
`dagu enqueue`, exécuté par le scheduler avec le même environnement que les runs planifiés ;
`--list` liste les DAGs) — c'est aussi ce que fait le bouton « Lancer » de `/ingestions` dans
l'admin (admins, machine d'ingestion) — ou `DAGU_HOME=/var/lib/dagu dagu start
ingest-photos` en direct ; suivi : `dagu status ingest-photos`, `journalctl -u dagu -f`, logs par
étape dans `/var/lib/dagu/logs/dags/<nom>/`. Le checkout `/usr/airporting/elupedia` doit
rester sur `main` et propre (chaque DAG commence par la synchronisation avec `origin/main`).
Cette synchronisation est l'étape `git-pull` de chaque DAG : `command: bash scripts/dagu-git-pull.sh`
(script unique du dépôt, pas de copie par DAG). Elle prend `flock /tmp/elupedia-git-pull.lock`,
fait `git fetch --no-write-fetch-head origin main` (sans écrire `.git/FETCH_HEAD` : deux fetchs
concurrents, ex. `publish-shorts` et `ingest-press-maires` à 15:00, échouaient avec « Impossible
de rebaser sur de multiples branches »), puis `git merge --ff-only origin/main`.

Fichiers suivis modifiés localement (ticket #490, option A) : un fichier identique à
`origin/main` (dans l'arbre et l'index) est restauré depuis HEAD, puis le fast-forward le met à
jour, sans perte. Tout autre fichier modifié arrête l'étape en code 1, sans rien changer, et le
message nomme les fichiers (`git diff -- <fichier>` pour voir le changement). Pas de
`git reset --hard` ni de `git stash`. Un checkout hors `main`, un historique divergent ou un
fichier non suivi qui bloquerait le fast-forward arrêtent aussi l'étape, avec le motif.
Hors option A stricte : un fichier non suivi, présent localement et ajouté par `origin/main`, bloque
le fast-forward sans être restauré ni supprimé ; l'étape échoue en le nommant.

Cause observée le 15/12 : `next dev` lancé depuis `packages/admin` dans ce checkout réécrit le
bloc « nextjs-agent-upgrade » de `packages/admin/AGENTS.md` au démarrage. Tant que le serveur de
dev tourne dans `/usr/airporting/elupedia`, le fichier peut redevenir modifié ; le lancer depuis un
autre worktree évite le problème.

**Règle : le serveur de dev admin (`yarn --cwd packages/admin dev`) ne tourne jamais dans le
checkout de Dagu.** Il tourne dans un worktree dédié (`.claude/worktrees/admin-dev`, détaché sur
`origin/main`), avec un lien symbolique `.env` vers le `.env` du checkout de Dagu (jamais une copie).
Décision (Mathieu, ticket #490, option B) : `experimental.agentUpgrade: false` est écarté
volontairement ; `packages/admin/next.config.ts` n'est pas modifié. Restauration manuelle d'un fichier différent :
`git -C /usr/airporting/elupedia checkout -- <fichier>` (à décider par Mathieu, jamais par un DAG).

Convention des fichiers : `name` est le slug du fichier (Dagu 2 n'accepte que
`[A-Za-z0-9._-]`), le libellé lisible est dans `description` (affiché par l'admin).

## Admin en daemon (redéploiement sur lancement manuel)

L'admin tourne en service systemd `elupedia-admin` (`next start`, build de production,
port 3001) depuis le checkout de Dagu `/usr/airporting/elupedia`. Le DAG
`dagu-dags/redeploy-admin.yaml` n'a pas de `schedule` : il ne part jamais seul. Un commit
de `main` n'est donc déployé sur l'admin que lorsqu'on lance le DAG à la main, et ce
lancement sert de validation. Il enchaîne `git-pull`, `corepack enable`
puis `scripts/admin-redeploy.sh` : le script compare `HEAD` au dernier commit déployé
(`.admin-deploy/deployed`, ignoré par git). Sans changement sous `packages/admin`, `shared`,
`shorts`, `ingest`, `dagu-dags`, `yarn.lock` ou `package.json` (mêmes chemins que
l'`ignoreCommand` de `packages/admin/vercel.json`), il note le commit et s'arrête. Sinon :
`yarn install --immutable`, build, `sudo -n systemctl restart elupedia-admin`, contrôle du service (30 essais espacés de 2 s, les
trois contrôles dans le même essai) : unité active (`systemctl is-active`), port 3001 tenu par un
processus de l'unité (MainPID ou descendant, lu par `ss -Hltnp` et `ps`, sans sudo), puis `/login`
qui répond. Tous les listeners du port (IPv4 et IPv6, par exemple `[::1]:3001`) doivent appartenir
à l'unité, et il en faut au moins un. Un autre processus sur le port (un `next` lancé à la main)
fait échouer le déploiement, même si `/login` répond. Avant le build, `packages/admin/.next` est
sauvegardé (sans son cache, dans `.admin-deploy/next-prev.tar`) : Next le vide au début d'un build.

Lancer le déploiement (la validation, à chaque fois qu'on veut un commit de `main` sur l'admin) :

- depuis l'interface Dagu (`http://127.0.0.1:8080`, DAG `redeploy-admin`) ;
- `scripts/trigger-dag.sh redeploy-admin` (mise en file, même chemin que les autres DAG) ;
- bouton « Lancer » de `/ingestions` dans l'admin : la page lit tous les `dagu-dags/*.yaml`
  (pas de liste fermée), `redeploy-admin` y apparaît avec la planification « manuel ». Le
  bouton n'apparaît que pour un admin, sur la machine locale (là où les rapports sont lisibles).

Savoir qu'un commit de `main` attend d'être déployé (lecture seule, aucun outil dédié) :

```bash
cd /usr/airporting/elupedia
git fetch -q origin main
cat .admin-deploy/deployed          # dernier commit déployé
git rev-parse origin/main           # tête de main
cat .admin-deploy/failed 2>/dev/null  # commit dont le déploiement a échoué, s'il existe
```

Si les deux SHA diffèrent, des commits attendent. Un commit qui ne touche aucun chemin de
l'admin (voir la liste plus haut) est noté sans rebuild au prochain lancement. Pour savoir si
un rebuild est prévu : `git diff --quiet <deployed> origin/main -- packages/admin packages/shared packages/shorts packages/ingest dagu-dags yarn.lock package.json`
(code 1 = des chemins de l'admin changent).

Sans cron, deux conséquences à garder en tête. Un déploiement interrompu (timeout du DAG, voir
plus bas) reste en l'état jusqu'au lancement manuel suivant : le service tourne alors sur la
version chargée en mémoire, mais un redémarrage de l'unité entre-temps (reboot compris)
démarrerait sur un `.next` partiel. Et un commit déjà publié sur `main` ne rejoint l'admin
qu'au lancement suivant, pas avant.

Dépendances du contrôle : `ss` (paquet iproute2) et `ps` doivent être dans le PATH du DAG. `ss -p`
ne donne le PID que des processus du même utilisateur (ici `mathkr`) : un listener sans PID visible
fait échouer le contrôle avec « port tenu par un processus sans PID visible ». Le message
« aucun processus à l'écoute » ne sort que si `ss` répond sans listener ; un `ss` absent ou en
erreur donne « ss a échoué », et un `ps` en échec ou un processus disparu donne « filiation du
processus N illisible ». Dans les trois cas le contrôle échoue (il est retenté à l'essai suivant).

- **Échec** du build, du redémarrage ou du contrôle : le commit est noté dans
  `.admin-deploy/failed` (pas de rebuild en boucle), l'ancien `.next` est restauré, le service
  est redémarré sur l'ancienne version et le DAG reste en échec jusqu'au prochain commit sur `main`
  (chaque lancement sort en erreur sans build d'ici là).
- **INT ou TERM reçu par le script** (arrêt de la machine, signal envoyé au seul script) : le build, qui tourne en arrière-plan, est tué aussitôt, puis même
  restauration, sans noter d'échec ; le lancement suivant retente.
- **Timeout du DAG** (`timeout_sec: 1200`) : Dagu 2.18.1 tue le groupe de processus d'emblée, sans
  signal que le script puisse intercepter (constaté sur un DAG d'essai) : aucune restauration sur
  le moment, et `.next` peut rester partiel jusqu'au lancement suivant, qui restaure la sauvegarde
  avant toute autre chose et relance le service. Sans cron, la restauration ne vient qu'avec ce
  lancement : après un timeout, relancer le DAG sans attendre. Au bout de
  trois tentatives interrompues sur le même commit (`.admin-deploy/attempts`, un par lancement),
  le commit est noté en échec : plus de build pour ce commit tant qu'un nouveau commit n'arrive pas
  sur `main`.
- **Passage tué juste après la note du commit** (avant la suppression de la sauvegarde) : le
  lancement suivant reconnaît la sauvegarde périmée (`attempts` = `deployed`) et la supprime sans
  toucher au `.next` neuf.
- **Sauvegarde illisible** : l'archive est extraite à part avant de toucher à `.next` ; le `.next`
  présent sur le disque (build du passage interrompu, partiel ou complet) n'est donc pas remplacé.
  Le script sort en erreur sans supprimer l'archive et sans redémarrer le service, qui tourne
  toujours sur la version chargée en mémoire (ou sur le build du disque s'il a déjà été relancé).
  Le DAG reste en échec à chaque lancement tant que l'archive est là. À la main : supprimer
  `.admin-deploy/next-prev.tar`, puis `yarn --cwd packages/admin build` et
  `sudo systemctl restart elupedia-admin` (l'archive doit partir avant : sinon le lancement suivant
  la prendrait pour une sauvegarde et écraserait le `.next` reconstruit).
- **Sauvegarde impossible** (disque plein) : l'archive est écrite dans un fichier temporaire puis
  renommée ; en cas d'échec, aucun build n'est lancé et `.next` reste intact.
- **Copie `next-ecarte` laissée par un lancement précédent** (mise en place de la sauvegarde
  échouée) : jamais supprimée. Elle est renommée en `.admin-deploy/next-ecarte.<horodatage>` et le
  lancement l'affiche. À nettoyer à la main une fois l'état vérifié.
- **Premier déploiement** (aucun `.next`) : rien à sauvegarder ; un build interrompu laisse un
  `.next` partiel et rien n'est redémarré.

Un verrou (`flock`) évite deux lancements simultanés (double clic sur « Lancer », deux
déclenchements) : un second lancement pendant un build sort en code 0 sans rien faire. Il n'est
pas hérité par `yarn`. Pendant le build, l'ancienne version sert encore les requêtes sur un
`.next` en cours de réécriture : quelques erreurs sont possibles pendant environ une minute.

Mise en place (une fois, à faire par Mathieu : `sudo` requis) :

```bash
yarn --cwd packages/admin build   # premier build, avant d'activer le service
# vérifier d'abord le chemin de node (ExecStart) : `which node`
sudo cp scripts/systemd/elupedia-admin.service /etc/systemd/system/
sudo install -m 0440 scripts/systemd/elupedia-admin.sudoers /etc/sudoers.d/elupedia-admin
sudo visudo -c
sudo systemctl daemon-reload && sudo systemctl enable --now elupedia-admin
```

Le chemin de `node` est en dur dans l'unité (nvm, version précise) : le mettre à jour dans
`/etc/systemd/system/elupedia-admin.service` après chaque montée de version de Node, puis
`sudo systemctl daemon-reload && sudo systemctl restart elupedia-admin`.

Réinstallation de l'unité après une modification de `scripts/systemd/elupedia-admin.service`
(action manuelle de Mathieu, `sudo` requis, à ne pas lancer par le DAG) :

```bash
sudo cp scripts/systemd/elupedia-admin.service /etc/systemd/system/
sudo systemctl daemon-reload && sudo systemctl restart elupedia-admin
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:3001/api/auth/session   # attendu : 200
```

L'unité pose `AUTH_TRUST_HOST=true` (sans lui, Auth.js répond « Server error » sur
`http://localhost:3001` : `UntrustedHost` dans `journalctl -u elupedia-admin`). Le `.env` n'a pas
besoin de cette variable pour le local.

Le port 3001 doit être libre : arrêter avant tout `next dev` ou autre `next start`. Le `.env`
de la racine fournit `DATABASE_URL` (prod) et `AUTH_SECRET`. L'unité lance `next start` avec
`--hostname 127.0.0.1` : l'admin n'est joignable que depuis la machine. Un accès distant passe par
un proxy local, qui exige alors `AUTH_URL` dans le `.env` (voir plus haut ; `AUTH_TRUST_HOST`
est déjà posé par l'unité).
Après une modification de l'unité (ajout de `--hostname`), recopier le fichier dans
`/etc/systemd/system/` puis `sudo systemctl daemon-reload && sudo systemctl restart elupedia-admin`
(action manuelle de Mathieu, `sudo` requis). Le DAG ne recopie pas `scripts/systemd/` : un
changement de fichier d'unité ne prend effet qu'après cette recopie, le `daemon-reload` et le
redémarrage. Tant que ce n'est pas fait, l'unité en place peut encore lancer `next` sans
`--hostname` (Next écoute alors sur toutes les interfaces, pas seulement sur la boucle locale).
Suivi : `journalctl -u elupedia-admin -f`,
`dagu status redeploy-admin`. Le serveur de dev (`yarn --cwd packages/admin dev`) reste
interdit dans ce checkout (voir la règle plus haut) : seul `next start` y tourne.

## Principes

- **Une seule base Postgres (Neon), un seul compute** (2 CU max, auto-suspend 5 min) :
  deux ingestions lourdes qui tournent en même temps se marchent dessus (contention,
  ralentissement, risque de race condition sur `officials`/`mandates`). Les créneaux
  ci-dessous sont espacés pour qu'un job soit terminé avant que le suivant démarre,
  avec une marge.
- **Pas plus souvent que nécessaire** : la fréquence suit le rythme réel de mise à
  jour de la source (ex. RNE maires = trimestriel → `ingest:maires` tous les 5 jours
  est déjà large), pas un rythme arbitraire.
- **Exclus du cron** (one-shot ou maintenance manuelle, voir `docs/DOMAINS.md`) :
  `ingest:parrainages`, `ingest:rip` (élection présidentielle, figé après coup),
  le DAG `ingest-parrainages-2027` (écrit mais sans `schedule` : à activer par Mathieu
  une fois l'adresse 2027 publiée, cf. `docs/DOMAINS.md`, « Présidentielle 2027 »),
  `dedupe:committees` (outil de maintenance à lancer en `--dry-run` avant d'appliquer),
  `ingest:an:partial` (variante manuelle de `ingest:an`), l'étape `campaign-accounts`
  du pipeline générique (CNCCFP — publié une fois par cycle électoral, pas de rythme
  récurrent pertinent ; à relancer manuellement quand un nouveau cycle est publié).
- **Une étape en erreur fait échouer le DAG** (#763). Chaque commande d'ingestion
  (`yarn --cwd packages/ingest …`) passe par `scripts/dagu-step.sh <nom> <commande>` : le
  wrapper note le code de sortie dans `packages/ingest/.dagu-steps/<DAG_RUN_ID>`, puis sort avec
  ce code. L'étape a `continue_on: failure`, donc les étapes suivantes tournent (autres sources
  du même DAG, `rebuild-site`) ; Dagu seul passerait « partiellement réussi ». L'étape finale
  `verdict` (`yarn --cwd packages/ingest dagu:verdict <noms des étapes wrappées>`, voir
  `utils/dagu-steps.ts`) tourne après toutes les étapes terminales et sort en 1 si une étape
  nommée a un code non nul ou n'a rien noté : le run est alors en échec dans Dagu. Le fichier de
  suivi n'est pas supprimé à la lecture : un retry Dagu (même `DAG_RUN_ID`, seules les étapes
  échouées sont rejouées) doit retrouver les codes déjà notés. Le verdict purge au passage les
  fichiers de plus de 7 jours (runs interrompus avant le verdict).
  - Dans chaque main, le code de sortie vient de `exitCodeFor(results)` (`run-helpers.ts`) : une
    source en erreur (`StepResult.error`) fait sortir en 1, après l'écriture du rapport. Les
    mains qui comptent des erreurs par ligne (`ingest:decorations`, `ingest:madada`) sortent en 1
    dès qu'une erreur est comptée. `ingest:parrainages` sort en 1 dès qu'une élection est en erreur.
    `ingest:press` et `ingest:press:maires` sortent en 1 seulement quand tous les élus du périmètre
    (ou du lot) sont en erreur (`allFailedError`, `run-helpers.ts`).
  - Étapes qui restent dures (pas de `continue_on`) : `git-pull`, `enable-corepack`,
    `install-dependencies`. Leur échec arrête tout le run, sans `verdict`, et le DAG est en échec.
  - Exception : `merge-duplicate-officials` (recensement, `continue_on` déjà posé) est hors du
    verdict. Son échec laisse le DAG en « partiellement réussi » : point à trancher (voir
    `docs/KNOWN-ISSUES.md`).
  - Rapports : `writeChangeReport` ajoute `runId` (DAG_RUN_ID). `rebuild:site` ignore un rapport
    dont le `runId` n'est pas celui du run en cours : un main qui plante avant d'écrire ne laisse pas
    passer le rapport de la passe précédente. Hors Dagu, la clé est `manuel`, et tout rapport compte.
  - Vérification du comportement Dagu 2.18.1 (DAG factices, DAGU_HOME temporaire, 01/01/2027) :
    ingestion en échec → rebuild exécuté, verdict en échec, statut `Failed` ; git-pull en échec →
    tout abandonné, statut `Failed` ; tout réussi → `Succeeded`. Un `continue_on` posé sur la
    seule étape suivante n'est pas suffisant (l'étape est abandonnée).
- **Rebuild du site en fin de DAG** : chaque `ingest-*.yaml` se termine par l'étape
  `rebuild-site` (sauf `ingest-group-directories`, sans rebuild, voir plus bas ; `yarn --cwd packages/ingest rebuild:site --report …`), qui lance le
  workflow GitHub `.github/workflows/rebuild-site.yml` (dispatch sur `main`) si un
  rapport de run signale des changements, au plus une fois par 20 min (une demande plus
  rapprochée reste en attente, voir « Reprise du rebuild » plus bas). Le workflow
  contrôle le schéma (`yarn db:check`, lecture seule), puis reconstruit et déploie la
  production (`vercel build --prod`, `vercel deploy --prebuilt --prod`) ; le projet
  Vercel n'est pas connecté à Git. Il n'applique aucune migration : elles restent dans
  le job `deploy` de `ci.yml`, sur push vers `main`, qui n'est pas modifié.
  L'appel passe par l'API GitHub avec le jeton `GITHUB_REBUILD_TOKEN` du `.env` de la
  machine Dagu. Jeton : fine-grained, limité à ce dépôt, permission « Actions : écriture »
  et rien d'autre. Un échec de l'API (401, 404, 422…) ou du réseau fait sortir
  `rebuild:site` en code 1, comme l'échec HTTP de l'ancien Deploy Hook ; l'ingestion
  reste réussie (étape séparée).

  **Ordre de transition** (dans cet ordre) :
  1. Fusionner `rebuild-site.yml` sur `main` : un `workflow_dispatch` n'existe que sur la
     branche par défaut, sinon l'API répond 404.
  2. Poser `GITHUB_REBUILD_TOKEN` dans le `.env` de la machine Dagu.
  3. Lancer un dispatch manuel de contrôle (Actions → « Rebuild du site » → Run workflow,
     sur `main`) et vérifier le déploiement.

  Tant que l'étape 2 manque, le site n'est plus reconstruit après ingestion : l'étape
  `rebuild-site` n'émet qu'un avertissement (`no_token`), sans échec.

## Créneau haute fréquence — toutes les 5h (00:00, 05:00, 10:00, 15:00, 20:00 UTC)

- `ingest:press:maires` — lot de 1500 élus (tous mandats) triés par date de dernière
  vérification presse croissante (voir `officials.press_checked_at`). Sur ~34 800
  maires, un cycle complet prend 24 runs → **~5 jours pour couvrir tout le monde**,
  ce qui correspond exactement au rythme demandé. Durée observée : jusqu'à ~75 min
  (1500 × délai de 3s entre chaque élu pour ne pas marteler le flux RSS).

## Créneau isolé — tous les 5 jours, 22:00 UTC

- `ingest:maires` (RNE + adresses DILA + photos Wikidata + résultats municipaux) —
  source RNE mise à jour trimestriellement : un cycle tous les 5 jours est déjà
  large. Placé à 22:00, à 2h de marge de la fenêtre `press:maires` la plus proche
  (20:00 et 00:00) pour ne jamais chevaucher.
- Cron `0 22 */5 * *` : le pas `*/5` sur le jour du mois recale à 1 en fin de mois
  (écart parfois un peu plus court autour du 31 → 1), acceptable pour ce cas d'usage.

## Créneau isolé — tous les 5 jours (décalé d'1 jour vs maires), 22:00 UTC

- `ingest:conseillers-dep` (RNE conseillers départementaux) — même source (RNE,
  trimestriel) et même raisonnement que `ingest:maires`, mais volume bien plus
  petit (~4 000 lignes contre ~34 800) : le job se termine en quelques minutes.
  Décalé d'une journée (`2/5` vs `*/5`) plutôt que d'une heure le même jour, pour
  éviter toute contention avec `ingest:maires` sur `officials`/`mandates` tout en
  gardant la même marge de 2h avec les tickets `press:maires` (20:00 et 00:00).
- Cron `0 22 2/5 * *`.

## Créneau isolé — tous les 5 jours (décalé de 2 jours vs maires), 22:00 UTC

- `ingest:conseillers-reg` (RNE conseillers régionaux) — même raisonnement que
  `ingest:conseillers-dep`, volume encore plus petit (~1 750 lignes). Décalé
  d'un jour de plus (`3/5`) pour rester isolé des deux autres jobs RNE sur
  `officials`/`mandates`.
- Cron `0 22 3/5 * *`.

## Créneau isolé — tous les 5 jours (décalé de 3 jours vs maires), 22:00 UTC

- `ingest:conseillers-arr` (RNE conseillers d'arrondissement) — même
  raisonnement, volume encore plus petit (~1 025 lignes, Paris/Lyon/Marseille
  uniquement). Décalé d'un jour de plus (`4/5`) pour rester isolé des trois
  autres jobs RNE sur `officials`/`mandates`.
- Cron `0 22 4/5 * *`.

## Créneau isolé — tous les 5 jours (décalé de 4 jours vs maires), 22:00 UTC

- `ingest:membres-assemblee` (RNE membres des assemblées à statut particulier)
  — même raisonnement, plus petit volume encore (~557 lignes, 10 collectivités
  d'outre-mer/Corse/Métropole de Lyon). Décalé d'un jour de plus (`5/5`) pour
  rester isolé des quatre autres jobs RNE sur `officials`/`mandates`.
- Cron `0 22 5/5 * *`.

## Créneau mensuel dédié — le 12 du mois, 07:30 UTC

- `ingest:conseillers-epci` (RNE conseillers communautaires, ~62 100 lignes,
  ~1 250 EPCI) — même source RNE (trimestrielle) que les autres jobs RNE, donc un
  rythme mensuel est déjà large. Les cinq créneaux « tous les 5 jours à 22:00 »
  (`*/5`, `2/5`, `3/5`, `4/5`, `5/5`) couvrent déjà tous les jours du mois : un
  sixième à 22:00 chevaucherait forcément l'un d'eux sur `officials`/`mandates`.
  07:30 tombe après la fin du tick `press:maires` de 05:00 (~06:15 au plus tard)
  et du job secondaire de 03:30, avant celui de 10:00 ; les jobs lourds de 01:30
  sont longtemps terminés. Ce job écrit beaucoup plus de lignes que les autres
  jobs RNE hors maires (écritures groupées par lots de 500, point de reprise
  entre chaque lot).
- Cron `30 7 12 * *`.

## Créneau trimestriel — 15 janvier, avril, juillet, octobre, 12:00 UTC

- `ingest:conseillers-municipaux` (DAG `dagu-dags/ingest-conseillers-municipaux.yaml`) — RNE
  conseillers municipaux, ~510 000 lignes, mis à jour trimestriellement comme la source.
  Durée attendue 6 à 10 min (run prod du 20/12/2026 : 5 min 24 s). `timeout_sec: 1800`,
  aucune reprise automatique : en cas d'échec, relance manuelle (le point de reprise
  local `~/.elupedia/checkpoints` permet de reprendre là où le run s'est arrêté).
  Écart corrigé (#566) : la première version écrivait `timeoutSec`, que Dagu 2.18.1 refuse (« has invalid keys: timeoutSec; use snake_case keys »). La clé attendue est `timeout_sec` (comme `squadflow-ingest.yaml`).
  Les autres DAG du dépôt n'en fixent pas (sauf `squadflow-ingest.yaml`, hors de ce dépôt).
- Journal plafonné : 200 lignes détaillées par catégorie (réouverture, mise à jour en
  place, conflit d'index), puis un compteur « N autre(s) ligne(s) » (`detail-log.ts`).
- Créneau : `publish-shorts` tourne aussi à 12:00 UTC (`0 */4`), mais il ne lit que
  `video_shorts`, pas `officials` ni `mandates` : pas de conflit. `press:maires` de 10:00
  finit au plus tard vers 11:15 et le suivant part à 15:00. Le 15 évite le 1er (`maps` 06:30,
  `group-directories` 03:00) et le 12 (`conseillers-epci` 07:30). Un rythme plus rapide
  n'apporterait rien : le fichier RNE ne change pas d'un mois sur l'autre.
- Cron `0 12 15 1,4,7,10 *`.
- Chaîne : `git-pull`, `install-dependencies`, `ingestion-conseillers-municipaux`, puis
  `rebuild-site` (garde #573 retirée par #562 (PR #584) : les conseillers et adjoints sont publics) ; le rapport `ingest-report-conseillers-municipaux.json`
  est tout de même écrit par le run hors `--dry-run`.

## Créneau principal — un job lourd par jour, 01:30 UTC

Choisi à 1h30 après le tick `press:maires` de 00:00 (qui peut tourner jusqu'à ~75 min)
et 3h30 avant celui de 05:00 — large marge dans les deux sens.

| Jour     | Commande           | Pourquoi ce jour                                                                                                                                                                                                               |
| -------- | ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Lundi    | `ingest:an`        | Votes/activité AN à jour en début de semaine                                                                                                                                                                                   |
| Mardi    | `ingest:senat`     | Décalé d'un jour vs AN (tables `officials`/`mandates` partagées), puis places de l'hémicycle (`ingest:senat:seats`, #511 ; écrit `senate_seats`, que le rendu ne lit plus depuis #797), puis recensement des fiches en doublon |
| Mercredi | `ingest:europe`    | Volume plus petit (~700 votants/scrutin), milieu de semaine                                                                                                                                                                    |
| Jeudi    | `reconcile`        | Rattache les officials/élections ajoutés par AN/Sénat/Europe plus tôt dans la semaine                                                                                                                                          |
| Vendredi | `ingest:interests` | Déclarations HATVP, volume indépendant des mandats                                                                                                                                                                             |
| Samedi   | `ingest:press`     | Presse parlementaires (~1000 élus, passe complète hebdomadaire)                                                                                                                                                                |
| Dimanche | `ingest:photos`    | Sauvegarde S3 des photos, jour calme                                                                                                                                                                                           |

`ingest:europe` ne lit que la législature européenne en cours (10). Les votes des législatures passées (8 et 9) sont figés et ingérés une seule fois, à la main (`ingest:europe:history`, voir `docs/INGEST.md`) : aucun DAG.

## Créneau secondaire — un job léger par jour, 03:30 UTC

Petits volumes, largement avant le tick `press:maires` de 05:00.

| Jour     | Commande                                                                |
| -------- | ----------------------------------------------------------------------- |
| Lundi    | `ingest:social-links`                                                   |
| Mardi    | `ingest:factchecks`                                                     |
| Mercredi | `ingest:madada`                                                         |
| Jeudi    | `ingest:wikipedia`                                                      |
| Vendredi | `ingest:decorations`                                                    |
| Samedi   | `ingest:hatvp-status`                                                   |
| Dimanche | `ingest --only geocode` (géocode les adresses ingérées dans la semaine) |

## Créneau quotidien — votes AN + Sénat puis short du jour, 16:10 heure de Paris

Ne concerne que la législature AN en cours (17e). Les scrutins des législatures 14 à 16 sont figés et ingérés une seule fois, à la main (`ingest:an:votes-history`, voir `docs/INGEST.md`) : aucun DAG.

- `ingest:an --only votes,ballot-proposers` puis `ingest:senat --only senat-votes`
  (DAG `ingest-votes.yaml`, les deux étapes en séquence) — les scrutins publics
  sont publiés par les deux assemblées dès le lendemain de la séance, et les
  passes complètes hebdomadaires (lundi/mardi 01:30) laissent jusqu'à 6 jours de
  retard, trop pour exploiter un vote récent (fiches à jour, génération de
  contenus). Ne touche que `ballots`/`votes`/`ballot_group_positions`, pas
  `officials` ni `mandates` : pas de contention avec les jobs RNE. Placé à
  16:10 heure de Paris : c'est le seul DAG dont le cron est écrit dans un fuseau
  local (`CRON_TZ=Europe/Paris`, préfixe honoré par Dagu et prioritaire sur le
  `tz: UTC` global), pour que l'horaire ne dérive pas d'une heure entre l'été et
  l'hiver — soit 15:10 UTC en hiver et 14:10 UTC en été.
- Enchaîne ensuite la génération du short du jour : `yarn --cwd packages/shorts
select` (sélection des scrutins candidats, quelques requêtes), `script`
  (script des candidats via l'API Claude, `ANTHROPIC_API_KEY`), `voiceover
generate` (voix off ElevenLabs des shorts draft sans voix, `ELEVENLABS_API_KEY`
  et `ELEVENLABS_VOICE_ID` ; sans ces variables l'étape échoue et le short attend
  une voix enregistrée, `voiceover sheet` / `voiceover import`) puis `render`
  (rendu Remotion : Chrome headless, quelques minutes par short, CPU seulement)
  des shorts dont la voix est en base. Voir `docs/DOMAINS.md`. Le short est
  ensuite relu (à la main, ou par la revue automatique du DAG `review-shorts`),
  puis publié à la prochaine échéance du DAG `publish-shorts` (toutes les 4 h,
  après l'approbation).
- Le créneau cherche une vidéo par jour, sans garantie d'en sortir une.
  `select` redescend son seuil par paliers de 10 (`--min-score-floor`, 0 par
  défaut) tant qu'un scrutin reste à prendre, à condition qu'il soit encore
  d'actualité pour son score : 120 h à partir de 40 points, 72 h à partir de
  30, 36 h en dessous. Une semaine d'amendements donne donc un short, signalé
  comme dégradé dans `score_details.selection`, un article de loi disputé se
  raconte encore cinq jours après, mais un amendement anecdotique de la semaine
  dernière n'est plus repris. Et si la fenêtre ne contient aucun scrutin exploitable ou récent
  — congés, semaine de circonscription — la journée n'a pas de vidéo : l'étape
  `topic-fallback`, qui créait un short « thème » sans scrutin, a été retirée le
  23/11/2026, et tout le mécanisme des thèmes le 24/11/2026. Un short porte
  toujours sur un scrutin, et rien ne comble les jours sans scrutin.
- En hiver, le créneau chevauche le tick `press:maires` de 15:00 UTC (fini vers
  16:15) : c'est la contrepartie assumée d'un horaire fixé en heure locale, le
  créneau 16:00–17:15 Paris étant occupé par ce tick. Le démarrage est décalé de
  10 min pour éviter deux étapes `git-pull` + `yarn install` simultanées, mais les deux
  jobs tournent ensuite en parallèle sur le même compute Neon. `press:maires` est
  limité par son délai de 3 s entre élus, donc sa charge base reste faible. En
  été (14:10 UTC), aucun recouvrement.
- Cron `CRON_TZ=Europe/Paris 10 16 * * *`.

## Créneau horaire — publication des shorts

- `yarn --cwd packages/shorts publish --max 1` (DAG `publish-shorts.yaml`) —
  met en ligne sur YouTube un short au statut `approved` (revue humaine ou
  automatique faite), le plus ancien d'abord : un short approuvé part à la
  prochaine échéance (00 h, 04 h, 08 h, 12 h, 16 h ou 20 h UTC).
  Un seul par exécution, même quand plusieurs attendent : deux shorts approuvés
  le même jour sortent à quatre heures d'intervalle plutôt que coup sur coup, ce qui
  étale la publication sur la chaîne et laisse le temps d'annuler le second.
  Ne lit que `video_shorts` : aucune contention avec les ingestions.
  Sans short approuvé, le job ne fait rien (quelques secondes, l'étape `git-pull` et
  `yarn install --immutable` compris). Dagu n'empile pas deux exécutions du
  même DAG : une publication longue décale simplement le tick suivant.
- Cron `0 */4 * * *` (00 h, 04 h, 08 h, 12 h, 16 h, 20 h UTC) : au plus six publications par jour.
- Collision de minutes : à 00 h et 20 h UTC, la même minute que `ingest-press-maires`
  (`0 */5`). Accepté : la publication ne lit que `video_shorts`, et les deux `git
pull` sont sérialisés par le flock. Le même chevauchement à 00 h existait avec
  `0 */8`.
- Fenêtre d'annulation : le DAG `review-shorts` tourne à 30 min après celui-ci
  (voir ci-dessous). Un short approuvé automatiquement à HH h 30 part à HH+4 h :
  trois heures et demie pour l'annuler (`review reopen <id>`, ou le bouton de
  la page du short dans l'admin) tant qu'il n'est pas en ligne. Ne pas mettre la
  revue automatique dans le même DAG avant la publication : elle n'aurait plus de
  fenêtre.

## Créneau toutes les 4 h — revue automatique des shorts

- `yarn --cwd packages/shorts review auto` (DAG `review-shorts.yaml`, cron
  `30 */4 * * *`) — relit les shorts au statut `draft` qui ont un script, une voix
  et une vidéo rendue, et approuve ceux qui passent tous les contrôles ; les
  autres restent en brouillon avec le motif dans `video_shorts.notes`. Jamais de
  rejet : le rejet reste humain. Contrôles et motifs : `docs/DOMAINS.md`.
- Au plus `--max 5` brouillons relus par exécution (défaut). Un brouillon déjà
  relu à l'identique (même empreinte du contenu) n'est pas relu de nouveau.
- Pas de rendu ni de voix dans ce créneau : il ne lit que `video_shorts` et les
  fichiers du dossier de sortie du poste (`SHORTS_OUTPUT_DIR`), puis appelle
  l'API Claude (`ANTHROPIC_API_KEY`) pour le vocabulaire.
- Coût : estimation non vérifiée, de l'ordre de 2 ¢ par short relu, à mesurer.
- Décalé de 30 min après `publish-shorts` : un short approuvé à HH h 30 sort à
  HH+4 h (fenêtre de 3 h 30). Pas dans le même DAG avant la publication, sans
  fenêtre humaine.

## Créneau quotidien — 04:00 UTC, régression visuelle

- `sh scripts/visual-regression-docker.sh` (DAG `visual-regression.yaml`) — suite
  complète `packages/e2e/tests/visual.spec.ts` dans l'image Playwright officielle,
  comme la CI. Lecture seule sur le site via `DATABASE_URL`. Un échec fait
  échouer le run dans Dagu ; le rapport HTML reste dans
  `packages/e2e/playwright-report/`.
- La CI GitHub ne relance que les tests `@cle` sur chaque PR ; ce DAG lance tout.
- Cron `0 4 * * *`.

## Créneau quotidien — 05:30 UTC, audience des shorts

- `yarn --cwd packages/shorts stats` (DAG `collect-shorts-stats.yaml`) — relève
  sur YouTube les vues, likes et commentaires de chaque short en ligne et les
  écrit dans `video_short_stats`, un relevé par jour et par short. Une requête
  `videos.list` par lot de 50 identifiants (1 unité de quota chacune) et une
  insertion : quelques secondes, aucune contention avec les ingestions, d'où un
  créneau par ailleurs vide. Un short déjà relevé le même jour UTC est ignoré,
  si bien qu'un run rejoué ne double pas les points de la série.
- Les mêmes clés `YOUTUBE_*` que la publication, sans scope supplémentaire.
  Sans short en ligne, le job ne fait rien.
- Cron `30 5 * * *`.

## Sans cron — short sur les votes à la demande

- `shorts-votes.yaml` — reprend les quatre étapes shorts de `ingest-votes`
  (`select`, `script`, `voiceover generate`, `render`), sans rejouer l'ingestion
  des scrutins : de quoi refaire un short sur des votes déjà en base, après un
  rejet en revue ou un changement de script, sans attendre le créneau quotidien.
  Pas de `schedule` : le DAG ne part que sur déclenchement manuel, depuis
  l'interface Dagu, `scripts/trigger-dag.sh shorts-votes` ou le bouton
  « Lancer » de `/ingestions`.
- Son étape `rebuild-site` lit les rapports `ingest-report-an.json` et
  `ingest-report-senat.json` laissés par la dernière ingestion, puisque ce DAG
  n'en produit aucun : si ces rapports annoncent des changements, le rebuild
  part pour des données déjà publiées. Sans conséquence autre qu'un build de
  plus, borné à un déclenchement par 20 min.

## Créneau mensuel — 1er du mois, 03:00 UTC

- `ingest:group-directories` (annuaires de groupes parlementaires, tickets #279
  et #276-#278) — écrit des liens sociaux au statut `pending`, validés ensuite
  dans l'admin. Les annuaires de groupes bougent au rythme des changements de
  composition : un passage mensuel suffit. Pas d'étape `rebuild-site`, puisque
  rien n'est publié avant modération. Placé à 03:00, après le tick
  `press:maires` de 00:00 et avant le job secondaire de 03:30.
- Cron `0 3 1 * *`.

## Créneau mensuel — 1er du mois, 06:30 UTC

- `ingest --only maps` — génère et téléverse les cartes statiques de juridictions
  (S3). Les limites de communes/circonscriptions ne changent pratiquement jamais :
  un rythme mensuel est déjà large. Placé entre les tickets `press:maires` de
  05:00 et 10:00, large marge des deux côtés.

## Reprise du rebuild — toutes les 20 min (#764)

- DAG `dagu-dags/rebuild-site-pending.yaml`, cron `*/20 * * * *`, `timeout_sec` 900, historique
  limité à 7 jours (`hist_retention_days: 7`, option de Dagu 2.18.1). Étapes : `enable-corepack`,
  puis `rebuild-site-pending` (`yarn --cwd packages/ingest rebuild:site:pending`, `continue_on`
  failure), et `verdict` (#763), qui fait échouer le DAG si la reprise a échoué.
- Exception : pas de `git-pull` ni de `install-dependencies`. Le DAG ne lit et n'écrit qu'un
  fichier d'état et appelle une commande déjà installée par les DAG d'ingestion. Un `git-pull` ou
  un `yarn install` toutes les 20 min, dans le checkout partagé, pourrait modifier l'arbre pendant
  une ingestion. Les dépendances sont donc celles du dernier run d'ingestion (`node_modules` présent).
- Rôle : `rebuild:site` ne perd plus une demande trop rapprochée. Si un déclenchement date de moins
  de 20 min, la demande est notée `pendingSince` dans `packages/ingest/.rebuild-site-state.json`.
  La reprise l'exécute une fois le délai passé. Plusieurs demandes donnent une seule reconstruction.
  Sans demande, ou demande pas encore échue : code 0, aucun appel réseau.
- Pourquoi un DAG léger plutôt qu'une attente dans l'étape : rien n'occupe un run pendant 20 min, et
  la demande est un fichier qui survit à un redémarrage de la machine, le cron reprenant seul.
- Garde-fous : écriture atomique (fichier temporaire puis renommage) ; verrou `<état>.lock` créé en
  O_EXCL et marqué de son propriétaire, retiré par son seul propriétaire ; verrou périmé (plus de
  10 min) repris sous un verrou de péremption `<état>.lock.reap`. Timeout d'appel GitHub de 30 s.
  Fichier d'état illisible : avertissement dans le journal, traité comme vide.
- Codes de sortie de `rebuild:site:pending` : 1 si une demande échue ne peut pas partir (jeton
  absent, dispatch refusé ou réseau coupé) ; la demande reste en attente pour la passe suivante.
  0 sinon. Le délai maximal entre une demande et son exécution est donc d'environ 40 min (20 min de
  délai, puis au plus 20 min avant la passe de reprise).

## Secrets requis

Les DAG qui lisent la base déclarent `DATABASE_URL` (tous sauf `redeploy-admin`), et
`GITHUB_REBUILD_TOKEN` (rebuild du site en fin de DAG) seulement ceux qui finissent par
`rebuild-site` (pas `visual-regression`, `collect-shorts-stats`, `publish-shorts`,
`review-shorts`, `ingest-group-directories`, `redeploy-admin`). Tout est lu dans le `.env`
de la racine via `base.yaml` ; `ingest-votes` y lit aussi
`ANTHROPIC_API_KEY` et `ELEVENLABS_API_KEY` / `ELEVENLABS_VOICE_ID` (short du jour). `review-shorts` lit `ANTHROPIC_API_KEY` (vocabulaire) ; `publish-shorts` et `collect-shorts-stats` lisent les `YOUTUBE_*`. Les DAGs touchant S3 (`ingest-photos.yaml`, `ingest-maps.yaml`)
attendent en plus `MAPS_S3_BUCKET`, `MAPS_S3_REGION`, `AWS_ACCESS_KEY_ID`,
`AWS_SECRET_ACCESS_KEY` (et `MAPS_BASE_URL` pour les cartes). Tout est lu dans le
`.env` de la racine du checkout d'ingestion, pas dans les secrets du dépôt
GitHub : ceux-ci ne servent plus qu'à la CI et au déploiement. Les variables
manquantes sur la machine d'ingestion sont listées dans `docs/KNOWN-ISSUES.md`.

Chaque DAG déclare ses variables sous la forme `- NOM: ${NOM}`. Quand la
variable manque au `.env`, Dagu n'exporte pas une valeur vide mais la chaîne
littérale `${NOM}`, qui masque en plus le `--env-file` de tsx (les variables du
shell priment). Le code lit donc ces variables via `envValue`
(`packages/shared/src/env-value.ts`), qui traite un tel gabarit comme une
variable absente : les optionnelles (`ELEVENLABS_MODEL_ID`, `ELEVENLABS_SPEED`,
`SHORTS_OUTPUT_DIR`) retombent sur leur valeur par
défaut au lieu de faire échouer l'étape (HTTP 400 d'ElevenLabs, URL de hook
impossible à analyser).
