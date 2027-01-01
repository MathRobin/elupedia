# Tests end-to-end (Playwright)

## Tests fonctionnels

```bash
yarn test:e2e       # depuis la racine du repo — nécessite le site en dev sur :4321
yarn test:e2e:ui    # idem, avec l'UI interactive Playwright
```

## Régression visuelle (`tests/visual.spec.ts`)

Capture d'écran comparée à une baseline committée dans `tests/*-snapshots/`,
façon Percy/Chromatic : un écart de pixels au-delà du seuil (voir
`playwright.config.ts`) fait échouer le test, donc le check CI de la PR.

**Les baselines doivent être générées via l'image Docker officielle
Playwright**, pas avec le Chromium installé localement : le rendu des polices
diffère selon le système, ce qui produit des écarts de pixels sans rapport
avec une vraie régression si les baselines viennent d'ailleurs que du runner
CI (Ubuntu, image `mcr.microsoft.com/playwright`).

Le site doit tourner en dev sur `localhost:4321` (`yarn --cwd packages/site dev`)
avant de lancer la commande ci-dessous — le conteneur s'y connecte via
`--network host`.

```bash
# Depuis la racine du repo, site déjà lancé sur :4321
docker run --rm --network host \
  -v "$(pwd)":/work -w /work/packages/e2e \
  -e HOME=/tmp \
  mcr.microsoft.com/playwright:v1.66.1-noble \
  npx playwright test visual --update-snapshots

# Les fichiers créés appartiennent à root (conteneur) : rendre la main
docker run --rm -v "$(pwd)":/work -w /work \
  mcr.microsoft.com/playwright:v1.66.1-noble \
  chown -R "$(id -u)":"$(id -g)" packages/e2e/tests/visual.spec.ts-snapshots
```

Vérifier ensuite le diff (`git diff` sur les PNG n'est pas lisible — ouvrir
les images) avant de committer : une baseline mise à jour sans revue valide
n'importe quel changement visuel futur par erreur.

La version de l'image Docker (`v1.66.1-noble`) doit rester synchronisée avec
la version de `@playwright/test` dans `yarn.lock` — sinon les navigateurs
utilisés en local et en CI peuvent diverger. Le test racine
`tests/playwright-image.test.js` vérifie cette égalité dans `ci.yml`,
`scripts/visual-regression-docker.sh` et ce README.

En CI, le job de régression visuelle lance `npx playwright install chromium`
avant les tests : si le tag de l'image retarde sur `@playwright/test` (cas
d'un bump Dependabot), le build de Chromium manquant est téléchargé au lieu
de faire échouer la suite sur « Executable doesn't exist ». Les polices
viennent du système de l'image, donc le rendu reste comparable aux baselines
— mais un changement de version de Chromium peut quand même déplacer
quelques pixels : régénérer les baselines dans l'image correspondant à la
nouvelle version.

### Deux passes

- **CI GitHub** (`ci.yml`, job `visual-regression`) : sur chaque PR et sur
  `main`, `npx playwright test visual --grep @cle`, soit les tests tagués `@cle`.
- **Dagu** (`dagu-dags/visual-regression.yaml`, chaque jour à 04:00 UTC) : la
  suite complète, dans la même image, via `scripts/visual-regression-docker.sh`.
  À la main : `sh scripts/visual-regression-docker.sh` (ou
  `sh scripts/visual-regression-docker.sh --grep @cle` pour le sous-ensemble).

Un test qui doit aussi tourner sur chaque PR reçoit `{ tag: '@cle' }` comme
second argument de `test(...)`. Ne pas mettre le tag dans le titre : le nom de
la capture en dérive, et la baseline ne serait plus retrouvée.

### Ajouter un nouveau test visuel

Appeler `hideFloatingChrome(page)` juste après le `goto`. Le site est servi
par `astro dev` pendant les tests : ce serveur injecte sa barre d'outils, et
`BaseLayout` charge le bandeau tarteaucitron, deux éléments en position fixe
qui se montent après le chargement. Ils tombent dans la capture ou non selon
le temps qu'a mis la page — des bases committées les contenaient, et c'était
une source de faux échecs dans les deux sens.

Traiter ensuite les zones dont le contenu change au fil de l'ingestion (dates,
compteurs, flux de presse) : ce mécanisme vérifie la mise en page et le style,
pas le contenu. Trois outils, du plus faible au plus fort :

1. `mask: [...]` recouvre une zone de rose. **Il ne fige pas ses dimensions** :
   si le contenu masqué peut gagner ou perdre une ligne, la hauteur de l'image
   change et la comparaison échoue quand même. À réserver aux blocs de taille
   fixe (une photo `h-16 w-16`, par exemple).
2. Sortir la zone du rendu en CSS (`display: none`), avec au besoin une hauteur
   constante sur son conteneur : c'est ce que font le bloc de couverture des
   votes de la page présidentielle et les compteurs de la page d'accueil
   (`[data-vote-coverage]`, `[data-live-counter]`). Prévoir un crochet
   `data-*` dans la page plutôt qu'un sélecteur de classes Tailwind, qui
   casserait au premier remaniement.
3. Fournir le contenu depuis le test, quand le composant peut être piloté : le
   tiroir d'intérêt déclaré est ouvert en émettant son événement avec un
   intérêt fictif, ce qui le rend indépendant de la HATVP et remplit toutes
   ses sections optionnelles.

Attention enfin aux îles hydratées en `client:idle` : un clic envoyé avant
l'hydratation ne déclenche rien et n'échoue pas. Réémettre l'interaction dans
un `expect(...).toPass()` plutôt qu'attendre un délai fixe.
