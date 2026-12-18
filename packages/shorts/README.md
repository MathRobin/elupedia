# Shorts vidéo

Production de vidéos courtes (YouTube Shorts) sur les scrutins récents de
l'Assemblée nationale et du Sénat, ton factuel et neutre. Le détail des règles
(sélection, script, validation, rendu, accessibilité) est dans
[`docs/DOMAINS.md`](../../docs/DOMAINS.md), section « Shorts vidéo ».

## Flux de travail

```
select → script → voix (toi) → rendu → revue (toi) → publication → stats
auto     auto     manuel       auto     manuel        auto          auto
```

1. **Sélection** (DAG `ingest-votes`, quotidien) : les scrutins récents les plus
   parlants deviennent des candidats. Un texte ne fait qu'un short à la fois :
   deux scrutins du même texte ne sont jamais retenus ensemble, et un texte
   déjà traité dans les quinze derniers jours coûte 25 points à ses autres
   scrutins — assez pour écarter un amendement jumeau, pas assez pour empêcher
   le vote sur l'ensemble du texte.
2. **Script** (DAG) : le modèle écrit le script à partir des seuls faits de la
   base ; un validateur le contrôle (chiffres, ton, durée, noms, résultat).
3. **Voix** (à la main) : tu lis le script et enregistres une prise par scène.
4. **Rendu** : vidéo 1080×1920 avec sous-titres, hémicycle, barres par groupe.
5. **Revue** (à la main) : seul gate avant publication.
6. **Publication** (DAG `publish-shorts`, toutes les 4 h) : YouTube, au plus 4 h après l'approbation, puis la description recopiée en commentaire de la chaîne. Entre les deux, la revue automatique (DAG `review-shorts`, 30 min après la publication) peut approuver les brouillons qui passent tous les contrôles.
7. **Audience** (DAG `collect-shorts-stats`, quotidien) : vues, likes et
   commentaires relevés dans `video_short_stats`, un point par jour et par
   short. `yarn --cwd packages/shorts stats --list` confronte le score de
   sélection aux vues.

## Un short de bout en bout : `make`

```bash
yarn --cwd packages/shorts make <id>
```

Enchaîne script (si absent) → import de la voix → rendu, en sautant ce qui est
à jour. Relançable à volonté.

| Situation                             | Ce que fait `make`                               |
| ------------------------------------- | ------------------------------------------------ |
| Pas de script                         | génère le script (nécessite `ANTHROPIC_API_KEY`) |
| Prises manquantes, pas de voix        | écrit la fiche de lecture, s'arrête (code 2)     |
| Prises complètes, voix non importée   | importe la voix, puis rend                       |
| Prise réenregistrée depuis l'import   | réimporte, puis rend                             |
| Script et voix à jour, vidéo présente | ne fait rien                                     |

Options : `--rescript` (refait le script, invalide la voix), `--reimport`,
`--force` (rend même si rien n'a changé), `--silent` (muet, sous-titres
estimés), `--draft` (rendu rapide basse qualité), `--dry-run` (affiche les
étapes sans rien exécuter), `--out <dossier>`.

La revue et la publication restent des commandes à part :

```bash
yarn --cwd packages/shorts review                 # liste les shorts à relire
yarn --cwd packages/shorts review approve <id>    # ou : reject <id> --note "motif"
yarn --cwd packages/shorts review reopen <id>     # approuvé → brouillon, tant que le short n'est pas en ligne
yarn --cwd packages/shorts review auto            # revue automatique des brouillons (DAG review-shorts) : --max n, --dry-run
yarn --cwd packages/shorts publish --dry-run      # puis sans --dry-run
```

La publication recopie la description en commentaire de la chaîne sous la
vidéo (`--no-comment` pour s'en passer) : sur un Short, personne ne déplie la
description, alors que le panneau des commentaires s'ouvre d'un geste — c'est
là que les sources du scrutin doivent être lisibles. Deux limites : **l'API ne
permet pas d'épingler**, à faire à la main dans Studio, et le commentaire exige
le scope `youtube.force-ssl`, donc un `YOUTUBE_REFRESH_TOKEN` antérieur au
24/11/2026 doit être refait avec `youtube-auth`. Un commentaire raté ne remet
pas la publication en cause : la vidéo reste en ligne et l'incident est
journalisé.

## Seuls les scrutins parlementaires

Un short porte toujours sur un scrutin de l'Assemblée nationale ou du Sénat.
Le mécanisme des shorts « thème » (chiffres sans scrutin : collaborateurs,
questions écrites, parrainages…) a été retiré le 24/11/2026 : `src/topics/`,
`main-topic.ts` et la commande `topic` n'existent plus. Sans scrutin
exploitable dans la fenêtre, la journée n'a pas de vidéo.

## Voir les shorts dans l'admin

`yarn --cwd packages/admin dev` puis http://localhost:3001/videos : liste
filtrable par statut, détail avec script, texte d'accompagnement, scrutin lié
et sources, miniature et vidéo (lues depuis le dossier de sortie, l'admin doit
tourner sur la machine de rendu). Depuis la page d'un short : approuver, rejeter,
publier (aperçu avec blocages et dérive des faits), lancer `make`, `script`,
`voiceover` ou `render` en tâche de fond avec le journal en direct. La page
« Dérive des faits » liste les shorts dont les chiffres ne collent plus à la base.

## Voix off : ElevenLabs ou enregistrement

Avec `ELEVENLABS_API_KEY` et `ELEVENLABS_VOICE_ID` dans le `.env` de la racine
(`ELEVENLABS_MODEL_ID` optionnelle, `eleven_multilingual_v2` par défaut ;
`ELEVENLABS_SPEED` optionnelle, 0,7 à 1,2, 0,95 par défaut), la voix est
synthétisée : une prise MP3 par scène dans `out/<id>/recordings/`, avec
l'horodatage exact des mots (`scene-<id>.words.json`), puis importée comme une
prise enregistrée.

```bash
yarn --cwd packages/shorts voiceover generate            # tous les shorts draft sans voix
yarn --cwd packages/shorts voiceover generate --id <id> --force   # refaire un short
```

C'est l'étape `voiceover-shorts` du DAG quotidien `ingest-votes` ; `make <id>`
synthétise aussi les prises manquantes (toutes après un `--rescript`), sauf avec
`--recorded`. Une prise enregistrée déjà présente est gardée.

## Enregistrer la voix

```bash
yarn --cwd packages/shorts voiceover sheet --id <id>   # fiche de lecture
```

La fiche `out/<id>/lecture.txt` donne, par scène, l'identifiant, la durée prévue
et le texte. Enregistre **une prise par scène**, nommée `scene-<identifiant>.wav`
(`scene-s1.wav`, `scene-s2b.wav`…, mp3, m4a, aac, flac et ogg acceptés), dans
`out/<id>/recordings/`.

- Voix posée, au plus 2,6 mots par seconde.
- Marque une vraie pause à chaque point : elle sert à caler les sous-titres.
- Dis les noms de groupes comme écrits (sauf LFI-NFP et LIOT, dits par leur
  sigle), jamais SOC, HOR, GDR, EPR et autres sigles.

Puis `make <id>` (ou `voiceover import --id <id>` seul). L'import recadre le
silence de tête et de queue, normalise le volume (-16 LUFS) et horodate les mots.

## Commandes

| Commande                                            | Rôle                                                                                                              |
| --------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `select [--dry-run]`                                | classe les scrutins récents, crée les candidats                                                                   |
| `script [--id <id>] [--dry-run]`                    | génère le script d'un ou des candidats                                                                            |
| `voiceover generate [--id <id>] [--force]`          | voix ElevenLabs, prises synthétisées + importées                                                                  |
| `voiceover sheet` / `voiceover import --id <id>`    | fiche de lecture / import des prises                                                                              |
| `render [--id <id>] [--force] [--silent] [--draft]` | rend la vidéo et la vignette                                                                                      |
| `make <id>`                                         | script → voix → rendu pour un short                                                                               |
| `review [list\|approve\|reject]`                    | revue humaine                                                                                                     |
| `review auto [--max n] [--dry-run]`                 | revue automatique des brouillons (DAG `review-shorts`), approuve ou laisse en brouillon, ne rejette jamais        |
| `publish [--max n] [--no-comment] [--dry-run]`      | publication YouTube des shorts approuvés, puis description en commentaire                                         |
| `stats [--list] [--id] [--force] [--dry-run]`       | relevé d'audience (vues, likes, commentaires) des shorts en ligne, un point par jour (DAG `collect-shorts-stats`) |
| `youtube-auth`                                      | autorisation OAuth YouTube, une seule fois                                                                        |
| `preview`                                           | Remotion Studio pour retoucher la composition                                                                     |

Chaque commande accepte `--help`.

## Configuration

Dans le `.env` à la racine (voir `.env.example`) :

| Variable                                                              | Usage                                                                        |
| --------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `ANTHROPIC_API_KEY`                                                   | génération des scripts                                                       |
| `YOUTUBE_CLIENT_ID`, `YOUTUBE_CLIENT_SECRET`, `YOUTUBE_REFRESH_TOKEN` | publication (le dernier vient de `youtube-auth`)                             |
| `YOUTUBE_PRIVACY_STATUS`                                              | `public` (défaut), `unlisted` ou `private`                                   |
| `SHORTS_OUTPUT_DIR`                                                   | dossier des fichiers produits (défaut : `out/`, relatif à `packages/shorts`) |
| `FFMPEG_PATH`, `FFPROBE_PATH`                                         | ffmpeg à utiliser, sinon celui embarqué par Remotion                         |

## Fichiers produits

Dans `out/<id>/` (ignoré par git) : `lecture.txt`, `recordings/` (tes prises),
`scene-*.wav` (prises traitées), `photos/` (portrait de l'auteur du texte),
`short.mp4`, `thumbnail.png` et `description.txt` (texte d'accompagnement : résumé, chiffres, lien Elupedia et sources officielles, repris tel quel à la publication). Un dossier `broll/` avec des images
(`.jpg`, `.png`, `.webp`) sert de fond aux scènes de titre.

Le premier rendu télécharge un Chrome headless (une centaine de Mo).
