# Elupedia

Encyclopédie ouverte des élus français.

Ce fichier contient les règles du projet, valables pour tout agent de code (Claude Code, Codex, Cursor, Copilot…) comme pour un contributeur humain. Les consignes propres à Claude Code sont dans `CLAUDE.md`, qui importe ce fichier.

## Stack

- **Site** : Astro / React / Tailwind CSS
- **Base de données** : PostgreSQL hébergé sur Neon, ORM Drizzle
- **Runtime** : Node.js, monorepo Yarn 4 workspaces
- **Langage** : TypeScript (strict)
- **CI** : GitHub Actions

## Structure du monorepo

```
elupedia/
├── packages/
│   ├── admin/     # Interface d'administration (Next.js + Auth.js + Mantine, port 3001) : modération des liens, fiches et doublons d'élus, rattachements, ingestions, journaux Dagu (runs et sorties par étape), cohérence, comptes, vidéos (revue, publication, pipeline)
│   ├── shared/    # Types, helpers et schéma DB partagés
│   ├── ingest/    # Scripts de collecte de données (APIs ouvertes)
│   ├── shorts/    # Pipeline de shorts vidéo (sélection, script LLM, voix off ElevenLabs ou enregistrée, rendu Remotion, puis publication)
│   ├── site/      # Site public Astro/React
│   ├── book/      # Livre imprimé : tableaux depuis la base (data.json) et gabarit Typst, brouillons des chapitres dans docs/livre/
│   └── e2e/       # Tests end-to-end (Playwright)
├── dagu-dags/     # Planification Dagu : ingestion, shorts, régression visuelle (docs/INGESTION-SCHEDULE.md)
├── docs/          # Documentation projet
└── tests/         # Tests racine (structure, intégration)
```

## Conventions base de données

- Noms de tables et colonnes **en anglais**, snake_case
- Clés primaires : `id` (UUID ou serial selon le contexte)
- Timestamps : `created_at`, `updated_at`
- Les migrations sont gérées par Drizzle Kit
- Changement de schéma : `yarn db:generate`, puis commit du `.sql`, du journal et du snapshot, puis `yarn db:migrate`
- Ne jamais utiliser `drizzle-kit push` sur une base partagée, ni modifier un fichier de migration déjà appliqué
- Une nouvelle entrée du journal doit avoir un `when` supérieur à toutes les précédentes : sinon le migrator la saute en prod
- `scripts/check-migrations.mjs` contrôle journal, fichiers, snapshots et registre prod ; il tourne avant `db:migrate` dans `vercel.json`

## Commandes

```bash
yarn install          # Installer les dépendances
yarn lint             # ESLint sur tout le repo
yarn lint:fix         # ESLint avec auto-fix
yarn format           # Vérifier le formatage Prettier
yarn format:fix       # Appliquer le formatage Prettier
yarn typecheck        # Vérification TypeScript (tsc --build)
yarn db:check         # Contrôle des migrations contre DATABASE_URL (lecture seule)
yarn test             # Lancer les tests (Vitest)
yarn test:e2e         # Tests end-to-end (Playwright, navigateur réel) — nécessite le site en dev sur :4321
yarn test:e2e:ui      # Idem, avec l'UI interactive Playwright
yarn workspace @elupedia/e2e exec playwright install chromium   # à faire une fois après yarn install (navigateur non téléchargé par défaut)

# Scrutins AN des législatures 14 à 16 (2012-2024), ingestion one-shot hors DAG (voir docs/INGEST.md)
yarn --cwd packages/ingest ingest:an:votes-history --dry-run   # parse sans écrire ; sans --dry-run : écrit ; législatures en arguments (14 15 16)
yarn --cwd packages/ingest ingest:an:questions-history --dry-run   # questions AN des législatures 14 à 16 : parse sans écrire ; sans --dry-run : écrit ; législatures en arguments (14 15 16)
yarn --cwd packages/ingest ingest:europe:history --dry-run   # votes PE des législatures passées : compte sans écrire ; sans --dry-run : écrit ; législatures en arguments (8 9)

# Ingestion presse (Google Actualités) — deux périmètres distincts, voir docs/DOMAINS.md
yarn --cwd packages/ingest ingest:press          # parlementaires (députés, sénateurs, eurodéputés)
yarn --cwd packages/ingest ingest:press:maires   # 1500 élus (tous mandats), --limit <n> pour changer la taille du lot
yarn --cwd packages/ingest ingest:press:maires --department 94   # limiter à un département (code INSEE, ex. 94, 33, 2A)
yarn --cwd packages/ingest ingest:press:maires --type <type>   # limiter à un type de mandat (voir MANDATE_TYPE_LABELS dans packages/shared/src/mandate-labels.ts, sauf "president"), combinable avec --department
yarn --cwd packages/ingest ingest:press:conseillers-dep   # raccourci pour --type conseiller_departemental

# Candidatures sénatoriales 2026 (pré-scrutin, voir docs/DOMAINS.md)
yarn --cwd packages/ingest ingest:senat:candidacies

# Résultats sénatoriales 2026 (post-scrutin : résultats, nouvelles fiches, mandats — voir docs/DOMAINS.md)
yarn --cwd packages/ingest ingest:senat:resultats

# Audit des homonymes sénat (#609) : lecture seule, DATABASE_URL de dev passée par l'environnement ; `--list <fichier>` écrit la liste des fiches sur clé partagée hors du dépôt (voir docs/INGEST.md)
DATABASE_URL=<url de dev> yarn --cwd packages/ingest ingest:senat:audit-homonymes --list <fichier hors dépôt>
# Réparation des rattachements sénateur ambigus (#617) : dry-run par défaut, --apply exige --backup (hors dépôt), --restore <fichier> ; DATABASE_URL explicite (voir docs/INGEST.md)
DATABASE_URL=<url de dev> yarn --cwd packages/ingest ingest:senat:repair-homonymes --list <fichier hors dépôt>
DATABASE_URL=<url de dev> yarn --cwd packages/ingest ingest:senat:repair-homonymes --apply --backup <fichier hors dépôt> --list <fichier hors dépôt>
DATABASE_URL=<url de dev> yarn --cwd packages/ingest ingest:senat:repair-homonymes --restore <fichier de sauvegarde>

# Réparation des mandats : plages vides et doublons sénateur (#759, --rule plages-doublons), mandats ouverts après décès (#760, --rule deces) : dry-run par défaut, --apply exige --backup (hors dépôt), --restore <fichier> ; DATABASE_URL explicite (voir docs/INGEST.md)
DATABASE_URL=<url de dev> yarn --cwd packages/ingest ingest:mandats:repair --rule plages-doublons --list <fichier hors dépôt>
DATABASE_URL=<url de dev> yarn --cwd packages/ingest ingest:mandats:repair --rule plages-doublons --apply --backup <fichier hors dépôt> --expect <n> --expect-hash <sha256>
DATABASE_URL=<url de dev> yarn --cwd packages/ingest ingest:mandats:repair --rule deces --list <fichier hors dépôt>   # mandats ouverts après décès (#760)
DATABASE_URL=<url de dev> yarn --cwd packages/ingest ingest:mandats:repair --rule deces --apply --backup <fichier hors dépôt> --expect <n> --expect-hash <sha256>
DATABASE_URL=<url de dev> yarn --cwd packages/ingest ingest:mandats:repair --restore <fichier de sauvegarde>

# Réparation AN+Sénat (#486) : officials.full restauré depuis la provenance AN ; --dry-run liste, --apply écrit (DATABASE_URL explicite, voir docs/INGEST.md)
yarn --cwd packages/ingest ingest:senat:restore-an-full --dry-run
yarn --cwd packages/ingest ingest:senat:restore-an-full --apply

# Ingestion conseillers départementaux (RNE, voir docs/DOMAINS.md)
yarn --cwd packages/ingest ingest:conseillers-dep

# Ingestion conseillers communautaires (EPCI, RNE, voir docs/DOMAINS.md)
yarn --cwd packages/ingest ingest:conseillers-epci

# Ingestion conseillers régionaux (RNE, voir docs/DOMAINS.md)
yarn --cwd packages/ingest ingest:conseillers-reg

# Ingestion conseillers d'arrondissement (RNE, Paris/Lyon/Marseille, voir docs/DOMAINS.md)
yarn --cwd packages/ingest ingest:conseillers-arr

# Référentiel des communes (COG Insee, #642) : commande annuelle à la main, pas de DAG ; --dry-run sans écriture, --millesime (défaut 2026), --dir pour des fichiers déjà téléchargés. DATABASE_URL doit être dans l'environnement (ce script ne charge pas le .env racine)
yarn --cwd packages/ingest ingest:communes --dry-run
yarn --cwd packages/ingest ingest:communes

# Ingestion conseillers municipaux (RNE, ~510 000 lignes, tous les conseillers ; --dry-run sans écriture, voir docs/DOMAINS.md)
yarn --cwd packages/ingest ingest:conseillers-municipaux --dry-run
yarn --cwd packages/ingest ingest:conseillers-municipaux

# Crédit des photos Commons (#727) : relit auteur, licence et page du fichier des fiches à photo Commons ; dry-run par défaut, --limit <n> pour un échantillon, --apply exige --backup (hors dépôt), --restore <fichier> ; DATABASE_URL explicite (voir docs/INGEST.md)
DATABASE_URL=<url de dev> yarn --cwd packages/ingest ingest:photos:credits --dry-run
DATABASE_URL=<url de dev> yarn --cwd packages/ingest ingest:photos:credits --limit 200 --apply --backup <fichier hors dépôt>
DATABASE_URL=<url de dev> yarn --cwd packages/ingest ingest:photos:credits --restore <fichier de sauvegarde>

# Ingestion membres des assemblées à statut particulier (RNE, Corse/Guyane/DOM-TOM/Métropole de Lyon, voir docs/DOMAINS.md)
yarn --cwd packages/ingest ingest:membres-assemblee

# Requalification de 10 corrections « information fausse » en « mission validée » (#535, one-shot) : dry-run par défaut, --apply (sauvegarde avant écriture, idempotent), --restore <fichier>. DATABASE_URL explicite, voir docs/INGEST.md
yarn --cwd packages/ingest ingest:missions:valider-decrets --dry-run
yarn --cwd packages/ingest ingest:missions:valider-decrets --apply --backup <fichier>
yarn --cwd packages/ingest ingest:missions:valider-decrets --restore <fichier>

# Propositions gouvernementales AN (#475) : fermetures (absence ou fin publiée) et réouvertures de mandats gouvernementaux, écrites dans mandate_proposals par ingest:an (étape deputes). Dry-run seul : liste les propositions sans rien écrire
yarn --cwd packages/ingest ingest:an:gov-proposals --dry-run

# Sélection des scrutins candidats à un short vidéo (voir docs/DOMAINS.md)
yarn --cwd packages/shorts select --dry-run   # classement seul, rien écrit ; --days, --max-shorts, --min-score, --min-score-floor (seuil dégressif : sans scrutin au-dessus de --min-score, il redescend par paliers de 10 jusqu'au plancher et retient 1 short, s'il est encore d'actualité pour son score : 120 h à partir de 40 points, 72 h à partir de 30, 36 h sinon ; si rien ne sort, repli sur le mieux noté à 40 points et plus, sans limite de date, dans la législature en cours (depuis le 18/07/2024), dont le texte n'a jamais eu de short ; défaut 0)
yarn --cwd packages/shorts script --dry-run   # script LLM des shorts candidate (ANTHROPIC_API_KEY requise) ; --id, --force, --model
yarn --cwd packages/shorts make <id>   # un short de bout en bout : script (si absent) → voix (ElevenLabs si ELEVENLABS_* posées, sinon prises enregistrées) → rendu ; sans synthèse, s'arrête avec la fiche de lecture si des prises manquent ; --rescript, --reimport, --recorded, --force, --silent, --draft, --dry-run
yarn --cwd packages/shorts voiceover generate   # voix ElevenLabs des shorts draft sans voix (ELEVENLABS_API_KEY, ELEVENLABS_VOICE_ID) : prises synthétisées puis importées ; --id, --force, --dry-run
yarn --cwd packages/shorts voiceover sheet   # fiche de lecture des shorts draft sans voix (voix enregistrée par l'équipe, une prise par scène)
yarn --cwd packages/shorts voiceover import --id <uuid>   # recadre, normalise et horodate les prises recordings/scene-<id>.wav
yarn --cwd packages/shorts render   # rendu Remotion (1080×1920, CRF 18) des shorts au statut draft qui ont une voix importée, dans packages/shorts/out/<id>/ ; --id, --force (réécrit une vidéo déjà rendue), --draft (aperçu rapide, échelle 0.5 et CRF 32 : à ne pas publier), --silent, --out, --dry-run
yarn --cwd packages/shorts preview   # Remotion Studio pour retoucher la composition (src/remotion/)
yarn --cwd packages/shorts review   # revue humaine : liste les draft ; review approve <id> / review reject <id> --note "…" ; review reopen <id> (approuvé → brouillon, avant publication)
yarn --cwd packages/shorts review auto   # revue automatique des draft (faits, validation, fichiers, vocabulaire par modèle) : approuve ou laisse en brouillon, jamais de rejet ; --max n, --dry-run (appelle le modèle, n'écrit rien)
yarn --cwd packages/shorts youtube-auth   # autorisation OAuth YouTube, affiche YOUTUBE_REFRESH_TOKEN ; à relancer après le 24/11/2026 (scope youtube.force-ssl ajouté pour commenter)
yarn --cwd packages/shorts publish --dry-run   # met en ligne les shorts approved puis recopie la description en commentaire (YOUTUBE_*) ; --id, --max, --privacy, --no-comment
yarn --cwd packages/shorts stats   # relève vues, likes et commentaires des shorts en ligne (YOUTUBE_*, aucun scope de plus) ; un relevé par jour et par short dans video_short_stats ; --list (affiche score et vues côte à côte, sans réseau), --id, --force, --dry-run

# Livre (tableaux depuis la base en lecture seule, puis PDF Typst ; le binaire `typst` est requis pour build)
yarn --cwd packages/book data    # écrit packages/book/out/data.json (date de gel = date du jour)
yarn --cwd packages/book build   # data.json + texte des brouillons docs/livre/ (out/chapitres/), puis compilation de typst/main.typ en out/livre.pdf ; --sans-notes retire les sections de travail

# Interface d'administration (http://localhost:3001, compte dans la table users ; webpack imposé, .env de la racine chargé par scripts/next.mjs ; un packages/admin/.env propre, s'il existe, surcharge toutes les clés de la racine (pas seulement DATABASE_URL) ; une valeur vide n'efface pas la racine ; la variable déjà présente dans l'environnement reste prioritaire ; utile pour pointer l'admin, jobs shorts et daemon compris, sur une autre base que le reste du dépôt)
yarn --cwd packages/admin dev
yarn --cwd packages/admin set-password <email> [--create --role admin]   # (re)définit le mot de passe d'un compte, saisi au clavier sans écho ; DATABASE_URL lue comme next (packages/admin/.env, puis racine)

# Réconciliation candidats–élus (rattache les official_id manquants)
yarn --cwd packages/ingest reconcile
yarn --cwd packages/ingest reconcile --dry-run   # n'écrit rien ; compte ce qui changerait, par règle du résolveur

# Ingestion décorations (Légion d'honneur, ONM, Médaille militaire) ; rattachement sur nom + date de naissance
yarn --cwd packages/ingest ingest:decorations
yarn --cwd packages/ingest reconcile:decorations   # revérifie les rattachements existants : dry-run, --apply (avec --backup), --restore <fichier>

# Places des sénateurs dans l'hémicycle (#511) : DATABASE_URL passée à la commande, le .env racine n'est pas chargé
yarn --cwd packages/ingest ingest:senat:seats --dry-run
# Fiches élus en doublon (même nom + naissance) : sans --apply, rien n'est écrit ; --slug limite à une paire
yarn --cwd packages/ingest merge:duplicate-officials
# Slugs élus mal translittérés (#504) : DATABASE_URL doit être dans l'environnement
yarn --cwd packages/ingest ingest:official-slugs --dry-run
# Relance du site (étape finale des DAG) : workflow rebuild-site (GitHub) si un rapport signale des changements
yarn --cwd packages/ingest rebuild:site --report ingest-report-an.json
# Reprise de la reconstruction en attente (DAG rebuild-site-pending, toutes les 20 min, #764) ; code 1 si une demande échue ne peut pas partir
yarn --cwd packages/ingest rebuild:site:pending
# Verdict d'un DAG Dagu d'ingestion (#763) : étape finale, sort en 1 si une étape wrappée (scripts/dagu-step.sh) a échoué ou n'a pas été notée ; purge les suivis de plus de 7 jours
yarn --cwd packages/ingest dagu:verdict <nom-etape> [<nom-etape>…]

# Dédoublonnage des commissions (fusionne « nom » et « nom (abrégé) »)
yarn --cwd packages/ingest dedupe:committees --dry-run

# Correction des slugs élus mal translittérés (#504, lot 2) : --apply exige --journal <fichier> (hors dépôt, absent), --expect <n> et --expect-hash <sha256> relus dans le dry-run ; DATABASE_URL doit être dans l'environnement (le .env racine pointe vers la prod, ce script ne le charge pas)
yarn --cwd packages/ingest ingest:official-slugs --dry-run
yarn --cwd packages/ingest ingest:official-slugs --dry-run --list <fichier hors dépôt>
yarn --cwd packages/ingest ingest:official-slugs --apply --journal <fichier hors dépôt> --expect <n> --expect-hash <sha256>
# Suffixes orphelins -N (#553) : option --suffixes ; --apply exige --journal <fichier>, --list <fichier> écrit la liste hors dépôt
yarn --cwd packages/ingest ingest:official-slugs --suffixes --dry-run
yarn --cwd packages/ingest ingest:official-slugs --suffixes --apply --journal <fichier> --expect <n> --expect-hash <sha256>
yarn --cwd packages/ingest ingest:official-slugs --restore <fichier>
yarn --cwd packages/ingest ingest:official-slugs --restore <fichier> --apply

# Contrôles de cohérence métier (mandats qui se recoupent, parrainages sans mandat couvrant, etc.), lecture seule
yarn --cwd packages/ingest check:coherence

# Purge des inscriptions e-mail (alerte parrainages, liste d'attente, M32T4, #658) : --dry-run compte sans écrire ; DATABASE_URL explicite ; --alerte-last-send AAAA-MM-JJ (dernier envoi de la campagne d'alerte) pour purger les alertes, --announced AAAA-MM-JJ (annonce de l'offre) ou --abandoned (offre abandonnée) pour purger la liste d'attente (voir docs/INGEST.md)
DATABASE_URL=<url de dev> yarn --cwd packages/ingest ingest:email:purge --dry-run
DATABASE_URL=<url de dev> yarn --cwd packages/ingest ingest:email:purge --announced 2027-03-01
```

## Conventions de code

- Chaque fichier source, hors fichiers de test (`*.test.*`, `*.spec.ts`), porte un commentaire d'en-tête (rôle, source des données, appelants, pièges). Le maintenir à jour quand le fichier change.
- Ingest : `main-*.ts` (CLI) → `run-*.ts` (orchestration testable) → `sources/` (lecture) → `upsert/` (écriture idempotente). Détail dans `docs/ARCHITECTURE.md`, « Guide de lecture du code ».
- Les tests racine (`tests/`) lisent le code source de certaines pages et composants du site et vérifient des chaînes exactes : lancer `yarn vitest run` à la racine après tout renommage.
- Les anomalies connues sont listées dans `docs/KNOWN-ISSUES.md` ; retirer une entrée quand elle est corrigée.

## Documentation

La documentation se trouve dans `docs/` :

- `ARCHITECTURE.md` — architecture technique
- `DOMAINS.md` — domaines métier et sources de données
- `DATA-LICENSES.md` — licences des données utilisées
- `INGEST.md` — scripts d'ingestion et leurs options
- `INGESTION-SCHEDULE.md` — calendrier des DAGs Dagu d'ingestion
- `KNOWN-ISSUES.md` — anomalies et dettes connues
- `ADMIN-VERCEL.md` — hébergement de l'admin (admin.elupedia.fr) : admin locale en service systemd, projet Vercel en pause, étapes de remise en service
- `M23-revue-editoriale.md` — checklist de revue avant publication des pages présidentielle 2027 (non close)
- `investigations/` — rapports d'investigation avant implémentation, un fichier par sujet

## Workflow d'un ticket

Les tâches vivent dans le GitHub Project du dépôt (Backlog, Ready, In Progress, In Review, Done). Un ticket décrit le besoin et ses critères d'acceptation. Les consignes de réalisation sont ici et ne sont pas répétées dans les tickets.

1. **Démarrage** : passer le ticket en **In Progress**. Créer une branche depuis `main` à jour, nommée `feat/MxTy-slug` (préfixe `fix/`, `docs/` ou `chore/` selon le type de changement ; `MxTy` = identifiant du ticket).
2. **Journal** : commenter le ticket au fil du travail : hypothèses retenues, choix, impasses, résultats de vérification.
3. **Code et tests** : écrire les tests avec le code, dans le même ticket.
4. **Documentation** : mettre à jour `docs/` dans le même ticket quand le changement touche une source, une table, une commande, un DAG ou un comportement visible. Mettre à jour aussi l'en-tête des fichiers source modifiés.
5. **Vérifications** : `yarn lint`, `yarn format:fix`, `yarn typecheck`, `yarn test`. Ajouter `yarn test:e2e` quand le site change de comportement visible. Relecture par l'agent `revue` avant In Review, systématique (corrections puis sortie du brouillon, étape 6).
6. **Livraison** : commit au format Conventional Commits, push de la branche, PR vers `main` ouverte en brouillon. Ne jamais pousser directement sur `main`. L'agent `revue` relit, corrige lui-même ce qu'il relève sur la branche, puis sort la PR du brouillon : personne d'autre ne le fait. Passer alors le ticket en **In Review**.
7. **Fin** : Mathieu merge la PR. Le ticket passe en **Done** au merge.
8. **Blocage** : arrêter le ticket et poser la question à Mathieu. Ne pas contourner.
9. **Tickets « manuel »** : ne pas les exécuter à la place de Mathieu. Donner les étapes exactes, une par une.

## Règles de la session de travail

- **Nouvelle source de données** : avant tout code, présenter à Mathieu la licence, la base légale RGPD, la volumétrie et la fréquence de mise à jour. Pas de code de collecte sans sa validation.
- **Base de développement** : travailler sur la branche Neon de dev, jamais sur la prod. Elle est recopiée depuis la prod au début de chaque session.
- **Migrations** : `yarn db:migrate` et les changements de schéma suivent la section « Conventions base de données ».
- **Secrets et contenu public** : ne jamais écrire de clé, de mot de passe ou de chaîne de connexion dans le dépôt ni dans `ETAT.md`. `ETAT.md` est public : pas d'informations personnelles ni de jugement sur un élu.
- **Périmètre** : pas de comparateur ni de classement d'élus, pas de notation ni de commentaires citoyens sur les fiches.
