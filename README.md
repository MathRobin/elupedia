# Elupedia

[![CI](https://github.com/MathRobin/elupedia/actions/workflows/ci.yml/badge.svg)](https://github.com/MathRobin/elupedia/actions/workflows/ci.yml)

Encyclopédie ouverte des élus français.

Elupedia collecte les données publiques des portails open data institutionnels (Assemblée nationale, Sénat, HATVP, Parlement européen, data.gouv.fr et d'autres sources publiques) et les présente dans un site statique accessible à tous. Une interface d'administration, réservée aux comptes autorisés, sert à la modération et aux corrections.

## Stack

- **Site public** : [Astro](https://astro.build) / React / Tailwind CSS (`packages/site`)
- **Administration** : Next.js / Auth.js / Mantine (`packages/admin`)
- **Base de données** : PostgreSQL sur [Neon](https://neon.tech), ORM [Drizzle](https://orm.drizzle.team)
- **Ingestion** : scripts Node (TypeScript, `packages/ingest`), planifiés par Dagu (`dagu-dags/`)
- **Shorts vidéo** : pipeline Node et rendu Remotion (`packages/shorts`)
- **Runtime** : Node.js, monorepo Yarn 4 workspaces (version : champ `engines` de `package.json`)
- **Langage** : TypeScript (strict). Aucun Python.
- **CI** : GitHub Actions (lint, tests, typecheck, déploiement du site) ; l'ingestion ne tourne pas sur GitHub Actions
- **Hébergement** : Vercel

## Sources de données

| Source                                                             | Données                                                       | Licence                                      |
| ------------------------------------------------------------------ | ------------------------------------------------------------- | -------------------------------------------- |
| [data.assemblee-nationale.fr](https://data.assemblee-nationale.fr) | Députés, mandats, adresses, questions, votes, collaborateurs  | Licence Ouverte 2.0                          |
| [data.senat.fr](https://data.senat.fr)                             | Sénateurs, votes, groupes, commissions, places de l'hémicycle | Licence Ouverte 2.0                          |
| [HATVP](https://www.hatvp.fr/open-data/)                           | Déclarations d'intérêts                                       | Licence Ouverte 2.0                          |
| [Parlement européen](https://data.europarl.europa.eu)              | Eurodéputés français, votes, questions, présence en séance    | CC BY 4.0 (à confirmer)                      |
| [data.gouv.fr](https://www.data.gouv.fr)                           | Répertoire national des élus, élections                       | Voir `docs/DATA-LICENSES.md` (RNE à valider) |

Les autres sources (Wikidata, Google Actualités, API Adresse, OpenStreetMap, MaDaDa.fr, Bursae, etc.) sont listées dans [docs/DATA-LICENSES.md](docs/DATA-LICENSES.md), avec leurs conditions de réutilisation.

## Installation

```bash
# Prérequis : Node.js (voir `engines` dans package.json), Yarn 4
corepack enable
yarn install
```

Créer un fichier `.env` à la racine avec la variable `DATABASE_URL` pointant vers une base PostgreSQL (Neon ou locale). Ne jamais committer ce fichier.

```bash
# Appliquer les migrations
yarn db:migrate

# Lancer une ingestion (en production, les ingestions tournent sous Dagu : docs/INGESTION-SCHEDULE.md)
yarn --cwd packages/ingest ingest --help

# Lancer le site en dev
yarn --cwd packages/site dev
```

## Commandes

```bash
yarn lint          # ESLint
yarn format        # Vérifier Prettier
yarn typecheck     # TypeScript
yarn test          # Vitest (racine + workspaces)
yarn test:e2e      # Playwright (le site doit tourner en dev sur :4321)
yarn db:check      # Contrôle des migrations contre DATABASE_URL (lecture seule)
```

Les commandes d'ingestion et de maintenance sont listées dans [docs/INGEST.md](docs/INGEST.md), les shorts dans [packages/shorts/README.md](packages/shorts/README.md).

## Structure

```
elupedia/
├── packages/
│   ├── admin/     # Interface d'administration (Next.js)
│   ├── book/      # Livre imprimé (données et gabarit Typst)
│   ├── e2e/       # Tests end-to-end et régression visuelle (Playwright)
│   ├── ingest/    # Pipeline de collecte de données
│   ├── shared/    # Types, schéma DB, helpers
│   ├── shorts/    # Pipeline de shorts vidéo
│   └── site/      # Site public Astro
├── dagu-dags/     # Planification Dagu de l'ingestion et des shorts
├── docs/          # Documentation
├── drizzle/       # Migrations SQL
├── scripts/       # Outils de build, de migration et de synchronisation
└── tests/         # Tests racine
```

## Documentation

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) : architecture technique
- [docs/DOMAINS.md](docs/DOMAINS.md) : domaines métier et sources
- [docs/DATA-LICENSES.md](docs/DATA-LICENSES.md) : licences des données
- [docs/INGEST.md](docs/INGEST.md) : scripts d'ingestion et leurs options
- [docs/INGESTION-SCHEDULE.md](docs/INGESTION-SCHEDULE.md) : calendrier des DAG Dagu
- [docs/KNOWN-ISSUES.md](docs/KNOWN-ISSUES.md) : anomalies et dettes connues

## Contribuer

Les contributions sont bienvenues. Ouvrir une issue pour discuter avant de soumettre une PR significative. Les règles de travail (branches, tickets, tests) sont dans [AGENTS.md](AGENTS.md).

## Licence

[AGPL-3.0](LICENSE)
