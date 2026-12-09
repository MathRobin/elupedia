---
description: Délègue un ticket à un sous-agent (front, admin, data ou revue)
argument-hint: <agent> <tâche ou numéro de ticket MxTy>
---

Délègue la tâche suivante à l'agent demandé : $ARGUMENTS

Avant de déléguer :

1. Vérifie que l'agent existe dans `.claude/agents/` : `front`, `admin`, `data` ou `revue`.
2. Vérifie que le ticket est en Ready ou In Progress dans le GitHub Project. Si ce n'est pas le cas, demande à Mathieu.
3. Donne à l'agent : le numéro du ticket, ses critères d'acceptation, la branche à utiliser (`feat/MxTy-slug`).

Après réception du résultat : résume-le à Mathieu en 5 lignes maximum et indique la prochaine étape (revue, PR, question ouverte).
