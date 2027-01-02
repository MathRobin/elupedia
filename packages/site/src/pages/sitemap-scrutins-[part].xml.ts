/**
 * `GET /sitemap-scrutins-N.xml` : partie N (à partir de 1) du sitemap des scrutins
 * (#640), au plus 10 000 adresses. N hors liste ou non entier positif : 404.
 * Référencée par `sitemap-index.xml.ts` et `sitemap-scrutins.xml.ts`. Cache CDN 24 h.
 * Logique dans `lib/sitemap-scrutins.ts`.
 */
import type { APIRoute } from 'astro';
import { scrutinsPartResponse } from '../lib/sitemap-scrutins.js';

export const prerender = false;

export const GET: APIRoute = ({ params }) =>
  scrutinsPartResponse(params.part ?? '');
