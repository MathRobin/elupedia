/**
 * Cas fictifs de la règle d'indexabilité d'une fiche élu (#636), partagés par
 * les tests des sitemaps (lib/sitemap-elus.test.ts, #637) et de la balise
 * robots (lib/fiche-noindex.test.ts, #638), pour qu'une divergence entre les
 * deux fasse échouer les tests. Aucune donnée réelle.
 */
import type { ElusFamily, MandateForFamily } from './sitemap-elus.js';

/**
 * Cas nommés de la règle d'indexabilité (#636), les mêmes que ceux de
 * `isIndexableOfficial` : famille attendue, ou `null` si la fiche n'est pas
 * listée. `[type, échu, erroné]`.
 */
export type Case = [string, [string, boolean?, boolean?][], ElusFamily | null];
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
    'autres',
  ],
  ['adjoint au maire', [['adjoint_maire']], 'autres'],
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
];

/** Mandats d'un cas ; les dates de début diffèrent d'une ligne à l'autre. */
export const caseMandates = (rows: Case[1]): MandateForFamily[] =>
  rows.map(([type, ended, erroneous], i) => ({
    mandateType: type,
    startDate: `20${10 + i}-03-15`,
    endDate: ended ? '2019-06-01' : null,
    erroneous: erroneous ?? false,
  }));
