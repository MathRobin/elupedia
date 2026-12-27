---
name: code-mort
description: Recherche le code mort du dépôt Elupedia (fichiers, exports, scripts yarn, dépendances et DAG qui ne servent plus) et rend une liste de candidats avec preuve. À lancer périodiquement ou sur demande (« code mort », « nettoyage », « fichiers inutilisés »). Ne supprime rien sans ticket validé.
---

# Chercher le code mort

Tu rends une liste de candidats à la suppression, chacun avec sa preuve. Tu ne supprimes rien dans ce skill : la suppression passe par un ticket validé par Mathieu, puis par le workflow d'`AGENTS.md`.

## 1. Ce qui n'est jamais du code mort ici

Le dépôt a beaucoup de points d'entrée qu'aucun `import` ne référence. Avant de déclarer un fichier inutilisé, écarte :

- les pages et routes par convention de fichier : `packages/site/src/pages/**` (Astro), `packages/admin/src/app/**` (Next.js) ;
- les CLI `packages/ingest/src/main-*.ts` et tout fichier nommé dans un `scripts` de `package.json` ;
- tout ce qu'un DAG appelle (`dagu-dags/*.yaml`, `scripts/*.sh`, `scripts/*.mjs`) ;
- les compositions Remotion (`packages/shorts/src/remotion/`) et le gabarit Typst (`packages/book/typst/`) ;
- les migrations Drizzle (fichiers `.sql`, journal, snapshots) : jamais candidates ;
- les fichiers de configuration (`*.config.*`, `vercel.json`, `.github/`, `.claude/`) ;
- le code lu comme texte par les tests racine (`tests/`) : un export sans `import` peut être vérifié par chaîne exacte ;
- les scripts one-shot documentés dans `docs/INGEST.md` ou `AGENTS.md` (réparations, reprises d'historique). Ils ne sont pas morts : ils sont candidats à l'archivage seulement si la doc dit que l'opération est terminée en prod.

## 2. Recherche

Dans cet ordre, depuis la racine, en lecture seule :

1. **Fichiers sans appelant.** Pour chaque fichier source hors des exclusions : cherche son nom de module dans le dépôt (`grep -rn`, sans `node_modules`, sans son propre test). Un fichier référencé seulement par son test est un candidat.
2. **Exports sans appelant.** Même recherche sur les noms exportés des fichiers de `lib/`, `utils/`, `sources/`, `upsert/` et de `packages/shared/src/`. Un export utilisé seulement dans son fichier perd son `export` ; inutilisé partout, il est candidat.
3. **Scripts yarn.** Chaque entrée `scripts` des `package.json` : est-elle citée dans `AGENTS.md`, `docs/`, un DAG, la CI ou un autre script ? Sinon, candidate.
4. **Dépendances.** Chaque paquet de `dependencies` et `devDependencies` : est-il importé ou appelé par un script du workspace qui le déclare ? Signale aussi l'inverse (paquet importé mais déclaré seulement à la racine).
5. **DAG et tests.** Un DAG qui appelle une commande disparue ; un test `.skip` ou `.todo` sans ticket en commentaire ; une capture de régression visuelle sans test qui la produit.
6. **Doublons.** Deux fonctions de même rôle copiées dans plusieurs fichiers (exemple connu : l'attribution de slug dans les upserts). Signale-les à part : ce n'est pas du code mort, c'est une dette.

Un outil d'analyse (par exemple `knip`) peut accélérer les étapes 1, 2 et 4. Il n'est pas installé : ne l'ajoute pas aux dépendances sans validation de Mathieu. Ses résultats ne valent pas preuve : chaque candidat est revérifié par `grep`.

## 3. Preuve exigée par candidat

- le chemin (et la ligne pour un export) ;
- la commande de recherche et son résultat (zéro occurrence, ou les seules occurrences trouvées) ;
- la date du dernier commit qui y touche (`git log -1 --format=%cs -- <chemin>`) ;
- un niveau de confiance : « sûr » (aucune occurrence, hors exclusions), « probable » (référencé seulement par son test ou par la doc), « à trancher » (one-shot, usage manuel possible).

## 4. Résultat rendu

Un tableau par catégorie (fichiers, exports, scripts, dépendances, DAG et tests, doublons) : chemin, preuve en une ligne, confiance. Puis le total, ce qui n'a pas été couvert, et une proposition de tickets regroupés par paquet (un ticket par agent : `front`, `admin`, `data`, `devops`). Les tickets sont rédigés, pas créés.

## 5. Mode planifié

Lancé sans interlocuteur : lecture seule stricte, aucun commit, aucune branche, aucun ticket créé, aucune question posée. Le rapport de l'étape 4 est le seul résultat. Compare au rapport précédent s'il est fourni et ne signale alors que les nouveautés.
