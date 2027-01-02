/**
 * Disposition des 348 sièges de l'hémicycle du Sénat (ticket #511) : table
 * « rang → blocs → numéros de siège » et coordonnées [x, y] par numéro, dans
 * repère d'origine : tribune à y = 0, y croissant vers le fond. Le repère
 * commun (tribune en bas) est calculé dans `hemicycle-seat-plan.ts` (y' = 100 - y),
 * qui alimente les vidéos ; `HemicycleChart` (site) inverse y lui-même.
 *
 * Source de la table : `index.html` de https://github.com/Kurea/visu_senat,
 * une visualisation tierce qui charge le même
 * `senat.fr/api-senat/senateurs.json` (champ `siege`).
 * Seule la table des numéros est reprise. Licence MIT, « Copyright (c) 2025
 * Kurea » : permission d'usage accordée sous réserve de conserver cette
 * mention et la licence (https://github.com/Kurea/visu_senat/blob/main/LICENSE).
 * Cette table n'est pas le plan officiel : elle est écrite à la main par ce
 * tiers. Le plan numéroté publié par le Sénat (senat.fr, infocompo_encours11)
 * a les mêmes 348 numéros, les mêmes 9 rangs, le même ordre de gauche à droite
 * dans chaque rang et les mêmes allées aux mêmes numéros (contrôle du
 * 2027-01-02, script hors dépôt). Seuls diffèrent les écarts entre rangs et la
 * largeur des allées : d'où « dessin simplifié ». Les positions du Sénat ne
 * sont pas copiées dans le dépôt. Seule correction : le siège 16 (écrit « 15 »
 * deux fois dans la source, le 16 manquant). Les 0 sont des emplacements sans
 * siège, qui occupent de la place dans le rang sans être dessinés.
 *
 * Contrôle (`senate-layout.test.ts` : structure et siège 16). Contrôle de
 * fond fait à la main le 2026-12-18, sans script dans le dépôt donc non
 * reproductible tel quel (il lit le JSON du Sénat) : avec les sièges de
 * `senateurs.json`, l'angle moyen de chaque groupe suit l'ordre politique
 * attendu de gauche à droite (CRCE-K, SER, Écologistes, RTLI et RDPI, RDSE,
 * UC, LR, puis UNT à l'extrême droite), avec un écart-type de 3 à 21 degrés
 * par groupe (sur 180). Ce contrôle valide l'ordre des groupes, pas la place exacte de chaque
 * sénateur. Les `siege` des JSON de scrutins donnent le même classement de
 * groupes mais diffèrent d'environ 40 % des sièges (médiane de 9 degrés
 * d'écart sur 180). Cause probable, non établie : `senateurs.json` donne la
 * place actuelle, les scrutins la place du jour du vote (#797, voir
 * docs/KNOWN-ISSUES.md). Ce fichier ne sert qu'à dessiner, jamais à placer.
 * Depuis #797, la place affichée est le `siege` du scrutin (fichier public du
 * Sénat, scr<session>-<n>.json), le même que celui de `votes.seat_number`.
 *
 * Géométrie : les rangs sont des arcs de 180° de rayon croissant (de
 * 34 à 95), les blocs d'un rang sont séparés par des allées (1 place de
 * siège ; rangs à plus de 4 blocs : les allées alternent 0,7 puis 1), de sorte
 * que l'écart entre sièges d'un même rang reste à peu près constant.
 *
 * Place du sénateur : la place d'un vote vient de `votes.seat_number` (numéro
 * du Sénat, lu par scrutin) et se pose avec `placeVotesOnSeats`, la même règle
 * que l'Assemblée (`hemicycle-seat-plan.ts`). La table ne sert qu'à dessiner.
 */

/** Rangs du premier (près de la tribune) au dernier, chacun une liste de blocs de sièges. */
export const SENATE_LAYOUT: readonly (readonly (readonly number[])[])[] = [
  // Rang 0 (13 sièges)
  [
    [0, 0, 0, 0, 0, 0],
    [1, 2, 3, 4],
    [5, 6, 7, 8],
    [9, 10, 11, 12, 13],
  ],
  // Rang 1 (23 sièges)
  [
    [14, 15, 16, 17, 18, 19, 20],
    [21, 22, 23, 24, 25],
    [26, 27, 28, 29, 30],
    [31, 32, 33, 34, 35, 36],
  ],
  // Rang 2 (31 sièges)
  [
    [37, 38, 39, 40, 41, 42, 43, 44, 45],
    [46, 47, 48, 49, 50, 51, 52],
    [53, 54, 55, 56, 57, 58, 59],
    [60, 61, 62, 63, 64, 65, 66, 67],
  ],
  // Rang 3 (35 sièges)
  [
    [68, 69, 70, 71, 72, 73, 74, 75, 76, 77],
    [78, 79, 80, 81, 82, 83, 84, 85],
    [86, 87, 88, 89, 90, 91, 92, 93],
    [94, 95, 96, 97, 98, 99, 100, 101, 102],
  ],
  // Rang 4 (37 sièges)
  [
    [103, 104, 105, 106, 107, 108, 109],
    [110, 111, 112, 113],
    [114, 115, 116, 117],
    [118, 119, 120, 121],
    [122, 123, 124, 125],
    [126, 127, 128, 129],
    [130, 131, 132, 133],
    [134, 135, 136, 137, 138, 139],
  ],
  // Rang 5 (43 sièges)
  [
    [140, 141, 142, 143, 144, 145, 146],
    [147, 148, 149, 150, 151],
    [152, 153, 154, 155, 156],
    [157, 158, 159, 160, 161],
    [162, 163, 164, 165, 166],
    [167, 168, 169, 170, 171],
    [172, 173, 174, 175, 176],
    [177, 178, 179, 180, 181, 182],
  ],
  // Rang 6 (51 sièges)
  [
    [183, 184, 185, 186, 187, 188, 189, 190],
    [191, 192, 193, 194, 195, 196],
    [197, 198, 199, 200, 201, 202],
    [203, 204, 205, 206, 207, 208],
    [209, 210, 211, 212, 213, 214],
    [215, 216, 217, 218, 219, 220],
    [221, 222, 223, 224, 225, 226],
    [227, 228, 229, 230, 231, 232, 233],
  ],
  // Rang 7 (58 sièges)
  [
    [234, 235, 236, 237, 238, 239, 240, 241],
    [242, 243, 244, 245, 246, 247, 248],
    [249, 250, 251, 252, 253, 254, 255],
    [256, 257, 258, 259, 260, 261, 262],
    [263, 264, 265, 266, 267, 268, 269],
    [270, 271, 272, 273, 274, 275, 276],
    [277, 278, 279, 280, 281, 282, 283],
    [284, 285, 286, 287, 288, 289, 290, 291],
  ],
  // Rang 8 (57 sièges)
  [
    [0, 0, 292, 293, 294, 295, 296, 297, 298],
    [299, 300, 301, 302, 303, 304, 305],
    [306, 307, 308, 309, 310, 311, 312],
    [313, 314, 315, 316, 317, 318, 319],
    [320, 321, 322, 323, 324, 325, 326],
    [327, 328, 329, 330, 331, 332, 333],
    [334, 335, 336, 337, 338, 339, 340],
    [341, 342, 343, 344, 345, 346, 347, 348],
  ],
];

/** Nombre de sièges de l'hémicycle du Sénat (même valeur que `SENATE_SEAT_COUNT` du schéma). */
export const SENATE_SEATS_TOTAL = 348;

const SENATE_MIN_RADIUS = 34;
const SENATE_MAX_RADIUS = 95;
/** Largeur d'une allée entre deux blocs, en nombre de sièges. */
const ALLEY_WIDTH = 1;
const SMALL_ALLEY_WIDTH = 0.7;

let cached: Map<number, [number, number]> | null = null;

/**
 * Coordonnées [x, y] par numéro de siège (1 à 348). Un siège absent de la
 * table n'a pas de coordonnées. Calculé une fois, puis mis en cache.
 */
export function senateSeatCoordinates(): ReadonlyMap<number, [number, number]> {
  if (cached) return cached;
  const coords = new Map<number, [number, number]>();
  const rowCount = SENATE_LAYOUT.length;
  SENATE_LAYOUT.forEach((row, rowIndex) => {
    const radius =
      SENATE_MIN_RADIUS +
      (rowIndex * (SENATE_MAX_RADIUS - SENATE_MIN_RADIUS)) / (rowCount - 1);
    const slots = row.reduce((sum, block) => sum + block.length, 0);
    const alleys = row.length - 1;
    // Rangs à 4 blocs : trois allées pleines. Au-delà : trois pleines en
    // largeur totale, les autres étroites (voir le saut ci-dessous, qui
    // alterne étroite / pleine entre les blocs).
    const alleyUnits =
      alleys === 3
        ? alleys * ALLEY_WIDTH
        : 3 * ALLEY_WIDTH + (alleys - 3) * SMALL_ALLEY_WIDTH;
    const totalUnits = slots + alleyUnits;
    const unit = Math.PI / (totalUnits - 1);
    let cursor = 0;
    row.forEach((block, blockIndex) => {
      for (const seatNumber of block) {
        // De la gauche (θ = π) à la droite (θ = 0) de la salle.
        const theta = Math.PI - cursor * unit;
        if (seatNumber > 0) {
          coords.set(seatNumber, [
            radius * Math.cos(theta),
            radius * Math.sin(theta),
          ]);
        }
        cursor += 1;
      }
      if (blockIndex < row.length - 1) {
        cursor +=
          alleys === 3 || blockIndex % 2 === 1
            ? ALLEY_WIDTH
            : SMALL_ALLEY_WIDTH;
      }
    });
  });
  cached = coords;
  return coords;
}
