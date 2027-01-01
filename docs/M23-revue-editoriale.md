# M23T7 : revue éditoriale et juridique avant publication

**Statut : non close.** Le drapeau `M23_PUBLIC` a été retiré du code : les pages `/elections/presidentielle-2027/[slug]` et le lien depuis la liste présidentielle ne sont plus conditionnés par cette revue. La revue reste à faire par une personne avant toute publication de contenu saisi.

Cette checklist recense ce qui doit être vérifié. Elle ne tient lieu ni de validation éditoriale ni d'avis juridique : chaque point doit être tranché par une personne, et la décision consignée ici avec sa date.

## 1. Formulations

- [ ] Relire tous les libellés, titres, textes d'aide et messages d'état (`presidentielle-2027.astro`, `presidentielle-2027/[slug].astro`).
- [ ] Vérifier qu'aucun libellé n'annonce de contradiction ou d'accord entre une proposition et un vote.
- [ ] Vérifier les signaux non textuels : couleurs, icônes, mises en avant, ordre d'affichage. Les deux colonnes (propositions, votes) ont le même gabarit et la même couleur.
- [ ] Libellés de position de vote (`VOTE_POSITION_LABELS`) : « Pour », « Contre », « Abstention », « Absent au scrutin ». Valider le choix du mot « Absent ».

## 2. Équité entre candidats

- [ ] Même structure de page et même niveau de détail pour tous les candidats.
- [ ] Ordre alphabétique (liste présidentielle) : vérifié par `sortCandidates`.
- [ ] Un candidat avec peu de données n'est pas désavantagé par la mise en page (état vide neutre, identique pour tous).

## 3. Classification thématique (M23T4)

- [ ] Relire un échantillon de scrutins classés, par chambre, et consigner le taux d'erreur observé. Le contrôle visuel de la mise en œuvre n'est pas une mesure formelle.
- [ ] Vérifier que le texte « un scrutin peut être mal classé ou ne l'être sur aucun thème » reste affiché sur chaque page candidat.
- [ ] Périmètre Parlement européen : décider s'il est affiché par thème (taux de classement actuel : environ 2 %).

## 4. Droit d'auteur (position retenue en M23T1)

- [ ] Vérifier que chaque citation est courte (une proposition ou une phrase), qu'elle porte sa source (URL) et sa date, et qu'aucun programme n'est republié intégralement.
- [ ] Vérifier la distinction « citation exacte » / « résumé » sur chaque proposition publiée.
- [ ] Décider de la politique d'archivage tiers (ex. Internet Archive) avant citation, comme prévu en M23T1 étape 2. Non mis en œuvre à la rédaction.

Référence : [docs/DATA-LICENSES.md](DATA-LICENSES.md), section « Sites de campagne et de partis ».

## 5. Période préélectorale

- [ ] Vérifier les obligations applicables à la période préélectorale et leur incidence sur ce que le site peut publier, et à quelle date. Point juridique à faire par une personne compétente : ce document ne tranche pas.
- [ ] Consigner la position retenue, datée, pour réutilisation lors des prochaines élections.

## 6. Données et provenance

- [ ] Chaque proposition publiée a un statut `published` posé par une personne, avec son auteur et sa date (`proposal_revisions`).
- [ ] Les liens « source » pointent vers un site primaire (campagne ou parti), jamais une reprise de presse.
- [ ] Provenance détaillée (drawer M11) : non branchée sur les pages M23 à la rédaction.

## 7. Liens vers des tiers

- [x] Lien vers la Commission des sondages, section « Sondages » de `presidentielle-2027.astro` (#633) : texte validé par Mathieu le 2027-01-01 ; cible `https://www.commission-des-sondages.fr/`. À revérifier à chaque revue.

## Décision

| Point                                  | Décision | Par | Date |
| -------------------------------------- | -------- | --- | ---- |
| Publication des pages M23 sans drapeau |          |     |      |
