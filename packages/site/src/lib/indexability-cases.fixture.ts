/**
 * Cas fictifs de la règle d'indexabilité d'une fiche élu (#636, exceptions #728), partagés par
 * les tests des sitemaps (lib/sitemap-elus.test.ts, #637) et de la balise
 * robots (lib/fiche-noindex.test.ts, #638), pour qu'une divergence entre les
 * deux fasse échouer les tests. Aucune donnée réelle.
 */
import {
  NO_INDEXABILITY_EXCEPTIONS,
  type IndexabilityExceptions,
} from '@elupedia/shared';
import type { ElusFamily, MandateForFamily } from './sitemap-elus.js';

/**
 * Exceptions d'une fiche (#728) : déclaration HATVP, parrainage ou signature RIP
 * rattaché, article de presse. Absentes = aucune.
 */
export type CaseExceptions = Partial<{
  hatvp: boolean;
  sponsorship: boolean;
  press: boolean;
}>;

/**
 * Cas nommés de la règle d'indexabilité (#636, élargie en #728), les mêmes que
 * ceux de `isIndexableOfficial` : famille attendue, ou `null` si la fiche n'est
 * pas listée. `[type, échu, erroné]`. Le quatrième élément, optionnel, donne les
 * exceptions de la fiche.
 */
export type Case = [
  string,
  [string, boolean?, boolean?][],
  ElusFamily | null,
  CaseExceptions?,
];
export const INDEXABILITY_CASES: Case[] = [
  ['conseiller municipal seul', [['conseiller_municipal']], null],
  ['conseiller municipal échu seul', [['conseiller_municipal', true]], null],
  [
    'plusieurs mandats de conseiller municipal',
    [['conseiller_municipal'], ['conseiller_municipal', true]],
    null,
  ],
  [
    'conseiller municipal et ancien maire',
    [['conseiller_municipal'], ['maire', true]],
    'autres',
  ],
  [
    'conseiller municipal et conseiller communautaire',
    [['conseiller_municipal'], ['conseiller_communautaire']],
    null,
  ],
  ['adjoint au maire', [['adjoint_maire']], null],
  ['conseiller communautaire seul', [['conseiller_communautaire']], null],
  ["conseiller d'arrondissement seul", [['conseiller_arrondissement']], null],
  [
    'adjoint au maire et conseiller municipal échu',
    [['adjoint_maire'], ['conseiller_municipal', true]],
    null,
  ],
  [
    'adjoint au maire et ancien maire',
    [['adjoint_maire'], ['maire', true]],
    'autres',
  ],
  ['député', [['depute']], 'parlementaires'],
  ['type inconnu', [['type_inconnu']], 'autres'],
  ['maire', [['maire'], ['conseiller_municipal']], 'maires'],
  [
    'tous les mandats erronés',
    [['conseiller_municipal', false, true]],
    'autres',
  ],
  [
    'mandat de maire erroné, conseiller municipal public',
    [['conseiller_municipal'], ['maire', false, true]],
    null,
  ],
  [
    'conseiller municipal erroné, maire public',
    [['conseiller_municipal', false, true], ['maire']],
    'maires',
  ],
  ['aucun mandat', [], null],
  // Exceptions (#728) : une fiche avec un seul type non indexable reste listée.
  [
    'conseiller municipal avec HATVP',
    [['conseiller_municipal']],
    'autres',
    { hatvp: true },
  ],
  [
    'adjoint au maire avec parrainage',
    [['adjoint_maire']],
    'autres',
    { sponsorship: true },
  ],
  [
    'conseiller communautaire avec presse',
    [['conseiller_communautaire']],
    'autres',
    { press: true },
  ],
  [
    "conseiller d'arrondissement échu avec presse, mandat erroné seul",
    [
      ['conseiller_arrondissement', true],
      ['conseiller_municipal', false, true],
    ],
    'autres',
    { press: true },
  ],
  [
    'exception sans mandat public : listée comme avant',
    [['conseiller_municipal', false, true]],
    'autres',
    { hatvp: true },
  ],
  ['aucun mandat, exception : toujours 404', [], null, { press: true }],
];

/** Exceptions d'un cas, toutes à faux si le cas n'en porte pas. */
export const caseExceptions = (
  exceptions: CaseExceptions | undefined,
): IndexabilityExceptions => ({
  ...NO_INDEXABILITY_EXCEPTIONS,
  ...exceptions,
});

/** Mandats d'un cas ; les dates de début diffèrent d'une ligne à l'autre. */
export const caseMandates = (rows: Case[1]): MandateForFamily[] =>
  rows.map(([type, ended, erroneous], i) => ({
    mandateType: type,
    startDate: `20${10 + i}-03-15`,
    endDate: ended ? '2019-06-01' : null,
    erroneous: erroneous ?? false,
  }));
