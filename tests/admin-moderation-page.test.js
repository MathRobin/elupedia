import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const adminDir = resolve(root, 'packages/admin');

describe('Moderation queue page (#144)', () => {
  it('moderation page exists', () => {
    expect(existsSync(resolve(adminDir, 'src/app/moderation/page.tsx'))).toBe(
      true,
    );
  });

  it('moderation actions file exists', () => {
    expect(existsSync(resolve(adminDir, 'src/app/moderation/actions.ts'))).toBe(
      true,
    );
  });

  const page = readFileSync(
    resolve(adminDir, 'src/app/moderation/page.tsx'),
    'utf-8',
  );
  const actions = readFileSync(
    resolve(adminDir, 'src/app/moderation/actions.ts'),
    'utf-8',
  );

  it('page shows pending links table', () => {
    expect(page).toContain('Queue de modération');
    expect(page).toContain('Table');
    expect(page).toContain('link.platform');
    expect(page).toContain('link.url');
  });

  it('page shows official name with link', () => {
    expect(page).toContain('officialFirstName');
    expect(page).toContain('officialLastName');
  });

  it('page shows source and captured date', () => {
    expect(page).toContain('link.source');
    expect(page).toContain('link.capturedAt');
  });

  it('actions query filters on status pending', () => {
    expect(actions).toContain("eq(externalLinks.status, 'pending')");
  });

  it('actions require authenticated user (admin or moderator)', () => {
    expect(actions).toContain('requireAuthenticatedUser');
    expect(actions).toContain("role !== 'admin'");
    expect(actions).toContain("role !== 'moderator'");
  });

  it('moderateLink action updates status', () => {
    expect(actions).toContain('moderateLink');
    expect(actions).toContain('status: action');
  });

  it('page has Approuver, Rejeter, Supprimer buttons', () => {
    expect(page).toContain('Approuver');
    expect(page).toContain('Rejeter');
    expect(page).toContain('Supprimer');
  });

  it('handles empty queue', () => {
    expect(page).toContain('Aucun lien en attente');
  });

  // Décision du 04/12/2026 : pas de tiroir de prévisualisation. La seule page
  // utile à voir est celle du réseau social, et elle n'est pas cadrable
  // (Instagram DENY, YouTube SAMEORIGIN, LinkedIn frame-ancestors 'self' ;
  // seul TikTok passe, 8 % de la file). Un tiroir montrerait un cadre vide
  // neuf fois sur dix — voir l'en-tête de la page et docs/KNOWN-ISSUES.md.
  it('does not preview the moderated target in a drawer', () => {
    expect(page).not.toContain('Drawer');
    expect(page).not.toContain('<iframe');
  });

  it('keeps the moderated URL as an outgoing link', () => {
    expect(page).toContain('href={link.url}');
    expect(page).toContain('target="_blank"');
  });

  // L'URL de la fiche était reconstruite depuis prénom-nom en minuscules,
  // fausse pour les noms accentués ou composés : 377 des 595 liens en attente
  // pointaient vers une page inexistante. Elle se résout par le slug, avec
  // repli sur l'UUID que le site accepte aussi.
  it('resolves the profile by slug, not by first and last name', () => {
    expect(actions).toContain('officialSlug: officials.slug');
    expect(page).toContain('link.officialSlug ?? link.officialId');
    expect(page).not.toContain('officialFirstName.toLowerCase()');
  });
});
