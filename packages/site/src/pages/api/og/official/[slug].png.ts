/**
 * `GET /api/og/official/{slug}.png` : image Open Graph d'une fiche élu —
 * photo (ou silhouette neutre décorative sans photo, #542), nom, libellé du
 * mandat, circonscription/département
 * et groupe politique. `slug` peut aussi être l'UUID de l'élu (fiches sans
 * slug). 404 (corps vide) si l'élu n'existe pas ou n'a aucun mandat.
 *
 * Référencée comme `og:image` par `pages/elus/[slug]/index.astro`, comme
 * `thumbnail_url` par `/api/oembed`, et montrée en exemple sur `/integrer`.
 * Rendu via `lib/og.ts` ; cache CDN 24 h, stale 7 jours.
 *
 * Ancien permalien (#504) : 301 vers l'image du slug courant (lib/official-slug-redirect.ts).
 *
 * Mandats (#487) : les mandats `erroneous` (information fausse) sont exclus.
 *
 * Photo : copie S3 (`s3_photo_url`) en priorité ; à défaut `photo_url` est
 * téléchargée ici par `fetchAllowedPhoto` (hôte en liste blanche, redirections
 * revalidées, taille plafonnée, `photo_url` étant modifiable depuis l'admin) puis
 * transmise à satori en data URI : satori ne reçoit jamais d'URL source.
 *
 * Garde #573 retirée en #562 : conseillers municipaux et adjoints publics, sans filtre.
 */
import type { APIRoute } from 'astro';
import { getDb } from '../../../../lib/db.js';
import { resolveRenamedOfficialSlug } from '../../../../lib/official-slug-redirect.js';
import {
  officials,
  mandates,
  MANDATE_TYPE_LABELS,
  pickPrimaryMandate,
  fetchAllowedPhoto,
} from '@elupedia/shared';
import { and, eq, or } from 'drizzle-orm';
import { renderOgImage } from '../../../../lib/og.js';
import { createElement as h } from 'react';

export const prerender = false;

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Côté du carré photo / silhouette, en px dans l'image 1200×630. */
const PHOTO_SIZE = 240;

/** Photo source en data URI, ou null si l'URL est refusée ou indisponible. */
async function fallbackPhotoDataUri(
  url: string | null,
): Promise<string | null> {
  if (!url) return null;
  try {
    const photo = await fetchAllowedPhoto(url, {
      userAgent: 'Elupedia/1.0 (og-image)',
    });
    return `data:${photo.contentType};base64,${Buffer.from(photo.bytes).toString('base64')}`;
  } catch {
    return null;
  }
}

export const GET: APIRoute = async ({ params }) => {
  const { slug } = params;
  const db = getDb();

  // Même logique que /api/oembed : on ne compare à `officials.id` que si la
  // valeur a la forme d'un UUID, sinon Postgres rejetterait la requête.
  const isUuid = UUID_PATTERN.test(slug!);

  // #504 : ancien permalien : 301 vers l'image du slug courant.
  const renamedSlug = isUuid
    ? null
    : await resolveRenamedOfficialSlug(db, slug!);
  if (renamedSlug) {
    return new Response(null, {
      status: 301,
      headers: { Location: `/api/og/official/${renamedSlug}.png` },
    });
  }
  const filter = isUuid
    ? or(eq(officials.slug, slug!), eq(officials.id, slug!))
    : eq(officials.slug, slug!);

  const rows = await db
    .select({
      firstName: officials.firstName,
      lastName: officials.lastName,
      photoUrl: officials.s3PhotoUrl,
      fallbackPhoto: officials.photoUrl,
      mandateType: mandates.type,
      politicalGroup: mandates.politicalGroup,
      district: mandates.district,
      department: mandates.department,
      endDate: mandates.endDate,
    })
    .from(officials)
    .innerJoin(mandates, eq(mandates.officialId, officials.id))
    .where(and(filter, eq(mandates.erroneous, false)))
    .limit(10);

  // Une ligne par mandat : on décrit l'élu par son mandat en cours, à défaut
  // par le premier mandat renvoyé.
  // Même règle que la fiche : mandat en cours le plus prioritaire (parlementaire
  // avant local), sinon le dernier échu.
  const row = pickPrimaryMandate(rows);
  if (!row) return new Response(null, { status: 404 });

  const fullName = `${row.firstName} ${row.lastName}`;
  const mandate = MANDATE_TYPE_LABELS[row.mandateType] ?? row.mandateType;
  const location = [row.district, row.department].filter(Boolean).join(' — ');
  // La copie S3 est préférée : l'URL source (site de l'AN, du Sénat…) peut
  // être lente ou bloquer satori. Le repli (`photo_url`) est téléchargé ici,
  // avec les garde-fous SSRF, et transmis en data URI.
  const photo = row.photoUrl ?? (await fallbackPhotoDataUri(row.fallbackPhoto));

  const photoOrInitials = photo
    ? h('img', {
        src: photo,
        width: PHOTO_SIZE,
        height: PHOTO_SIZE,
        style: {
          borderRadius: '24px',
          objectFit: 'cover',
          border: '4px solid rgba(129, 140, 248, 0.6)',
        },
      })
    : // Sans photo : silhouette neutre décorative (#542), même forme que
      // `PortraitSilhouette` (satori ne rend pas les composants React du site).
      h(
        'div',
        {
          style: {
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            width: `${PHOTO_SIZE}px`,
            height: `${PHOTO_SIZE}px`,
            borderRadius: '24px',
            backgroundColor: 'rgba(129, 140, 248, 0.15)',
            border: '4px solid rgba(129, 140, 248, 0.6)',
          },
        },
        h(
          'svg',
          {
            width: Math.round(PHOTO_SIZE * 0.6),
            height: Math.round(PHOTO_SIZE * 0.6),
            viewBox: '0 0 24 24',
            fill: '#818cf8',
          },
          h('circle', { cx: 12, cy: 8.25, r: 4.25 }),
          h('path', {
            d: 'M3.5 21.5c0-4.7 3.8-8.5 8.5-8.5s8.5 3.8 8.5 8.5z',
          }),
        ),
      );

  const png = await renderOgImage(
    h(
      'div',
      {
        style: {
          display: 'flex',
          width: '100%',
          height: '100%',
          background: 'linear-gradient(135deg, #0f172a 0%, #1e293b 100%)',
          padding: '60px',
          fontFamily: 'Inter',
        },
      },
      h(
        'div',
        {
          style: {
            display: 'flex',
            alignItems: 'center',
            gap: '48px',
            width: '100%',
          },
        },
        photoOrInitials,
        h(
          'div',
          {
            style: {
              display: 'flex',
              flexDirection: 'column',
              flex: 1,
              gap: '16px',
            },
          },
          h(
            'div',
            {
              style: {
                display: 'flex',
                fontSize: '48px',
                fontWeight: 700,
                color: '#ffffff',
                lineHeight: 1.2,
              },
            },
            fullName,
          ),
          h(
            'div',
            {
              style: {
                display: 'flex',
                fontSize: '28px',
                color: '#94a3b8',
              },
            },
            mandate,
          ),
          location
            ? h(
                'div',
                {
                  style: {
                    display: 'flex',
                    fontSize: '22px',
                    color: '#64748b',
                  },
                },
                location,
              )
            : null,
          row.politicalGroup
            ? h(
                'div',
                {
                  style: {
                    display: 'flex',
                    alignItems: 'center',
                    gap: '10px',
                    marginTop: '8px',
                  },
                },
                h(
                  'div',
                  {
                    style: {
                      display: 'flex',
                      padding: '6px 18px',
                      borderRadius: '9999px',
                      backgroundColor: 'rgba(129, 140, 248, 0.15)',
                      border: '1px solid rgba(129, 140, 248, 0.3)',
                      fontSize: '20px',
                      color: '#818cf8',
                    },
                  },
                  row.politicalGroup,
                ),
              )
            : null,
        ),
      ),
      // Signature en bas à gauche.
      h(
        'div',
        {
          style: {
            display: 'flex',
            position: 'absolute',
            bottom: '40px',
            left: '60px',
            alignItems: 'center',
            gap: '12px',
          },
        },
        h(
          'div',
          {
            style: {
              display: 'flex',
              fontSize: '24px',
              fontWeight: 700,
              color: '#6366f1',
            },
          },
          'Elupedia',
        ),
        h(
          'div',
          {
            style: {
              display: 'flex',
              fontSize: '18px',
              color: '#475569',
            },
          },
          'Encyclopédie ouverte des élus français',
        ),
      ),
    ),
  );

  return new Response(png, {
    headers: {
      'Content-Type': 'image/png',
      'Cache-Control': 'public, s-maxage=86400, stale-while-revalidate=604800',
    },
  });
};
