---
description: Délègue un ticket à un sous-agent (front, admin, data, schema, emails, shorts, investigation, conformite, documentation, integration, revue, board, devops, e2e-visuel ou audit-donnees)
argument-hint: <agent> <tâche ou numéro de ticket MxTy>
---

Délègue la tâche suivante à l'agent demandé : $ARGUMENTS

Agents disponibles (`.claude/agents/`) :

- Code : `front` (site public), `admin` (administration), `data` (ingestion), `schema` (tables et migrations), `emails` (inscriptions et envois), `shorts` (vidéo et réseaux sociaux).
- Avant le code : `investigation` (rapport, aucun code), `conformite` (RGPD, mentions, licences).
- Après le code : `documentation` (documentation transverse, fin de milestone), `integration` (conflits et ordre de fusion des PR prêtes).
- Relecture : `revue` (relit, corrige lui-même ce qu'il relève, sort la PR du brouillon ; obligatoire avant In Review).
- Plomberie et suivi : `devops` (git, PR, CI, hooks, Dagu), `board` (statuts du GitHub Project), `e2e-visuel` (tests e2e existants, baselines, régression visuelle).
- Données : `audit-donnees` (requêtes en lecture seule et rapports d'audit).

Avant de déléguer :

1. Vérifie que l'agent existe dans `.claude/agents/`. Si le nom demandé n'y figure pas, dis-le à Mathieu au lieu de choisir à sa place.
2. Vérifie que le ticket est en Ready ou In Progress dans le GitHub Project. Si ce n'est pas le cas, demande à Mathieu.
3. Vérifie les limites de la section « Travail en parallèle » de `CLAUDE.md` : nombre de tâches de cet agent, fichiers déjà pris par un autre, ressource unique occupée.
4. Donne à l'agent : le numéro du ticket, ses critères d'acceptation, la branche à utiliser (`feat/MxTy-slug`). Pour `audit-donnees`, précise la base visée (dev par défaut) : la prod demande l'accord explicite de Mathieu.

Après réception du résultat : résume-le à Mathieu en 5 lignes maximum et indique la prochaine étape (revue, PR, question ouverte).
