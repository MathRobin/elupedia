/**
 * `GET /sitemap-elus-parlementaires-N.xml` : partie N (à partir de 1) du sitemap de la
 * famille `parlementaires` (#552). Au plus 25 000 URLs (#640). N hors de la liste, ou non entier
 * positif : 404. Famille et règle : `lib/sitemap-elus.ts` (`elusFamilyOf`).
 * Référencé par `sitemap-index.xml.ts` et `sitemap-elus.xml.ts`. Cache CDN 24 h.
 */
import type { APIRoute } from 'astro';
import { elusPartResponse } from '../lib/sitemap-elus.js';

export const prerender = false;

export const GET: APIRoute = ({ params }) =>
  elusPartResponse('parlementaires', params.part ?? '');
